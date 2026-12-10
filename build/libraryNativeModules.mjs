import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { builtInNativeModules } from "./builtInNativeModules.mjs";
import { RokuUserError } from "./errors.mjs";
import { satisfiesRange } from "./semverRange.mjs";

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
 *
 * A separate "companion" package can hold the Roku files for a library it does not
 * own. It names that library with `"for"`, and the app installs both:
 *
 *   "react-native-roku": { "for": "some-library", "nativeModules": { ... } }
 *
 * The declarations count only when the library is installed. The companion's
 * `peerDependencies` range for the library is checked, and a mismatch only warns.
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
 * `{ name, file, package, version, for }` sorted by name (`for` is `{ name, version }`
 * of the library a companion serves, or undefined), the set of packages that supply
 * their own Roku code (those that declare something, and the libraries companions
 * serve), and `warnings` about companions (see above). `builtIns` lists, as
 * `{ name, file }` sorted by name, the native modules this package supplies for
 * libraries the app has installed (build/builtInNativeModules.mjs). They are
 * registered like the others, but they are not libraries' own Roku code: they
 * are not in `modules` or `packages`, and the build does not mention them. A name
 * that an installed library or companion declares wins over a built-in.
 */
export function libraryNativeModules(root) {
  const found = { nativeModules: [], nativeComponents: [] };
  const packages = new Set();
  const warnings = [];
  const builtIns = [];
  const result = () => ({
    modules: found.nativeModules.sort((a, b) => a.name.localeCompare(b.name)),
    components: found.nativeComponents.sort((a, b) => a.name.localeCompare(b.name)),
    builtIns: builtIns.sort((a, b) => a.name.localeCompare(b.name)),
    packages,
    warnings,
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
    const rokuField = manifest?.["react-native-roku"];
    // A companion's declarations count only when the library it serves is installed.
    let serves;
    if (rokuField?.for !== undefined) {
      if (typeof rokuField.for !== "string" || !rokuField.for)
        throw new RokuUserError(
          `${path}: "react-native-roku.for" must be the name of the library the package gives Roku support to, for example "@react-native-async-storage/async-storage"; got ${JSON.stringify(rokuField.for)}.`,
        );
      if (rokuField.nativeModules === undefined && rokuField.nativeComponents === undefined)
        throw new RokuUserError(
          `${path}: "react-native-roku.for" names ${rokuField.for}, but the package declares no "nativeModules" or "nativeComponents".`,
        );
      const libraryPath = installedManifest(root, rokuField.for);
      const label = `${name}${manifest.version ? `@${manifest.version}` : ""}`;
      if (!libraryPath) {
        warnings.push(
          `${name} supplies Roku support for ${rokuField.for}, which this app does not install, so it is not used.`,
        );
        continue;
      }
      let installed;
      try {
        installed = JSON.parse(readFileSync(libraryPath, "utf8")).version;
      } catch {}
      serves = { name: rokuField.for, version: installed };
      packages.add(rokuField.for);
      const range = manifest.peerDependencies?.[rokuField.for];
      if (
        typeof range === "string" &&
        typeof installed === "string" &&
        satisfiesRange(installed, range) === false
      )
        warnings.push(
          `${label} was written for ${rokuField.for} ${range}, and ${installed} is installed. Its Roku support may be incomplete.`,
        );
    }
    for (const [key, { noun, example, file: exampleFile }] of Object.entries(kinds)) {
      const declared = rokuField?.[key];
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
        found[key].push({
          name: itemName,
          file,
          package: name,
          version: manifest.version,
          for: serves,
        });
      }
    }
  }
  for (const { name, file, packages: names } of builtInNativeModules) {
    if (owners.nativeModules.has(name)) continue;
    if (names.some((library) => installedManifest(root, library))) builtIns.push({ name, file });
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
    const served = item.for
      ? ` for ${item.for.name}${item.for.version ? `@${item.for.version}` : ""}`
      : "";
    const key = `${item.package}${item.version ? `@${item.version}` : ""}${served}`;
    byPackage.set(key, [...(byPackage.get(key) ?? []), label]);
  };
  for (const item of modules) add(item, item.name);
  for (const item of components) add(item, `${item.name} (view)`);
  const what = !components.length ? "modules" : !modules.length ? "views" : "modules and views";
  return `Native ${what} from installed libraries: ${[...byPackage]
    .map(([library, names]) => `${names.join(", ")} (${library})`)
    .join("; ")}.`;
}
