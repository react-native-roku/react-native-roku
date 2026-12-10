import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { RokuUserError } from "./errors.mjs";

/**
 * A library that supplies its own Roku native modules says so in its
 * package.json, and the app lists the library in `dependencies`:
 *
 *   "react-native-roku": { "nativeModules": { "RNCAsyncStorage": "./roku/RNCAsyncStorage.ts" } }
 *
 * The keys are native module names. Each value is a file inside the package
 * whose default export builds the module (see docs/library-support.md).
 */

/** The installed package.json of `name`, found the way Node finds it, or undefined. */
function installedManifest(root, name) {
  for (let directory = resolve(root); ; directory = dirname(directory)) {
    const path = resolve(directory, "node_modules", name, "package.json");
    if (existsSync(path)) return path;
    if (dirname(directory) === directory) return undefined;
  }
}

/** The package name of an import specifier: `@scope/name` or `name`, without a subpath. */
export function packageNameOf(specifier) {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/**
 * Reads the native modules the app's dependencies declare. Nothing in a
 * dependency runs: only package.json files are read. Returns the list of
 * `{ name, file, package, version }` (sorted by module name) and the set of
 * packages that declare at least one module.
 */
export function libraryNativeModules(root) {
  const modules = [];
  const packages = new Set();
  let dependencies;
  try {
    dependencies = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).dependencies;
  } catch {
    return { modules, packages };
  }
  const owners = new Map();
  for (const name of Object.keys(dependencies ?? {})) {
    const path = installedManifest(root, name);
    if (!path) continue;
    let manifest;
    try {
      manifest = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      continue;
    }
    const declared = manifest?.["react-native-roku"]?.nativeModules;
    if (declared === undefined) continue;
    if (!declared || typeof declared !== "object" || Array.isArray(declared))
      throw new RokuUserError(
        `${path}: "react-native-roku.nativeModules" must map native module names to files in the package, for example {"RNCAsyncStorage": "./roku/RNCAsyncStorage.ts"}.`,
      );
    const directory = dirname(path);
    for (const [moduleName, target] of Object.entries(declared)) {
      if (!moduleName)
        throw new RokuUserError(
          `${path}: "react-native-roku.nativeModules" has an empty native module name.`,
        );
      const label = `"react-native-roku.nativeModules.${moduleName}"`;
      if (typeof target !== "string" || !target.startsWith("./"))
        throw new RokuUserError(
          `${path}: ${label} must be a path in the package starting with "./"; got ${JSON.stringify(target)}.`,
        );
      const file = resolve(directory, target);
      const inside = relative(directory, file);
      if (
        inside.startsWith("..") ||
        isAbsolute(inside) ||
        !existsSync(file) ||
        !statSync(file).isFile() ||
        // A link inside the package must not lead out of it.
        relative(realpathSync(directory), realpathSync(file)).startsWith("..")
      )
        throw new RokuUserError(
          `${path}: ${label} points to ${target}, which is not a file inside the package.`,
        );
      const other = owners.get(moduleName);
      if (other)
        throw new RokuUserError(
          `The native module ${JSON.stringify(moduleName)} is declared by both ${other} and ${name}. Only one installed library can supply a native module of one name.`,
        );
      owners.set(moduleName, name);
      packages.add(name);
      modules.push({ name: moduleName, file, package: name, version: manifest.version });
    }
  }
  return { modules: modules.sort((a, b) => a.name.localeCompare(b.name)), packages };
}

/**
 * The lines of the generated application entry that register the modules, or
 * an empty list when no installed library declares any. Each file loads when its
 * name is first looked up, not before.
 */
export function nativeModuleRegistrations(modules) {
  if (!modules.length) return [];
  return [
    'import { registerNativeModule } from "react-native-roku/native";',
    ...modules.map(
      ({ name, file }) =>
        `registerNativeModule(${JSON.stringify(name)}, (platform) => require(${JSON.stringify(file)}).default(platform));`,
    ),
  ];
}

/** The build message that says which libraries supplied which native modules, or undefined. */
export function nativeModulesMessage(modules) {
  if (!modules.length) return;
  const byPackage = new Map();
  for (const item of modules) {
    const key = `${item.package}${item.version ? `@${item.version}` : ""}`;
    byPackage.set(key, [...(byPackage.get(key) ?? []), item.name]);
  }
  return `Native modules from installed libraries: ${[...byPackage]
    .map(([library, names]) => `${names.join(", ")} (${library})`)
    .join("; ")}.`;
}
