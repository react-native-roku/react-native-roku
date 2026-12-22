const { nativeRootEngineModule } = require("./nativeRootEngine.mjs");
const { dirname, resolve } = require("node:path");
const { adaptedPackageOf, adaptedSubpathMessage, resolveAdapter } = require("./index.mjs");
const { resolvePrivateImport } = require("./privateImports.mjs");
const {
  appPlatformFileOrder,
  libraryFileOverlay,
  resolveRokuAppAlias,
  resolveRokuRelative,
} = require("./resolution.mjs");
const { projectPlugins, fixtureHooks } = require("./projectPlugins.mjs");
const { reactResolver } = require("./rendererReact.mjs");
const { appDotenvImports, writeDotenvImportsModule } = require("./envConfig.mjs");
const { appModules } = require("./appModules.mjs");
const { libraryNativeModules, libraryRequest } = require("./libraryNativeModules.mjs");
const {
  appFallbackPlatforms,
  createFallbackReporter,
  resolveBrowserApiSibling,
} = require("./platformFallback.mjs");
const {
  installedVersionManifest,

  preferredEntryFile,
  preferredConditions,
  sharedContextFromApp,
} = require("./packageResolution.mjs");
const {
  isPromisePolyfill,
  nodeBuiltinName,
  nodeShimFile,
  standInFile,
  writeEmptyModule,
} = require("./nodeBuiltins.mjs");
exports.withRokuBabelTransformer = require("./metroTransformer.cjs").withRokuBabelTransformer;
/** Target-scoped Metro resolver integration. SDK packaging/HMR is a separate stage. */
exports.withRoku = function withRoku(
  config,
  {
    root = config.projectRoot ?? process.cwd(),
    routerNavigation,
    defines,
    outputDirectory,
    library = libraryNativeModules(root),
  } = {},
) {
  const ownModules = appModules(root);
  // The libraries whose .native files win over their plain ones.
  const nativeFirst = library.nativeFirst;
  // Library files that a companion replaces (`files` in its package.json).
  const overlay = libraryFileOverlay(library.overlays);
  const resolveReact = reactResolver(root);
  const dotenvNames = appDotenvImports(root);
  // Metro's initial file map must contain generated modules before resolution starts.
  const dotenvModule = dotenvNames.length ? writeDotenvImportsModule(root, dotenvNames) : undefined;
  const fileOrder = appPlatformFileOrder(root);
  const { shared, resolveLibrary, observer } = projectPlugins(root);
  const hooks = fixtureHooks()?.bundler(root, library, ownModules, true);
  const previous = config.resolver?.resolveRequest;
  const fallbackPlatforms = appFallbackPlatforms(root);
  const fallbackReporter = createFallbackReporter(root);
  let warnedPlugin = false;
  const resolveFor = (context, name, platform) =>
    previous ? previous(context, name, platform) : context.resolveRequest(context, name, platform);
  const rokuConfig = {
    ...config,
    resolver: {
      ...config.resolver,
      platforms: [...new Set([...(config.resolver?.platforms ?? []), "roku"])],
      // Package `exports` conditions for Roku: react-native, then browser, as the build's
      // other bundler does. Metro reads object-form `react-native` and `browser` maps itself.
      unstable_conditionsByPlatform: {
        ...config.resolver?.unstable_conditionsByPlatform,
        roku: [
          ...new Set([
            ...(config.resolver?.unstable_conditionsByPlatform?.roku ?? []),
            ...preferredConditions,
          ]),
        ],
      },
      resolveRequest(context, name, platform) {
        if (platform === "roku") {
          const engine = nativeRootEngineModule(
            name,
            context.originModulePath,
            defines,
            outputDirectory,
          );
          if (engine) return { type: "sourceFile", filePath: engine };
          const { entry, fallback } = libraryRequest(
            library,
            ownModules,
            name,
            context.originModulePath && dirname(context.originModulePath),
          );
          if (entry) return { type: "sourceFile", filePath: entry };
          const fixture = hooks?.resolve(name, context.originModulePath, fallback);
          if (fixture) return { type: "sourceFile", filePath: fixture.path };
          if (observer && name === observer.specifier) {
            const actual = resolveFor(context, name, platform);
            return actual.type === "sourceFile"
              ? { type: "sourceFile", filePath: observer.wrap(root, actual.filePath) }
              : actual;
          }
          const adapter = fallback ? resolveAdapter(name) : null;
          if (adapter) return { type: "sourceFile", filePath: adapter };
          if (name === "@env" && dotenvModule)
            return { type: "sourceFile", filePath: writeDotenvImportsModule(root, dotenvNames) };
          if (name === "react" || name.startsWith("react/"))
            return {
              type: "sourceFile",
              filePath: resolveReact(name),
            };
          if (sharedContextFromApp(name, dirname(context.originModulePath), root, shared))
            return resolveFor(
              { ...context, originModulePath: resolve(root, "package.json") },
              name,
              platform,
            );
          const privateAdapter = name.startsWith("react-native/") && resolvePrivateImport(name);
          if (privateAdapter) return { type: "sourceFile", filePath: privateAdapter };
          if (name.startsWith("react-native/") || name.startsWith("@roku-sdk/"))
            throw Error(`Unadapted native import in Roku frontend: ${name}`);
          const manifest = installedVersionManifest(name, dirname(context.originModulePath));
          if (manifest) return { type: "sourceFile", filePath: manifest };
          const adapted = fallback ? adaptedPackageOf(name) : null;
          if (adapted) throw Error(adaptedSubpathMessage(name, adapted, context.originModulePath));
          const choice = resolveLibrary(
            name,
            context.originModulePath,
            fileOrder,
            library,
            routerNavigation,
          );
          if (choice.warning && !warnedPlugin) {
            console.warn("react-native-roku: " + choice.warning);
            warnedPlugin = true;
          }
          if (choice.path) return { type: "sourceFile", filePath: choice.path };
          if (choice.fromApp)
            return resolveFor(
              { ...context, originModulePath: resolve(root, "package.json") },
              name,
              platform,
            );
          const selected = resolveRokuRelative(
            context.originModulePath,
            name,
            fileOrder,
            nativeFirst,
          );
          if (selected) {
            const native = resolveBrowserApiSibling(selected, fallbackPlatforms, fileOrder);
            if (native) {
              const text = fallbackReporter.report(native, name, context.originModulePath, true);
              if (text) console.warn("react-native-roku: " + text);
            }
            return { type: "sourceFile", filePath: native ?? selected };
          }
          if (!/^(?:\.|\/|#|[A-Za-z]:[\\/])/.test(name)) {
            // react-dom needs a DOM: a small stand-in replaces it, installed or not.
            const standIn = standInFile(name);
            if (standIn) return { type: "sourceFile", filePath: standIn };
            const builtin = nodeBuiltinName(name);
            if (builtin) {
              // An installed package of that name wins; otherwise a bundled shim or an
              // empty module that says so once in development.
              if (!name.startsWith("node:"))
                try {
                  return resolveFor(context, name, platform);
                } catch {}
              const shim = nodeShimFile(builtin);
              return { type: "sourceFile", filePath: shim ?? writeEmptyModule(root, builtin) };
            }
            if (isPromisePolyfill(name)) {
              // React Native's `promise` package: an installed one wins, otherwise a stand-in.
              try {
                return resolveFor(context, name, platform);
              } catch {}
              return { type: "sourceFile", filePath: writeEmptyModule(root, name) };
            }
            // react-native before browser, even when a package lists browser first.
            const preferred = preferredEntryFile(
              name,
              dirname(context.originModulePath),
              "require",
            );
            if (preferred) return { type: "sourceFile", filePath: preferred };
          }
        }
        if (platform !== "roku") return resolveFor(context, name, platform);
        // Roku is an Android-flavoured TV: a module with no .roku, .native or
        // plain file uses its .android (then .ios) file. Metro has already
        // preferred anything Roku or native, so this only runs for what failed.
        try {
          const resolved = resolveFor(context, name, platform);
          if (resolved.type !== "sourceFile") return resolved;
          const selected = resolveRokuAppAlias(resolved.filePath, fileOrder, nativeFirst);
          return selected && selected !== resolved.filePath
            ? { ...resolved, filePath: selected }
            : resolved;
        } catch (failure) {
          for (const fallback of fallbackPlatforms) {
            let resolution;
            try {
              resolution = resolveFor(context, name, fallback);
            } catch {
              continue;
            }
            if (resolution?.type === "sourceFile") {
              const text = fallbackReporter.report(
                resolution.filePath,
                name,
                context.originModulePath,
              );
              if (text) console.warn("react-native-roku: " + text);
            }
            return resolution;
          }
          throw failure;
        }
      },
    },
  };
  if (!overlay) return rokuConfig;
  // A file that a companion replaces is found after Metro picked it, whether it was reached
  // by a relative import inside the library or by a package subpath.
  const resolveRequest = rokuConfig.resolver.resolveRequest;
  return {
    ...rokuConfig,
    resolver: {
      ...rokuConfig.resolver,
      resolveRequest(context, name, platform) {
        const resolution = resolveRequest(context, name, platform);
        if (platform !== "roku" || resolution?.type !== "sourceFile") return resolution;
        const file = overlay(resolution.filePath, context.originModulePath);
        return file ? { type: "sourceFile", filePath: file } : resolution;
      },
    },
  };
};
