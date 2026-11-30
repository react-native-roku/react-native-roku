const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { adaptedPackageOf, adaptedSubpathMessage, resolveAdapter } = require("./index.mjs");
const { resolveRokuRelative } = require("./resolution.mjs");
const { nativewindLeaf } = require("./nativewind.mjs");
const { reactNavigationLeaf } = require("./reactNavigation.mjs");
const { envConfigSpecifier, writeEnvConfigModule } = require("./envConfig.mjs");
const { appModules } = require("./appModules.mjs");
const { isRouterNavigationImport } = require("./expoRoutes.mjs");
exports.withRokuBabelTransformer = require("./metroTransformer.cjs").withRokuBabelTransformer;
/** Target-scoped Metro resolver integration. SDK packaging/HMR is a separate stage. */
exports.withRoku = function withRoku(
  config,
  { root = config.projectRoot ?? process.cwd(), routerNavigation } = {},
) {
  const nativeRequire = createRequire(resolve(root, "package.json"));
  const ownModules = appModules(root);
  const previous = config.resolver?.resolveRequest;
  return {
    ...config,
    resolver: {
      ...config.resolver,
      platforms: [...new Set([...(config.resolver?.platforms ?? []), "roku"])],
      resolveRequest(context, name, platform) {
        if (platform === "roku") {
          // The app's own Roku version of a package (roku.config.json "modules").
          const own = ownModules.get(name);
          if (own) return { type: "sourceFile", filePath: own };
          const adapter = resolveAdapter(name);
          if (adapter) return { type: "sourceFile", filePath: adapter };
          if (
            routerNavigation &&
            isRouterNavigationImport(name, context.originModulePath, routerNavigation)
          )
            return { type: "sourceFile", filePath: routerNavigation };
          if (name === envConfigSpecifier)
            return { type: "sourceFile", filePath: writeEnvConfigModule(root) };
          if (name === "react" || name.startsWith("react/"))
            return {
              type: "sourceFile",
              filePath: nativeRequire.resolve(name),
            };
          if (name.startsWith("react-native/") || name.startsWith("@roku-sdk/"))
            throw Error(`Unadapted native import in Roku frontend: ${name}`);
          const adapted = adaptedPackageOf(name);
          if (adapted) throw Error(adaptedSubpathMessage(name, adapted, context.originModulePath));
          const leaf =
            nativewindLeaf(name, context.originModulePath, nativeRequire) ??
            reactNavigationLeaf(name, context.originModulePath);
          if (leaf) return { type: "sourceFile", filePath: leaf };
          const selected = resolveRokuRelative(context.originModulePath, name);
          if (selected) return { type: "sourceFile", filePath: selected };
        }
        return previous
          ? previous(context, name, platform)
          : context.resolveRequest(context, name, platform);
      },
    },
  };
};
