import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import { installedManifest, rendererPeer } from "./dependencyGraph.mjs";
import { packageFile, validateTrustedLibraries } from "./libraryNativeModules.mjs";
import { RokuUserError } from "./errors.mjs";
import { fixtureMode } from "./registry.mjs";

const load = createRequire(import.meta.url);
function names(value, key) {
  const list = value[key] ?? [];
  if (
    !Array.isArray(list) ||
    list.some((name) => typeof name !== "string" || !/^(?:@[\w.-]+\/)?[\w][\w.-]*$/.test(name))
  )
    throw new RokuUserError(`roku.config.json "${key}" must be a list of package names.`);
  return [...new Set(list)];
}
// A package declaration alone never grants permission to execute build code.
export function fixtureHooks() {
  return fixtureMode ? load("../legacy/bundlers.mjs") : undefined;
}
export function pluginFile(root, name, trustedLibraries, warnings = []) {
  const manifest = installedManifest(root, name);
  if (!manifest)
    throw new RokuUserError(
      `Build plugin ${name} is not installed. Install a Roku-enabled version or configure a component entry.`,
    );
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  const peer = rendererPeer(manifest, name, pkg);
  if (peer.warning) warnings.push(peer.warning);
  const spec = pkg["react-native-roku"];
  if (!spec?.buildPlugin)
    throw new RokuUserError(
      `Installed ${name} does not declare a Roku build plugin. Install a Roku-enabled ${name} release or configure a component entry.`,
    );
  // A companion hook is selected by its own package name, never the target's.
  if (spec.libraries !== undefined || spec.for !== undefined) {
    validateTrustedLibraries(trustedLibraries);
    const provider = name + "@" + pkg.version;
    if (!pkg.version || !Array.isArray(trustedLibraries) || !trustedLibraries.includes(provider))
      throw new RokuUserError(
        "Review companion build plugin " + provider + " and add it to trustedLibraries.",
      );
  }
  return packageFile(manifest, "buildPlugin", spec.buildPlugin, dirname(manifest));
}
export function projectPlugins(root, value) {
  const file = resolve(root, "roku.config.json");
  value ??= existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const warnings = [];
  const files = names(value, "buildPlugins").map((name) =>
    pluginFile(root, name, value.trustedLibraries, warnings),
  );
  if (files.length && process.env.ROKU_DEV_PASSWORD !== undefined)
    throw new RokuUserError("Run build plugins in a separate process without ROKU_DEV_PASSWORD.");
  const plugins = files.map((file) => load(file));
  if (fixtureMode && value.buildPlugins === undefined) plugins.push(load("../legacy/project.mjs"));
  let observer;
  if (value.labFocus === "spatial-navigation") {
    const script = "../scripts/lab/spatialNavigation.mjs";
    if (!existsSync(new URL(script, import.meta.url)))
      throw new RokuUserError(
        "Spatial focus instrumentation requires the renderer development checkout.",
      );
    observer = load(script);
  }
  const shared = new Set(
    names(value, "sharedPackages").concat(plugins.flatMap((p) => p.sharedPackages ?? [])),
  );
  const require = createRequire(resolve(root, "package.json"));
  return {
    plugins,
    warnings,
    observer,
    shared,
    provider: plugins.find((p) => p.entry && (!value.entry || value.entry === p.entry)),
    resolveLibrary(specifier, importer, fileOrder, library, facade) {
      for (const plugin of plugins) {
        if (facade && plugin.isRouterNavigationImport?.(specifier, importer, facade))
          return { path: facade };
        const result = plugin.resolveLibrary?.({
          specifier,
          importer,
          root,
          fileOrder,
          library,
          require,
        });
        if (result) return result;
      }
      return {};
    },
  };
}
