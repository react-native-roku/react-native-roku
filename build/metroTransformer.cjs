const { prepareLibraryGenerators, typeScriptSource } = require("./libraryGenerators.cjs");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { resolve, sep } = require("node:path");
const { packageRoot, resolveRuntime } = require("./index.mjs");
const { transformerInputs } = require("./transformerInputs.mjs");
const { prepareIntlDataModules } = require("./intl.mjs");
const {
  prepareNativewindInterop,
  prepareNativewindPreferences,
  prepareNativewindInputState,
} = require("./nativewind.mjs");
const { firebaseNativeModuleWeb, prepareFirebaseNativeModules } = require("./firebase.mjs");
const { expoAvPlaybackFile, prepareExpoAvPlayback } = require("./expoAvPlayback.mjs");
const { expoSymbolViewFile, prepareExpoSymbolView } = require("./expoSymbolFonts.mjs");
const { prepareReactEntry } = require("./reactProfile.cjs");
const { createRokuImageAssets } = require("./assets.cjs");
const { useLightTextDefaults } = require("./textColorDefaults.mjs");
const { inlineExpoOs } = require("./expoPlatformName.mjs");

const directReconciler = resolve(packageRoot, "src/direct/reconciler.ts");

function prepareDirectFastRefresh(source) {
  const create = "const reconciler = Reconciler(config);";
  const settle =
    "function whenCommitted(nativeOnly = false): Promise<void> {\n    try {\n      settleDeferred();";
  if (source.split(create).length !== 2 || source.split(settle).length !== 2)
    throw Error("The direct reconciler's Fast Refresh setup no longer matches its source");
  return source
    .replace(create, create + "\nreconciler.injectIntoDevTools();")
    .replace(settle, settle + "\n      if (renderFailure) flush();");
}

/** Compose with the application's Babel transformer; never replace its Babel policy. */
exports.withRokuBabelTransformer = function withRokuBabelTransformer(
  upstream,
  {
    root = process.cwd(),
    generatedDirectory,
    plugins = [],
    imageAssets,
    preparedSourcesPath,
    fastRefresh,
    lightTextDefaults,
  } = {},
) {
  const brand = Symbol.for("react-native-roku.metro-transformer");
  const inherited = upstream?.[brand];
  if (inherited) {
    upstream = inherited.upstream ?? inherited;
    plugins = [...plugins, ...(inherited.plugins ?? [])];
    generatedDirectory ??= inherited.generatedDirectory;
    imageAssets ??= inherited.imageAssets;
    preparedSourcesPath ??= inherited.preparedSourcesPath;
    fastRefresh ??= inherited.fastRefresh;
    lightTextDefaults ??= inherited.lightTextDefaults;
  }
  if (typeof upstream?.transform !== "function")
    throw new TypeError("A Roku Babel transformer requires an upstream transform function");
  const require = createRequire(resolve(root, "package.json"));
  const platformRequire = createRequire(__filename);
  const syntaxPlugins = [...new Set(plugins.map((plugin) => require.resolve(plugin)))];
  const images = imageAssets ? createRokuImageAssets({ ...imageAssets, root }) : null;
  const preparedBytes = preparedSourcesPath ? readFileSync(preparedSourcesPath) : null;
  const preparedSources = preparedBytes ? JSON.parse(preparedBytes) : {};
  const transformer = {
    ...upstream,
    transform(args) {
      if (args.options.platform !== "roku") return upstream.transform.call(upstream, args);
      const path = resolve(args.options.projectRoot ?? root, args.filename);
      let src = prepareReactEntry(args.src, path, args.options.dev === true);
      if (lightTextDefaults) src = useLightTextDefaults(path, src);
      const prepared = preparedSources[path];
      if (prepared) {
        if (createHash("sha256").update(args.src).digest("hex") !== prepared.sha256)
          throw Error(`Roku image source changed during preparation: ${path}`);
        src = prepared.contents;
      }
      if (/@formatjs[/\\]intl-collator[/\\](?:index|polyfill(?:-force)?)\.js$/.test(path))
        src = prepareIntlDataModules(path, generatedDirectory, { source: src }).contents;
      else if (/react-native-css-interop[/\\]dist[/\\]runtime[/\\]native[/\\]api\.js$/.test(path))
        src = prepareNativewindInterop(src, resolveRuntime("interop/nativewind"));
      else if (
        /react-native-css-interop[/\\]dist[/\\]runtime[/\\]native[/\\]native-interop\.js$/.test(
          path,
        )
      )
        src = prepareNativewindInputState(src);
      else if (expoAvPlaybackFile.test(path)) src = prepareExpoAvPlayback(src, path);
      else if (expoSymbolViewFile.test(path)) src = prepareExpoSymbolView(src);
      else if (firebaseNativeModuleWeb.test(path)) src = prepareFirebaseNativeModules(src);
      else if (
        /react-native-css-interop[/\\]dist[/\\]runtime[/\\]native[/\\]appearance-observables\.js$/.test(
          path,
        )
      )
        src = prepareNativewindPreferences(src);
      if (typeScriptSource.test(path) || path.includes(sep + "node_modules" + sep))
        src = prepareLibraryGenerators(path, src) ?? src;
      src = inlineExpoOs(src);
      // React Refresh uses the DevTools hook and can commit outside the root's
      // synchronous entry points. Keep registration and error delivery in development.
      if (fastRefresh && args.options.dev && path === directReconciler)
        src = prepareDirectFastRefresh(src);
      const transform = (src) =>
        upstream.transform.call(
          upstream,
          src === args.src && !syntaxPlugins.length && !(fastRefresh && args.options.dev)
            ? args
            : {
                ...args,
                src,
                ...(fastRefresh && args.options.dev
                  ? { options: { ...args.options, hot: true } }
                  : {}),
                ...(syntaxPlugins.length
                  ? { plugins: [...syntaxPlugins, ...(args.plugins ?? [])] }
                  : {}),
              },
        );
      return images && src.includes("data:image/")
        ? images.prepareEmbeddedSource(path, src, { inline: true }).then(transform)
        : transform(src);
    },
    getCacheKey(...args) {
      const hash = createHash("sha256");
      hash.update(upstream.getCacheKey?.apply(upstream, args) ?? "");
      hash.update(JSON.stringify(transformerInputs()));
      hash.update(process.versions.node);
      if (preparedBytes) {
        if (!readFileSync(preparedSourcesPath).equals(preparedBytes))
          throw Error("Roku prepared image snapshot changed during compilation");
        hash.update(preparedBytes);
      }
      for (const plugin of syntaxPlugins) hash.update(plugin).update(readFileSync(plugin));
      hash.update(
        JSON.stringify({
          root: resolve(root),
          generatedDirectory: generatedDirectory ? resolve(generatedDirectory) : null,
          imageAssets: imageAssets ?? null,
          preparedSourcesPath: preparedSourcesPath ?? null,
          fastRefresh: fastRefresh ?? false,
          ...(lightTextDefaults ? { lightTextDefaults } : {}),
        }),
      );
      return hash.digest("hex");
    },
  };
  Object.defineProperty(transformer, brand, {
    value: {
      upstream,
      plugins: syntaxPlugins,
      generatedDirectory,
      imageAssets,
      preparedSourcesPath,
      fastRefresh,
      lightTextDefaults,
    },
  });
  return transformer;
};
