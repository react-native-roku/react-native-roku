import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { RokuUserError } from "./errors.mjs";

/**
 * A library that supplies its own Roku native modules or native views says so in
 * its package.json, and the app lists the library in `dependencies`:
 *
 *   "react-native-roku": {
 *     "nativeModules": { "RNCAsyncStorage": "./roku/RNCAsyncStorage.ts" },
 *     "nativeComponents": { "RCTVideo": "./roku/RCTVideo.tsx" }
 *   }
 *
 * The keys are native module names and native component (view) names. Each value
 * is a file inside the package whose default export builds the module, or the
 * view's component (see docs/library-support.md). Either key works alone.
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

/** The wording of each kind of declaration, for the messages that name one. */
const kinds = {
  nativeModules: { noun: "native module", example: "RNCAsyncStorage", file: "RNCAsyncStorage.ts" },
  nativeComponents: { noun: "native component", example: "RCTVideo", file: "RCTVideo.tsx" },
};

/**
 * Reads what the app's dependencies declare. Nothing in a dependency runs: only
 * package.json files are read. Returns `modules` and `components`, each a list of
 * `{ name, file, package, version }` sorted by name, and the set of packages that
 * declare at least one of either (the packages that supply their own Roku code).
 */
export function libraryNativeModules(root) {
  const found = { nativeModules: [], nativeComponents: [] };
  const packages = new Set();
  const result = () => ({
    modules: found.nativeModules.sort((a, b) => a.name.localeCompare(b.name)),
    components: found.nativeComponents.sort((a, b) => a.name.localeCompare(b.name)),
    packages,
  });
  let dependencies;
  try {
    dependencies = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).dependencies;
  } catch {
    return result();
  }
  const owners = { nativeModules: new Map(), nativeComponents: new Map() };
  for (const name of Object.keys(dependencies ?? {})) {
    const path = installedManifest(root, name);
    if (!path) continue;
    let manifest;
    try {
      manifest = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      continue;
    }
    for (const [key, { noun, example, file: exampleFile }] of Object.entries(kinds)) {
      const declared = manifest?.["react-native-roku"]?.[key];
      if (declared === undefined) continue;
      if (!declared || typeof declared !== "object" || Array.isArray(declared))
        throw new RokuUserError(
          `${path}: "react-native-roku.${key}" must map ${noun} names to files in the package, for example {"${example}": "./roku/${exampleFile}"}.`,
        );
      const directory = dirname(path);
      for (const [itemName, target] of Object.entries(declared)) {
        if (!itemName)
          throw new RokuUserError(`${path}: "react-native-roku.${key}" has an empty ${noun} name.`);
        const label = `"react-native-roku.${key}.${itemName}"`;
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
        const other = owners[key].get(itemName);
        if (other)
          throw new RokuUserError(
            `The ${noun} ${JSON.stringify(itemName)} is declared by both ${other} and ${name}. Only one installed library can supply a ${noun} of one name.`,
          );
        owners[key].set(itemName, name);
        packages.add(name);
        found[key].push({ name: itemName, file, package: name, version: manifest.version });
      }
    }
  }
  return result();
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

/**
 * The lines of the generated application entry that register the native views, or
 * an empty list when no installed library declares any. Each file loads when its
 * name is first looked up, not before.
 */
export function nativeComponentRegistrations(components) {
  if (!components.length) return [];
  return [
    'import { registerNativeComponent } from "react-native-roku/native";',
    ...components.map(
      ({ name, file }) =>
        `registerNativeComponent(${JSON.stringify(name)}, (platform) => require(${JSON.stringify(file)}).default(platform));`,
    ),
  ];
}

/**
 * The build message that says which libraries supplied which native modules and
 * views, or undefined. Views are marked "(view)".
 */
export function nativeModulesMessage(modules, components = []) {
  if (!modules.length && !components.length) return;
  const byPackage = new Map();
  const add = (item, label) => {
    const key = `${item.package}${item.version ? `@${item.version}` : ""}`;
    byPackage.set(key, [...(byPackage.get(key) ?? []), label]);
  };
  for (const item of modules) add(item, item.name);
  for (const item of components) add(item, `${item.name} (view)`);
  const what = !components.length ? "modules" : !modules.length ? "views" : "modules and views";
  return `Native ${what} from installed libraries: ${[...byPackage]
    .map(([library, names]) => `${names.join(", ")} (${library})`)
    .join("; ")}.`;
}
