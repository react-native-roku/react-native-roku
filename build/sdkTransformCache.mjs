import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { cacheKey, openBuildCache, stableJson } from "./buildCache.mjs";
import { dependencyClosure, readJson, sha256, sourceDigest } from "./toolFingerprint.mjs";

/**
 * Content-addressed cache for the Roku SDK's per-file JavaScript compilation.
 *
 * `rk build` compiles every TypeScript and JavaScript file esbuild loads with Babel (Solid,
 * TypeScript, class lowering, log stripping, block-scope lowering). That is a pure function
 * of the file's bytes and path, the build configuration the SDK reads, and the versions of
 * the SDK tooling and its Babel dependencies, and it was the longest step of a rebuild: for a
 * one-line change in an application, nearly every Metro module chunk was compiled again.
 *
 * This plugin runs just before the SDK's own `esbuild:solid` plugin. It borrows that
 * plugin's `onLoad` handlers, so the compilation stays the SDK's own, and answers from the
 * cache when the same inputs were compiled before. On a miss it calls the SDK's handler
 * and stores the result. Anything that is not a plain `{ contents, loader: "js" }` result
 * (errors, warnings, watch files) is returned untouched and never stored.
 */
export const SDK_TRANSFORM_PLUGIN = "react-native-roku:sdk-transform-cache";
const SDK_SOLID_PLUGIN = "esbuild:solid";
const BABEL_CONFIG_FILES = [
  "babel.config.js",
  "babel.config.cjs",
  "babel.config.mjs",
  "babel.config.json",
  "babel.config.cts",
  "babel.config.mts",
  ".babelrc",
  ".babelrc.js",
  ".babelrc.cjs",
  ".babelrc.mjs",
  ".babelrc.json",
  "package.json",
];

/**
 * The project that installed the SDK tooling, searching from the build's root directory
 * upward (the generated host of `react-native-roku build` sits inside the application). The
 * project owns the cache directory; `tooling` is the installed package.
 */
export function locateSdk(root) {
  let linked;
  for (let directory = resolve(root); ; directory = dirname(directory)) {
    const tooling = join(directory, "node_modules/@roku-sdk/tooling");
    if (existsSync(join(tooling, "package.json"))) {
      // The generated host links the SDK packages the application lacks into its own
      // node_modules (inside `.roku`); the project that owns the cache is the application.
      const generated = directory.split(sep).lastIndexOf(".roku");
      if (generated < 0) return { project: directory, tooling };
      linked ??= { project: directory.split(sep).slice(0, generated).join(sep) || sep, tooling };
    }
    if (dirname(directory) === directory) return linked;
  }
}

/**
 * Everything about the installed SDK that decides what its per-file compilation emits:
 * the tooling's own version and source (a patched install changes it), the versions of its
 * dependencies, the Node major, and any Babel configuration the compilation can discover
 * from the build's working directory.
 */
export function sdkToolFingerprint(tooling, cwd = process.cwd()) {
  const real = realpathSync(tooling);
  const manifest = readJson(join(real, "package.json")) ?? {};
  const utilities = join(real, "src/tooling-utils");
  const babelConfiguration = BABEL_CONFIG_FILES.flatMap((name) => {
    const path = join(cwd, name);
    if (!existsSync(path)) return [];
    // package.json only matters through its `babel` key.
    if (name === "package.json") {
      const babel = readJson(path)?.babel;
      return babel === undefined ? [] : [`${name}:${stableJson(babel)}`];
    }
    return [`${name}:${sha256(readFileSync(path))}`];
  });
  return sha256(
    stableJson({
      toolingVersion: manifest.version,
      node: process.versions.node.split(".")[0],
      source: [
        ...sourceDigest(join(utilities, "typescript")),
        ...sourceDigest(join(utilities, "block-scoping-transformer")),
      ],
      dependencies: dependencyClosure(real),
      babelConfiguration,
    }),
  );
}

/** Configuration the SDK changes while it runs; none of it is read by the compilation. */
const RUNTIME_CONFIGURATION = /^(?:flushImageCache|consoleManager|__.*)$/;

/**
 * The SDK's build configuration as the compilation can read it, hashed. Functions, cycles and
 * the state the SDK itself updates during a run are dropped; everything else is kept, so an
 * option the SDK starts reading later still reaches the key. Returns undefined when the
 * configuration cannot be described, which turns the cache off for that build.
 */
export function sdkConfigFingerprint(config) {
  const seen = new WeakSet();
  try {
    return sha256(
      stableJson(
        JSON.parse(
          JSON.stringify(config, (key, value) => {
            if (typeof value === "function" || RUNTIME_CONFIGURATION.test(key)) return undefined;
            if (value && typeof value === "object") {
              if (seen.has(value)) return undefined;
              seen.add(value);
            }
            return value;
          }) ?? "null",
        ),
      ),
    );
  } catch {
    return undefined;
  }
}

/**
 * The path the key uses for `file`. The compilation only reads a path through patterns that
 * look at its tail (the SDK's own logger and solid-js files, Perfetto paths) and at its
 * extension, so the parts of a path that are only a location do not belong in the key:
 *
 * - A package installed by pnpm (or copied by a runtime updater) lives at a path that changes
 *   with the install, such as a content hash in a directory name; the key records the path
 *   from the last `node_modules` segment on.
 * - The Metro frontend writes its module chunks to `metro-modules/<key>/module-N.mjs`, where
 *   `<key>` hashes the whole bundle. It names the bundle, not the chunk, and changes with every
 *   edit, so it is replaced by a placeholder; the chunk's name and bytes stay in the key.
 *
 * Any other file keeps its full path. A build that instruments chosen paths for Perfetto
 * matches on the full path, so it always uses full paths.
 */
export function transformKeyPath(file, { fullPaths = false } = {}) {
  if (fullPaths) return file;
  const marker = "/node_modules/";
  const at = file.lastIndexOf(marker);
  if (at >= 0) return file.slice(at);
  return file.replace(
    /\/metro-modules\/[0-9a-f]{20}\/(module-\d+\.mjs|runtime\.mjs)$/,
    "/metro-modules/*/$1",
  );
}

const EXTERNAL_SOURCE_MAP = /\/\/[#@]\s*sourceMappingURL=([^\s'"]+)[ \t]*\s*$/;

/**
 * What Babel can read besides the file itself: it follows a trailing `sourceMappingURL`
 * comment to a map file next to the file's name, resolved from the working directory. The
 * bytes of that map (or its absence) are an input of the compilation, so they join the key.
 */
export function externalSourceMap(source, cwd = process.cwd()) {
  const reference = EXTERNAL_SOURCE_MAP.exec(source.toString("utf8").slice(-512))?.[1];
  if (!reference || reference.startsWith("data:")) return "none";
  try {
    return sha256(readFileSync(resolve(cwd, reference)));
  } catch {
    return "absent";
  }
}

/**
 * The key for one file's compilation: the file's bytes and path, plus the fingerprints of the
 * tools and configuration. `environment` is the part shared by every file in a build.
 */
export function sdkTransformKey({ environment, path, source, fullPaths, cwd }) {
  return cacheKey(
    "sdk-transform",
    environment.tool,
    environment.config,
    transformKeyPath(path, { fullPaths }),
    externalSourceMap(source, cwd),
    source,
  );
}

/**
 * Creates the cache plugin. Call `observe(config)` with the SDK build configuration before
 * the build compiles anything (the pipeline's `preBuild` hook does); until then, and whenever
 * the SDK's compiler plugin cannot be found, files pass straight through to the SDK.
 */
export function createSdkTransformCache({ environment: processEnvironment = process.env } = {}) {
  let observed;
  let state;
  const summary = { hits: 0, compiled: 0, uncached: 0 };

  const prepare = () => {
    if (state !== undefined) return state;
    state = null;
    const config = observed;
    const sdk = config?.rootDir ? locateSdk(config.rootDir) : undefined;
    const cache = sdk
      ? openBuildCache(sdk.project, "sdk-transform", processEnvironment)
      : undefined;
    if (!cache?.enabled) return state;
    const tool = sdkToolFingerprint(sdk.tooling);
    if (!tool) return state;
    const configuration = sdkConfigFingerprint(config);
    if (!configuration) return state;
    state = {
      cache,
      environment: { tool, config: configuration },
      fullPaths: Boolean(config.app?.perfetto?.instrumentPaths?.length),
    };
    return state;
  };

  const plugin = {
    name: SDK_TRANSFORM_PLUGIN,
    async setup(build) {
      const solid = build.initialOptions.plugins?.find(({ name }) => name === SDK_SOLID_PLUGIN);
      if (!solid) return;
      const handlers = [];
      // The cache can stand in for the SDK compiler only while the compiler is its onLoad
      // handlers and nothing else: state that another hook set up for them would not exist
      // in this second copy. If the SDK plugin uses any other hook, files pass through.
      let stateful = false;
      const other = () => {
        stateful = true;
      };
      await solid.setup({
        initialOptions: build.initialOptions,
        onLoad: (options, callback) => handlers.push({ options, callback }),
        onResolve: other,
        onStart: other,
        onEnd: other,
        onDispose: other,
        resolve: () => (
          other(),
          Promise.reject(Error("The SDK compiler cache does not resolve paths"))
        ),
        esbuild: build.esbuild,
      });
      if (stateful) return;
      if (!handlers.length) return;
      build.onStart(() => {
        summary.hits = summary.compiled = summary.uncached = 0;
      });
      build.onLoad({ filter: /\.(?:ts|tsx|jsx|[cm]?js)$/ }, async (args) => {
        const handler = handlers.find(
          ({ options }) =>
            options.filter.test(args.path) &&
            (options.namespace === undefined || options.namespace === args.namespace),
        );
        // Not ours: the SDK's own plugin (registered next) takes it.
        if (!handler) return undefined;
        const active = prepare();
        if (!active || args.namespace !== "file") {
          summary.uncached++;
          return handler.callback(args);
        }
        let key;
        try {
          key = sdkTransformKey({
            environment: active.environment,
            path: args.path,
            source: readFileSync(args.path),
            fullPaths: active.fullPaths,
          });
        } catch {
          summary.uncached++;
          return handler.callback(args);
        }
        const stored = active.cache.get(key);
        if (stored !== undefined) {
          summary.hits++;
          return { contents: stored.toString("utf8"), loader: "js" };
        }
        const result = await handler.callback(args);
        summary.compiled++;
        const keys = result ? Object.keys(result).sort().join() : "";
        if (
          typeof result?.contents === "string" &&
          result.loader === "js" &&
          keys === "contents,loader"
        )
          active.cache.put(key, result.contents);
        return result;
      });
      build.onEnd(() => {
        const active = state;
        if (!active) return;
        const pruned = active.cache.prune();
        console.log(
          `react-native-roku: SDK compile cache: ${summary.hits} reused, ${summary.compiled} compiled` +
            (summary.uncached ? `, ${summary.uncached} not cacheable` : "") +
            (pruned.removed ? `; pruned ${pruned.removed} old entries` : ""),
        );
      });
    },
  };

  return {
    plugin,
    summary,
    observe(config) {
      observed = config;
      state = undefined;
    },
  };
}
