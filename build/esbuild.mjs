import { expoSymbolViewFile, prepareExpoSymbolView } from "./expoSymbolFonts.mjs";
import { expoAvPlaybackFile, prepareExpoAvPlayback } from "./expoAvPlayback.mjs";
import { storeAndCrashEntry } from "./storeAndCrashEntries.mjs";
import { reactResolver } from "./rendererReact.mjs";
import { appModules } from "./appModules.mjs";
import { libraryNativeModules, packageNameOf } from "./libraryNativeModules.mjs";
import { expoConfigFiles, expoConstantsSource } from "./expoConstants.mjs";
import { hasSpatialLab, spatialLabEntry } from "./labSpatialNavigation.mjs";
import {
  appPlatformFileOrder,
  libraryFileOverlay,
  resolveRokuAppAlias,
  resolveRokuRelative,
} from "./resolution.mjs";
import {
  appFallbackPlatforms,
  bareImportBases,
  createFallbackReporter,
  resolveBrowserApiSibling,
  resolveFallbackSource,
} from "./platformFallback.mjs";
import { createRequire } from "node:module";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import {
  adaptedPackageOf,
  adaptedSubpathMessage,
  resolveAdapter,
  resolveRuntime,
} from "./index.mjs";
import { prepareIntlDataModules } from "./intl.mjs";
import { resolvePrivateImport } from "./privateImports.mjs";
import {
  appDotenvImports,
  dotenvImportsSource,
  envConfigPath,
  envConfigSource,
  envConfigSpecifier,
} from "./envConfig.mjs";
import {
  nativewindLeaf,
  prepareNativewindInterop,
  prepareNativewindPreferences,
  prepareNativewindInputState,
} from "./nativewind.mjs";
import {
  navigationFromApp,
  navigationWorkspaceWarning,
  reactNavigationLeaf,
} from "./reactNavigation.mjs";
import { prepareLibraryGenerators, typeScriptSource } from "./libraryGenerators.cjs";
import { prepareMixedModule } from "./mixedModules.mjs";
import { firebaseNativeModuleWeb, prepareFirebaseNativeModules } from "./firebase.mjs";
import { isRouterNavigationImport } from "./expoRoutes.mjs";
import {
  browserRemap,
  installedVersionManifest,
  installedVideoEntry,
  metroQueryContextChoice,
  preferredEntryFile,
  queryContextFromApp,
  rokuConditions,
  rokuMainFields,
} from "./packageResolution.mjs";
import {
  emptyModuleSource,
  isPromisePolyfill,
  nodeBuiltinName,
  nodeShimDirectory,
  nodeShimFile,
  standInFile,
} from "./nodeBuiltins.mjs";
import { interopModuleSource, isNodeEsmFile, needsDefaultInterop } from "./defaultInterop.mjs";
import { hasFlowPragma, stripFlowCached } from "./flowStrip.mjs";
import { openBuildCache } from "./buildCache.mjs";
import { builtinResolution } from "./esbuildResolution.cjs";
import { expandRequireContexts } from "./requireContext.mjs";

const compilerRuntime = fileURLToPath(
  new URL("../src/react-native/compilerRuntime.ts", import.meta.url),
);

/** Frontend-only platform resolution. Keep SDK anchor code in its own SDK stage. */
export function rokuPlugin({
  root = process.cwd(),
  generatedDirectory,
  routerNavigation,
  expandAppContexts = true,
} = {}) {
  const require = createRequire(resolve(root, "package.json"));
  const ownModules = appModules(root);
  // Libraries that bring their own Roku native modules keep their real JavaScript.
  const library = libraryNativeModules(root);
  const supplied = library.packages;
  // The libraries whose .native files win over their plain ones.
  const nativeFirst = library.nativeFirst;
  // Library files that a companion replaces (`files` in its package.json).
  const overlay = libraryFileOverlay(library.overlays);
  const resolveReact = reactResolver(root);
  const appChoosesQueryContext = metroQueryContextChoice(root, require);
  const dotenvNames = appDotenvImports(root);
  const fileOrder = appPlatformFileOrder(root);
  const videoEntry = installedVideoEntry(root);
  const spatialLab = hasSpatialLab(root);
  const fallbackPlatforms = appFallbackPlatforms(root);
  const fallbackReporter = createFallbackReporter(root);
  return {
    name: "react-native-roku",
    setup(builder) {
      let warnedNavigation = false;
      if (overlay) {
        // A file that a companion replaces is found after the bundler picked it, whether it
        // was reached by a relative import inside the library or by a package subpath.
        const probe = {};
        builder.onResolve({ filter: /.*/ }, async (args) => {
          // Another plugin's own lookups carry its pluginData; only the bundler's are handled.
          if (
            args.pluginData !== undefined ||
            !args.importer ||
            (args.namespace !== "file" && args.namespace !== "") ||
            !/^(?:import-statement|require-call|dynamic-import|require-resolve)$/.test(args.kind)
          )
            return undefined;
          const resolved = await builder.resolve(args.path, {
            kind: args.kind,
            importer: args.importer,
            namespace: args.namespace,
            resolveDir: args.resolveDir,
            pluginData: probe,
          });
          if (resolved.errors.length || resolved.external || !resolved.path) return undefined;
          const file = overlay(resolved.path, args.importer);
          if (file) return { path: file };
          return resolved.pluginData === probe
            ? { ...resolved, pluginData: args.pluginData }
            : resolved;
        });
      }
      builder.onStart(() => {
        fallbackReporter.reset();
        warnedNavigation = false;
      });
      // React Native's order: a package's react-native entry, then browser, then the ordinary
      // ones (build/packageResolution.mjs). esbuild reads `browser` path maps (`"fs": false`).
      builder.initialOptions.mainFields ??= [...rokuMainFields];
      builder.initialOptions.conditions ??= [...rokuConditions];
      // React Native libraries put JSX in .js files; Metro's Babel preset reads it there.
      builder.initialOptions.loader = { ".js": "jsx", ...builder.initialOptions.loader };
      const flowCache = openBuildCache(root, "flow-strip");
      builder.onEnd(() => {
        flowCache.prune();
      });
      // Flow-typed files (a @flow pragma) are stripped with Babel; no other file is touched.
      builder.onLoad({ filter: /\.js$/, namespace: "file" }, (args) => {
        if (args.path.includes(`${sep}react-native-roku${sep}`)) return undefined;
        const source = readFileSync(args.path, "utf8");
        if (!hasFlowPragma(source)) return undefined;
        try {
          return { loader: "jsx", contents: stripFlowCached(source, args.path, flowCache) };
        } catch (error) {
          return {
            errors: [
              {
                text: `Cannot strip Flow types from ${relative(root, args.path)}: ${error.message}`,
              },
            ],
          };
        }
      });
      builder.onLoad({ filter: expoAvPlaybackFile }, ({ path }) => ({
        loader: "jsx",
        contents: prepareExpoAvPlayback(readFileSync(path, "utf8"), path),
      }));
      builder.onLoad({ filter: expoSymbolViewFile }, ({ path }) => ({
        loader: "jsx",
        contents: prepareExpoSymbolView(readFileSync(path, "utf8")),
      }));
      // A library file with ES module syntax beside `module.exports = ...` runs as it does
      // under Metro's Babel (build/mixedModules.mjs).
      builder.onLoad(
        { filter: /[\\/]node_modules[\\/].*\.[cm]?[jt]sx?$/, namespace: "file" },
        ({ path }) => {
          const source = readFileSync(path, "utf8");
          const mixed = prepareMixedModule(path, source);
          const lowered = prepareLibraryGenerators(path, mixed?.contents ?? source);
          return lowered === undefined ? mixed : { loader: "jsx", contents: lowered };
        },
      );
      const contextRoot = expandAppContexts ? realpathSync(root) : undefined;
      builder.onLoad({ filter: /\.[cm]?[jt]sx?$/, namespace: "file" }, ({ path }) => {
        const ts = typeScriptSource.test(path);
        const local = contextRoot && relative(contextRoot, path);
        const expand =
          contextRoot &&
          local &&
          !isAbsolute(local) &&
          !local.startsWith(".." + sep) &&
          !local.split(sep).includes("node_modules");
        if (!ts && !expand) return undefined;
        const source = readFileSync(path, "utf8");
        const expanded = expand ? expandRequireContexts(contextRoot, path, source) : undefined;
        // A workspace file may live outside the app and has no node_modules segment.
        const lowered = ts
          ? prepareLibraryGenerators(path, expanded?.contents ?? source)
          : undefined;
        return lowered === undefined
          ? expanded
          : { loader: "jsx", contents: lowered, watchDirs: expanded?.watchDirs };
      });
      // Font files: the module is a small description, and the build packages the fonts
      // that icon libraries load (build/iconFonts.mjs).
      builder.onLoad({ filter: /\.(?:ttf|otf)$/i, namespace: "file" }, (args) => ({
        loader: "json",
        contents: JSON.stringify({
          uri: relative(root, args.path).split(sep).join("/"),
          type: args.path.slice(-3).toLowerCase(),
        }),
      }));
      builder.onLoad({ filter: /.*/, namespace: "roku-disabled" }, () => ({
        loader: "js",
        contents: "module.exports = {};\n",
      }));
      builder.onLoad({ filter: /.*/, namespace: "roku-node-builtin" }, (args) => ({
        loader: "js",
        contents: emptyModuleSource(args.path),
        resolveDir: nodeShimDirectory,
      }));
      builder.onLoad(
        { filter: /@formatjs[/\\]intl-collator[/\\](?:index|polyfill(?:-force)?)\.js$/ },
        (args) => ({
          loader: "js",
          contents: prepareIntlDataModules(args.path, generatedDirectory).contents,
          resolveDir: resolve(args.path, ".."),
        }),
      );
      builder.onLoad({ filter: /@rn-primitives[/\\]portal[/\\]dist[/\\]index\.mjs$/ }, (args) => ({
        loader: "jsx",
        contents: readFileSync(args.path, "utf8"),
      }));
      builder.onLoad(
        {
          filter: /react-native-css-interop[/\\]dist[/\\]runtime[/\\]native[/\\]api\.js$/,
        },
        (args) => ({
          loader: "js",
          contents: prepareNativewindInterop(
            readFileSync(args.path, "utf8"),
            resolveRuntime("interop/nativewind"),
          ),
        }),
      );
      builder.onLoad(
        {
          filter:
            /react-native-css-interop[/\\]dist[/\\]runtime[/\\]native[/\\]native-interop\.js$/,
        },
        (args) => ({
          loader: "js",
          contents: prepareNativewindInputState(readFileSync(args.path, "utf8")),
        }),
      );
      builder.onLoad(
        {
          filter:
            /react-native-css-interop[/\\]dist[/\\]runtime[/\\]native[/\\]appearance-observables\.js$/,
        },
        (args) => ({
          loader: "js",
          contents: prepareNativewindPreferences(readFileSync(args.path, "utf8")),
        }),
      );
      // React Native Firebase's web fallback gets an empty [DEFAULT] app and a Crashlytics
      // that records nothing (build/firebase.mjs).
      builder.onLoad({ filter: firebaseNativeModuleWeb }, (args) => ({
        loader: "js",
        contents: prepareFirebaseNativeModules(readFileSync(args.path, "utf8")),
      }));
      if (dotenvNames.length && !ownModules.has("@env")) {
        builder.onResolve({ filter: /^@env$/ }, () => ({ path: "@env", namespace: "roku-dotenv" }));
        builder.onLoad({ filter: /.*/, namespace: "roku-dotenv" }, () => ({
          loader: "js",
          contents: dotenvImportsSource(root, dotenvNames),
          watchFiles: [envConfigPath(root)],
        }));
      }
      // react-native-config reads the app's env file at build time.
      builder.onResolve({ filter: /^react-native-config$/ }, () => ({
        path: envConfigSpecifier,
        namespace: "roku-env-config",
      }));
      builder.onLoad({ filter: /.*/, namespace: "roku-env-config" }, () => ({
        loader: "js",
        contents: envConfigSource(root),
        watchFiles: [envConfigPath(root)],
        resolveDir: root,
      }));
      builder.onLoad({ filter: /.*/, namespace: "roku-expo-constants" }, () => ({
        loader: "js",
        contents:
          expoConstantsSource(root) ??
          `export { default } from ${JSON.stringify(resolveRuntime("expo-constants"))};
export * from ${JSON.stringify(resolveRuntime("expo-constants"))};`,
        watchFiles: ["package.json", ...expoConfigFiles].map((file) => resolve(root, file)),
        resolveDir: root,
      }));
      // Babel's default-import rule for a CommonJS library, as Metro applies it (build/defaultInterop.mjs).
      builder.onLoad({ filter: /.*/, namespace: "roku-default-interop" }, (args) => ({
        loader: "js",
        contents: interopModuleSource(args.pluginData.target),
        resolveDir: dirname(args.pluginData.target),
        pluginData: builtinResolution,
      }));
      builder.onResolve({ filter: /.*/ }, async (args) => {
        const result = await resolveRoku(args);
        const bareImport =
          args.pluginData !== builtinResolution &&
          args.importer &&
          args.resolveDir &&
          (args.namespace === "file" || args.namespace === "") &&
          !/^(?:\.|\/|#|[A-Za-z]:[\\/])/.test(args.path);
        if (!bareImport || result?.errors?.length || result?.external) return result;
        if (
          !/^(?:import-statement|dynamic-import)$/.test(args.kind) ||
          !isNodeEsmFile(args.importer)
        )
          return result;
        // The file the build would take, whether or not an earlier rule chose it.
        const taken =
          result?.path && (result.namespace ?? "file") === "file"
            ? result
            : result
              ? undefined
              : await builder.resolve(args.path, {
                  kind: args.kind,
                  importer: args.importer,
                  resolveDir: args.resolveDir,
                  pluginData: builtinResolution,
                });
        if (!taken || taken.errors?.length || !taken.path || taken.external) return result;
        if (!needsDefaultInterop({ kind: args.kind, importer: args.importer, file: taken.path }))
          return result;
        return {
          path: taken.path,
          namespace: "roku-default-interop",
          pluginData: { target: taken.path },
          sideEffects: taken.sideEffects,
        };
      });
      const resolveRoku = async (args) => {
        if (args.pluginData === builtinResolution) return;
        // The app's own Roku version of a package (roku.config.json "modules").
        const own = ownModules.get(args.path);
        if (own) return { path: own };
        if (
          videoEntry &&
          (args.path === "react-native-video" || args.path === "react-native-video-roku")
        )
          return { path: videoEntry };
        const sdk = storeAndCrashEntry(args.path, args.importer, root);
        if (sdk) return { path: sdk };
        if (spatialLab && args.path === "react-tv-space-navigation") {
          const actual = await builder.resolve(args.path, {
            resolveDir: args.resolveDir,
            kind: args.kind,
            importer: args.importer,
            pluginData: builtinResolution,
          });
          if (actual.errors.length || !actual.path) return actual;
          return { path: spatialLabEntry(root, actual.path) };
        }
        // A supplied expo-constants is the real library; its native module has the app's config.
        if (args.path === "expo-constants" && !supplied.has("expo-constants"))
          return { path: args.path, namespace: "roku-expo-constants" };
        const adapter = supplied.has(packageNameOf(args.path)) ? null : resolveAdapter(args.path);
        if (adapter) return { path: adapter };
        // An Expo Router app's own files get the router's navigation hooks.
        if (
          routerNavigation &&
          isRouterNavigationImport(args.path, args.importer, routerNavigation)
        )
          return { path: routerNavigation };
        // Compiled code that calls a hook-shaped function as a plain function must not crash.
        if (args.path === "react/compiler-runtime") return { path: compilerRuntime };
        if (args.path === "react" || args.path.startsWith("react/"))
          return { path: resolveReact(args.path) };
        const queryRequest =
          args.path === "@tanstack/react-query" && args.importer
            ? appChoosesQueryContext(args.path, args.importer)
            : undefined;
        if (queryRequest || queryContextFromApp(args.path, args.resolveDir, root)) {
          const result = await builder.resolve(args.path, {
            kind: queryRequest ?? args.kind,
            resolveDir: root,
            pluginData: builtinResolution,
          });
          if (!result.errors.length) return { ...result, pluginData: args.pluginData };
        }
        const appNavigation = navigationFromApp(args.path, args.resolveDir, root);
        const navigationOrigin = appNavigation ? resolve(root, "package.json") : args.importer;
        const leaf =
          nativewindLeaf(args.path, args.importer, require) ??
          reactNavigationLeaf(args.path, navigationOrigin, root, fileOrder);
        if (appNavigation) {
          const resolved = leaf
            ? { path: leaf, warnings: [] }
            : await builder.resolve(args.path, {
                kind: args.kind,
                resolveDir: root,
                pluginData: builtinResolution,
              });
          if (!warnedNavigation) {
            resolved.warnings.push({ text: navigationWorkspaceWarning });
            warnedNavigation = true;
          }
          return { ...resolved, pluginData: args.pluginData };
        }
        if (leaf) return { path: leaf };
        if (args.path.startsWith("react-native/")) {
          const privateAdapter = resolvePrivateImport(args.path);
          if (privateAdapter) return { path: privateAdapter };
        }
        if (args.path.startsWith("react-native/"))
          return {
            errors: [
              {
                text: `Private React Native import needs an explicit Roku adapter: ${args.path} (from ${args.importer})`,
              },
            ],
          };
        const manifest = installedVersionManifest(args.path, args.resolveDir || root);
        if (manifest) return { path: manifest };
        const adapted = supplied.has(packageNameOf(args.path)) ? null : adaptedPackageOf(args.path);
        if (adapted)
          return { errors: [{ text: adaptedSubpathMessage(args.path, adapted, args.importer) }] };
        if (args.path.startsWith("@roku-sdk/"))
          return {
            errors: [
              {
                text: `SDK mechanics belong in the bootstrap, not the React frontend: ${args.path}`,
              },
            ],
          };
        // A package's own path map (`browser` or `react-native` object): another file, or
        // false for an empty module. esbuild applies these to its browser platform only.
        if (args.resolveDir && (args.namespace === "file" || args.namespace === "")) {
          const mapped = browserRemap(args.path, args.resolveDir);
          if (mapped?.disabled)
            return { path: `${args.resolveDir}\0${args.path}`, namespace: "roku-disabled" };
          if (mapped) {
            const resolved = await builder.resolve(mapped.path, {
              kind: args.kind,
              importer: args.importer,
              resolveDir: args.resolveDir,
              pluginData: builtinResolution,
            });
            if (!resolved.errors.length) return { ...resolved, pluginData: args.pluginData };
          }
        }
        const bare =
          args.resolveDir &&
          (args.namespace === "file" || args.namespace === "") &&
          !/^(?:\.|\/|#|[A-Za-z]:[\\/])/.test(args.path);
        if (bare) {
          const standIn = standInFile(args.path);
          if (standIn) return { path: standIn };
          const builtin = nodeBuiltinName(args.path);
          if (builtin) {
            // An installed package of the same name (or a browser path map) wins.
            if (!args.path.startsWith("node:")) {
              const installed = await builder.resolve(args.path, {
                kind: args.kind,
                importer: args.importer,
                resolveDir: args.resolveDir,
                pluginData: builtinResolution,
              });
              if (!installed.errors.length) return { ...installed, pluginData: args.pluginData };
            }
            const shim = nodeShimFile(builtin);
            return shim ? { path: shim } : { path: builtin, namespace: "roku-node-builtin" };
          }
          if (isPromisePolyfill(args.path)) {
            // React Native's own `promise` package is not in a Roku app: an installed one wins,
            // otherwise a small stand-in over the native Promise.
            const installed = await builder.resolve(args.path, {
              kind: args.kind,
              importer: args.importer,
              resolveDir: args.resolveDir,
              pluginData: builtinResolution,
            });
            if (!installed.errors.length) return { ...installed, pluginData: args.pluginData };
            return { path: args.path, namespace: "roku-node-builtin" };
          }
          // react-native before browser, even when a package lists browser first.
          const preferred = preferredEntryFile(
            args.path,
            args.resolveDir,
            args.kind === "require-call" ? "require" : "import",
          );
          if (preferred) {
            const resolved = await builder.resolve(preferred, {
              kind: args.kind,
              resolveDir: dirname(preferred),
              pluginData: builtinResolution,
            });
            if (!resolved.errors.length) return { ...resolved, pluginData: args.pluginData };
          }
        }
        if (args.importer) {
          const selected = resolveRokuRelative(args.importer, args.path, fileOrder, nativeFirst);
          if (selected) {
            const native = resolveBrowserApiSibling(selected, fallbackPlatforms, fileOrder);
            // Preserve package sideEffects metadata when selecting a source
            // variant. Returning only a path retains every re-exported icon.
            const resolved = await builder.resolve(native ?? selected, {
              kind: args.kind,
              resolveDir: args.resolveDir,
              pluginData: builtinResolution,
            });
            const text = native && fallbackReporter.report(native, args.path, args.importer, true);
            return {
              ...resolved,
              pluginData: args.pluginData,
              ...(text ? { warnings: [...resolved.warnings, { text }] } : {}),
            };
          }
          // Roku is an Android-flavoured TV: a module with no Roku, native or
          // plain file uses its .android (then .ios) file.
          if ((args.namespace === "file" || args.namespace === "") && args.resolveDir) {
            const bases = args.path.startsWith(".")
              ? [resolve(args.resolveDir, args.path)]
              : bareImportBases(args.path, args.resolveDir);
            if (bases.length || bare) {
              const first = await builder.resolve(args.path, {
                kind: args.kind,
                importer: args.importer,
                resolveDir: args.resolveDir,
                pluginData: builtinResolution,
              });
              if (bare && !first.errors.length && !first.external && first.path) {
                const selected = resolveRokuAppAlias(first.path, fileOrder, nativeFirst);
                if (selected && selected !== first.path) {
                  const resolved = await builder.resolve(selected, {
                    kind: args.kind,
                    resolveDir: args.resolveDir,
                    pluginData: builtinResolution,
                  });
                  return { ...resolved, pluginData: args.pluginData };
                }
                // Neutral esbuild resolves a bare import without applying the target
                // package's object map to its own entry file (for example qrcode).
                const directory = dirname(first.path);
                const mapped = browserRemap(`./${basename(first.path)}`, directory);
                if (mapped?.disabled) return { path: first.path, namespace: "roku-disabled" };
                if (mapped) {
                  const redirected = await builder.resolve(mapped.path, {
                    kind: args.kind,
                    importer: first.path,
                    resolveDir: directory,
                    pluginData: builtinResolution,
                  });
                  if (!redirected.errors.length)
                    return { ...redirected, pluginData: args.pluginData };
                }
              }
              if (first.errors.length) {
                let file = null;
                for (const base of bases) {
                  file = resolveFallbackSource(base, fallbackPlatforms, { native: true });
                  if (file) break;
                }
                if (file) {
                  const platform = /\.(?:android|ios)\.[^./\\]+$/.test(file);
                  const resolved = await builder.resolve(file, {
                    kind: args.kind,
                    resolveDir: args.resolveDir,
                    pluginData: builtinResolution,
                  });
                  const text = platform
                    ? fallbackReporter.report(file, args.path, args.importer)
                    : undefined;
                  return {
                    ...resolved,
                    pluginData: args.pluginData,
                    ...(text ? { warnings: [...resolved.warnings, { text }] } : {}),
                  };
                }
              }
            }
          }
        }
        return undefined;
      };
    },
  };
}
