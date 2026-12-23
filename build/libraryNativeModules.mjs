import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { bindingImportWarnings } from "./bindingImports.mjs";
import { RokuUserError } from "./errors.mjs";
import { adapterModules, resolveRuntime } from "./index.mjs";
import { platformFileSuffixes, sourceExtensions } from "./resolution.mjs";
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
 *
 * One companion can serve several libraries, with one section for each:
 *
 *   "react-native-roku": { "libraries": { "some-library": { "nativeModules": { ... } } } }
 *
 * `for` with the same keys beside it means `libraries` with one section. A section may
 * also have `setup` (a file that runs before the app's code), `files` (a library file that
 * the companion replaces), `nativeFiles: false` (keep the usual file order) and
 * `appManifest: true` (its Roku code reads the app's config). A native module name given as
 * `null` is declared absent. See docs/library-support.md.
 */

/**
 * The libraries the app keeps on react-native-roku's built-in adapter even when a package that
 * supplies Roku code for them is installed (`"keepAdapters"` in roku.config.json), as a set of
 * package names. Each name must be a package this version has an adapter for.
 */
export function readKeptAdapters(value, path = "roku.config.json") {
  if (value === undefined) return new Set();
  if (!Array.isArray(value) || value.some((name) => typeof name !== "string" || !name))
    throw new RokuUserError(
      `${path}: "keepAdapters" must be a list of library names, for example ["expo-secure-store"]; got ${JSON.stringify(value)}.`,
    );
  for (const name of value)
    if (packageNameOf(name) !== name || !adapterModules[name])
      throw new RokuUserError(
        `${path}: "keepAdapters" names ${JSON.stringify(name)}, which has no built-in adapter in this version of react-native-roku, so it cannot stay on one. List package names from the compatibility table, for example "expo-secure-store".`,
      );
  return new Set(value);
}

/** The app's `"keepAdapters"`, checked, or an empty set when roku.config.json has none. */
export function appKeptAdapters(root) {
  const path = resolve(root, "roku.config.json");
  if (!existsSync(path)) return new Set();
  return readKeptAdapters(JSON.parse(readFileSync(path, "utf8")).keepAdapters, path);
}

import { dependencyGraph, installedManifest } from "./dependencyGraph.mjs";

/** The package name of an import specifier: `@scope/name` or `name`, without a subpath. */
export function packageNameOf(specifier) {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** Keep library-owned bindings local to the installed copy that declared them. */
export function suppliesImport(plan, specifier, directory) {
  const name = packageNameOf(specifier);
  if (!plan.packages.has(name)) return false;
  const expected = plan.manifests?.get(name);
  if (!directory || !expected) return true;
  const actual = installedManifest(directory, name);
  return !!actual && (actual === expected || realpathSync(actual) === expected);
}

/** The wording of each kind of declaration, for the messages that name one. */
const kinds = {
  nativeModules: { noun: "native module", example: "RNCAsyncStorage", file: "RNCAsyncStorage.ts" },
  nativeComponents: { noun: "native component", example: "RCTVideo", file: "RCTVideo.tsx" },
};
/** What a package that declares its own Roku code for itself may list. */
const ownKeys = [
  "buildPlugin",
  "entry",
  "subpaths",
  "nativeModules",
  "nativeComponents",
  "setup",
  "appManifest",
  "files",
  "nativeFiles",
];
/** What a section for a library may list. */
const sectionKeys = [
  "nativeModules",
  "nativeComponents",
  "setup",
  "files",
  "nativeFiles",
  "appManifest",
  "entry",
  "subpaths",
];
const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const quoted = (names) => names.map((name) => `"${name}"`).join(", ");

/**
 * The sections of one package's `react-native-roku` field, as `{ library, spec, at }`:
 * `library` is the library a section serves (undefined for a package that declares for itself),
 * `spec` its keys and `at(key)` the text that names a key in a message. The shape is checked
 * here whether or not the libraries are installed.
 */
export function readSections(path, field) {
  if (!isObject(field)) return [];
  const { binding, ...declaration } = field;
  const { for: serves, libraries } = declaration;
  if (serves !== undefined && libraries !== undefined)
    throw new RokuUserError(
      `${path}: "react-native-roku" has both "for" and "libraries". Use "for" for one library, or "libraries" with one section for each library, not both.`,
    );
  const checkKeys = (spec, allowed, where, hint) => {
    for (const key of Object.keys(spec))
      if (!allowed.includes(key))
        throw new RokuUserError(
          `${path}: ${where} has the unknown key "${key}". ${hint ?? `The keys are ${quoted(allowed)}.`} A package written for a newer react-native-roku may use keys this version does not know.`,
        );
  };
  if (libraries !== undefined) {
    if (!isObject(libraries) || !Object.keys(libraries).length)
      throw new RokuUserError(
        `${path}: "react-native-roku.libraries" must map library names to a section each, for example {"some-library": {"nativeModules": {"RNSomeModule": "./roku/RNSomeModule.ts"}}}.`,
      );
    checkKeys(
      declaration,
      ["libraries", "buildPlugin"],
      '"react-native-roku"',
      'Put it inside a section of "libraries".',
    );
    return Object.entries(libraries).map(([library, spec]) => {
      const where = `"react-native-roku.libraries.${library}"`;
      if (!library || !isObject(spec))
        throw new RokuUserError(
          `${path}: ${where} must be a section with ${quoted(sectionKeys)} for the library "${library}".`,
        );
      checkKeys(spec, sectionKeys, where);
      if (!sectionKeys.some((key) => spec[key] !== undefined))
        throw new RokuUserError(
          `${path}: ${where} declares nothing. Add at least one of ${quoted(sectionKeys)}.`,
        );
      return { library, spec, at: (key) => `"react-native-roku.libraries.${library}.${key}"` };
    });
  }
  if (serves !== undefined) {
    if (typeof serves !== "string" || !serves)
      throw new RokuUserError(
        `${path}: "react-native-roku.for" must be the name of the library the package gives Roku support to, for example "@react-native-async-storage/async-storage"; got ${JSON.stringify(serves)}.`,
      );
    const { for: _, ...spec } = declaration;
    checkKeys(spec, sectionKeys, '"react-native-roku"');
    if (!sectionKeys.some((key) => spec[key] !== undefined))
      throw new RokuUserError(
        `${path}: "react-native-roku.for" names ${serves}, but the package declares no "nativeModules" or "nativeComponents" (nor ${quoted(sectionKeys.slice(2))}). Declare at least one of them.`,
      );
    return [{ library: serves, spec, at: (key) => `"react-native-roku.${key}"` }];
  }
  checkKeys(
    declaration,
    ownKeys,
    '"react-native-roku"',
    `A package that declares Roku code for itself may list ${quoted(ownKeys)}. To supply another library, add "for" or "libraries".`,
  );
  return [{ library: undefined, spec: field, at: (key) => `"react-native-roku.${key}"` }];
}

/** Validate native names and files the same way in the app and the author CLI. */
export function* nativeDeclarations(path, { spec, at }) {
  for (const [key, { noun, example, file: exampleFile }] of Object.entries(kinds)) {
    const declared = spec[key];
    if (declared === undefined) continue;
    if (!declared || typeof declared !== "object" || Array.isArray(declared))
      throw new RokuUserError(
        `${path}: ${at(key)} must map ${noun} names to files in the package, for example {"${example}": "./roku/${exampleFile}"}.`,
      );
    for (const [itemName, target] of Object.entries(declared)) {
      if (!itemName) throw new RokuUserError(`${path}: ${at(key)} has an empty ${noun} name.`);
      const itemLabel = `"${at(key).slice(1, -1)}.${itemName}"`;
      const file =
        key === "nativeModules" && target === null
          ? null
          : packageFile(path, itemLabel, target, dirname(path));
      yield { key, noun, itemName, file };
    }
  }
}

/** The file `target` names inside the package at `directory`, or an error that names `label`. */
export function packageFile(path, label, target, directory) {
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
  return file;
}

/** Whether the library at `root` has a file for `key` in any platform variant and extension. */
function libraryHasFile(root, key) {
  const base = resolve(root, key);
  for (const variant of ["", ...platformFileSuffixes])
    for (const extension of sourceExtensions) {
      const file = base + variant + extension;
      if (existsSync(file) && statSync(file).isFile()) return true;
    }
  return false;
}

/** Legacy behavior is deliberately scoped to the consuming project. */
export function legacyAdaptersEnabled(root) {
  const path = resolve(root, "roku.config.json");
  return existsSync(path) && JSON.parse(readFileSync(path, "utf8")).legacyAdapters === true;
}

// Both frontends use this order before considering any optional fallback.
export function libraryRequest(plan, overrides, request, directory) {
  // Never let an ancestor installation supply a missing platform subpath.
  if (request === "react-native-roku" || request.startsWith("react-native-roku/"))
    return {
      entry: resolveRuntime(request.slice("react-native-roku/".length)),
      supplied: false,
      fallback: false,
    };
  const own = overrides.get(request);
  const supplied = suppliesImport(plan, request, directory);
  const entry = own ?? (supplied ? plan.entries.get(request) : undefined);
  return { entry, supplied, fallback: !own && !supplied && usesAdapter(plan, request) };
}

function readTrustedLibraries(approved = []) {
  const invalid = () =>
    new RokuUserError(
      "roku.config.json trustedLibraries must list package names or package@range strings.",
    );
  if (!Array.isArray(approved)) throw invalid();
  return approved.map((item) => {
    const match = typeof item === "string" && /^((?:@[\w.-]+\/)?[\w][\w.-]*)(?:@(.+))?$/.exec(item);
    if (!match) throw invalid();
    const [, name, range] = match;
    if (
      range !== undefined &&
      (range.split("||").some((part) => !part.trim()) ||
        satisfiesRange("0.0.0", range) === undefined)
    )
      throw invalid();
    return { name, range };
  });
}

export function usesAdapter(plan, request) {
  const name = packageNameOf(request);
  return name === "react-native" || plan.legacyAdapters || plan.keep?.has(name);
}

/**
 * Reads what the app's dependencies declare. Nothing in a dependency runs: only
 * package.json files are read. Returns `modules` and `components`, each a list of
 * `{ name, file, package, version, for }` sorted by name (`for` is `{ name, version }`
 * of the library a companion serves, or undefined; a module declared absent has `absent: true`
 * and no file), the set of packages that supply their own Roku code (those that declare
 * something, and the libraries companions serve) as `packages`, and `nativeFirst`, the same
 * set without the libraries that kept the usual file order (`nativeFiles: false`).
 * `setups` lists `{ file, package, library, version }` ordered by package, then library.
 * `overlays` lists `{ libraryRoot, key, file, package, library, version }`: library files a
 * companion replaces. `wantsAppManifest` says an applied declaration has `appManifest: true`.
 * `warnings` are about companions (see above).
 * `kept` lists, as `{ library, package, version }`, each installed library that the app keeps on
 * its built-in adapter (`"keepAdapters"`) although a package supplies Roku code for it: that
 * package's declarations for the library are not applied, as if it did not serve the library.
 */
export function libraryNativeModules(root, additionalDependencies = []) {
  const keep = appKeptAdapters(root);
  const config = resolve(root, "roku.config.json");
  const { trustedLibraries: approved, nativeProviders = {} } = existsSync(config)
    ? JSON.parse(readFileSync(config, "utf8"))
    : {};
  if (
    !isObject(nativeProviders) ||
    Object.keys(nativeProviders).some(
      (key) => !Object.hasOwn(kinds, key) || !isObject(nativeProviders[key]),
    )
  )
    throw new RokuUserError(
      `${config}: nativeProviders must map nativeModules or nativeComponents names to package names.`,
    );
  const trusted = readTrustedLibraries(approved);
  const access = [];
  const kept = [];
  const found = { nativeModules: [], nativeComponents: [] };
  const packages = new Set();
  const entries = new Map();
  function registerEntry(request, file) {
    if (entries.has(request))
      throw new RokuUserError(
        "Multiple providers for Roku import " + request + ". Keep one entry per import.",
      );
    entries.set(request, file);
  }
  const manifests = new Map();
  const roots = new Map();
  // Entry points, overlays and native names must all refer to one installation.
  // A companion can target a copy with no Roku field of its own.
  function bind(name, path) {
    const real = realpathSync(path);
    const other = manifests.get(name);
    if (other && other !== real) {
      const [a, b] = [other, real].sort();
      throw new RokuUserError(
        `Multiple installed copies of ${name} supply Roku bindings: ${a} and ${b}. Deduplicate before building.`,
      );
    }
    packages.add(name);
    manifests.set(name, real);
    roots.set(dirname(path), name);
    roots.set(dirname(real), name);
  }
  const plainFiles = new Set();
  const warnings = [];
  const legacyAdapters = legacyAdaptersEnabled(root);
  if ((legacyAdapters || keep.size) && !adapterModules["expo-router"])
    throw new RokuUserError(
      "Legacy adapters were retired. Install the library’s Roku implementation or use the previous renderer release.",
    );
  const absent = new Map();
  const setups = [];
  const overlays = [];
  let wantsAppManifest = false;
  const result = () => ({
    modules: found.nativeModules.sort((a, b) => a.name.localeCompare(b.name)),
    components: found.nativeComponents.sort((a, b) => a.name.localeCompare(b.name)),
    legacyAdapters,
    keep,
    packages,
    entries,
    manifests,
    nativeFirst: Object.defineProperties(
      plainFiles.size ? new Set([...packages].filter((n) => !plainFiles.has(n))) : packages,
      { manifests: { value: manifests }, roots: { value: roots } },
    ),
    setups: setups.sort((a, b) => byText(a.package, b.package) || byText(a.library, b.library)),
    overlays: overlays.sort(
      (a, b) =>
        byText(a.package, b.package) || byText(a.library, b.library) || byText(a.key, b.key),
    ),
    wantsAppManifest,
    access: access.sort((a, b) => byText(a.provider, b.provider) || byText(a.target, b.target)),
    warnings,
    kept: kept.sort((a, b) => byText(a.library, b.library) || byText(a.package, b.package)),
  });
  const owners = { nativeModules: new Map(), nativeComponents: new Map() };
  const overlayOwners = new Map();
  for (const { name, path, manifest, direct, peer } of dependencyGraph(
    root,
    additionalDependencies,
  )) {
    // A companion's declarations count only when the library it serves is installed.
    if (peer.warning) warnings.push(peer.warning);
    const sections = readSections(path, manifest?.["react-native-roku"]);
    const label = `${name}${manifest.version ? `@${manifest.version}` : ""}`;
    const libraries = sections.filter(({ library }) => library !== undefined);
    const installedPaths = new Map(
      libraries.map(({ library }) => [
        library,
        installedManifest(dirname(realpathSync(path)), library) ?? installedManifest(root, library),
      ]),
    );
    if (libraries.length && ![...installedPaths.values()].some(Boolean)) {
      const names = libraries.map(({ library }) => library);
      warnings.push(
        names.length === 1
          ? `${name} supplies Roku support for ${names[0]}, which this app does not install, so it is not used.`
          : `${name} supplies Roku support for ${names.slice(0, -1).join(", ")} and ${names.at(-1)}, none of which this app installs, so it is not used.`,
      );
      continue;
    }
    const directory = dirname(path);
    const files = new Set();
    for (const { library, spec, at } of sections) {
      let serves;
      let libraryRoot;
      // The app keeps this library on its built-in adapter: the declaration is not applied.
      if (keep.has(library ?? name)) {
        if (library === undefined || installedPaths.get(library)) {
          kept.push({ library: library ?? name, package: name, version: manifest.version });
          if (spec.setup !== undefined && library !== undefined)
            warnings.push(
              `${library} stays on its built-in adapter (roku.config.json "keepAdapters"), so the setup that ${label} supplies for it does not run. Its other libraries that rely on that setup may not work.`,
            );
        }
        continue;
      }
      if (library !== undefined) {
        const libraryPath = installedPaths.get(library);
        if (!libraryPath) continue;
        let installed;
        try {
          installed = JSON.parse(readFileSync(libraryPath, "utf8")).version;
        } catch {}
        serves = { name: library, version: installed };
        libraryRoot = dirname(libraryPath);
        bind(library, libraryPath);
        const range = manifest.peerDependencies?.[library];
        if (
          typeof range === "string" &&
          typeof installed === "string" &&
          satisfiesRange(installed, range) === false
        )
          warnings.push(
            `${label} was tested with ${library} ${range}, and ${installed} is installed. Its Roku support may be incomplete.`,
          );
      }
      let contributes = false;
      const targetName = library ?? name;
      const replacesEntry =
        library !== undefined && (spec.entry !== undefined || spec.subpaths !== undefined);
      if (replacesEntry && ["react-native", "react-native-roku", name].includes(library))
        throw new RokuUserError(
          "A companion cannot replace " + library + ". Choose a separate library.",
        );
      if (spec.entry !== undefined) {
        registerEntry(targetName, packageFile(path, at("entry"), spec.entry, directory));
        contributes = true;
      }
      if (spec.subpaths !== undefined) {
        if (!isObject(spec.subpaths) || !Object.keys(spec.subpaths).length)
          throw new RokuUserError(`${path}: ${at("subpaths")} must map package subpaths to files.`);
        for (const [key, target] of Object.entries(spec.subpaths)) {
          if (
            !key.split("/").every((part) => /^[A-Za-z0-9_@-][A-Za-z0-9_.@-]*$/.test(part)) ||
            key === "package.json"
          )
            throw new RokuUserError(`${path}: Invalid Roku subpath ${JSON.stringify(key)}.`);
          registerEntry(
            targetName + "/" + key,
            packageFile(path, at("subpaths"), target, directory),
          );
        }
        contributes = true;
      }
      for (const { key, noun, itemName, file } of nativeDeclarations(path, { spec, at })) {
        if (file === null) {
          if (!absent.has(itemName))
            absent.set(itemName, {
              name: itemName,
              absent: true,
              package: name,
              version: manifest.version,
              for: serves,
            });
          continue;
        }
        const claims = owners[key].get(itemName) ?? {};
        const rank = serves ? "companion" : "library";
        const other = claims[rank]?.package;
        if (other)
          throw new RokuUserError(
            `The ${noun} ${JSON.stringify(itemName)} is declared ${other === name ? `twice by ${name}` : `by both ${other} and ${name}`}. Only one installed library can supply a ${noun} of one name.`,
          );
        claims[rank] = {
          name: itemName,
          file,
          package: name,
          version: manifest.version,
          for: serves,
        };
        owners[key].set(itemName, claims);
        contributes = true;
      }
      if (spec.setup !== undefined) {
        const file = packageFile(path, at("setup"), spec.setup, directory);
        contributes = true;
        setups.push({ file, package: name, library: library ?? "", version: manifest.version });
      }
      if (spec.appManifest !== undefined) {
        if (spec.appManifest !== true)
          throw new RokuUserError(
            `${path}: ${at("appManifest")} must be true or left out; got ${JSON.stringify(spec.appManifest)}. It says the package's Roku code reads the app's config through platform.appManifest.`,
          );
        wantsAppManifest = true;
      }
      if (spec.nativeFiles !== undefined) {
        if (spec.nativeFiles !== false)
          throw new RokuUserError(
            `${path}: ${at("nativeFiles")} must be false or left out; got ${JSON.stringify(spec.nativeFiles)}. A library that is supplied uses its .native files unless this is false.`,
          );
        plainFiles.add(library ?? name);
      }
      if (spec.files !== undefined) {
        libraryRoot ??= directory;
        if (!isObject(spec.files))
          throw new RokuUserError(
            `${path}: ${at("files")} must map paths inside ${targetName} to files in the package, for example {"build/NativeLinearGradient": "./roku/NativeLinearGradient.ts"}.`,
          );
        for (const [key, target] of Object.entries(spec.files)) {
          const itemLabel = `"${at("files").slice(1, -1)}.${key}"`;
          if (
            !key ||
            /^\.{0,2}\/|\\|(?:^|\/)\.\.(?:\/|$)/.test(key) ||
            platformFileSuffixes.some((suffix) => key.endsWith(suffix))
          )
            throw new RokuUserError(
              `${path}: ${itemLabel} must be a path inside ${targetName}, relative to its folder, without a platform suffix or extension, for example "build/NativeLinearGradient".`,
            );
          const file = packageFile(path, itemLabel, target, directory);
          if (!libraryHasFile(libraryRoot, key))
            throw new RokuUserError(
              `${path}: ${itemLabel} names no file of ${targetName}@${(serves ?? manifest).version ?? "(unknown version)"}, so ${label} cannot replace it. The key is a path inside the library without a platform suffix or extension, for example "build/NativeLinearGradient". The installed version may have moved or renamed the file.`,
            );
          const id = `${libraryRoot}\0${key}`;
          const other = overlayOwners.get(id);
          if (other)
            throw new RokuUserError(
              `The file ${JSON.stringify(key)} of ${targetName} is replaced ${other === name ? `twice by ${name}` : `by both ${other} and ${name}`}. Only one companion can supply a file.`,
            );
          overlayOwners.set(id, name);
          contributes = true;
          overlays.push({
            libraryRoot,
            key,
            file,
            package: name,
            library: targetName,
            version: manifest.version,
          });
        }
      }
      const crossPackage =
        library !== undefined &&
        name !== library &&
        (replacesEntry || spec.files !== undefined || spec.nativeFiles === false);
      if (
        spec.setup !== undefined ||
        spec.appManifest ||
        spec.files !== undefined ||
        crossPackage
      ) {
        const record = {
          provider: label,
          target: library ?? name,
          targetVersion: (serves ?? manifest).version ?? null,
          ...(replacesEntry
            ? {
                entry: spec.entry ?? null,
                subpaths: Object.entries(spec.subpaths ?? {}).sort(([a], [b]) => byText(a, b)),
              }
            : {}),
          setup: spec.setup ?? null,
          appManifest: spec.appManifest === true,
          nativeFiles: spec.nativeFiles !== false,
          files: Object.entries(spec.files ?? {}).sort(([a], [b]) => byText(a, b)),
        };
        const restricted =
          !direct && (spec.setup !== undefined || spec.appManifest || crossPackage);
        if (
          restricted &&
          !trusted.some(
            (rule) =>
              rule.name === name &&
              (rule.range === undefined || satisfiesRange(manifest.version, rule.range) === true),
          )
        ) {
          throw new RokuUserError(
            "Unapproved Roku library access " +
              JSON.stringify(record) +
              ". Review the installed code and list the package name or package@range in roku.config.json trustedLibraries.",
          );
        }
        access.push(record);
      }
      if (contributes) {
        bind(name, path);
        for (const item of [
          spec.entry,
          spec.setup,
          ...Object.values(spec.subpaths ?? {}),
          ...Object.values(spec.files ?? {}),
          ...Object.values(spec.nativeModules ?? {}),
          ...Object.values(spec.nativeComponents ?? {}),
        ]) {
          if (item) files.add(resolve(directory, item));
        }
      }
    }
    if (files.size)
      warnings.push(
        ...bindingImportWarnings(
          directory,
          label,
          files,
          plainFiles.has(name) ? undefined : packages,
        ),
      );
  }
  for (const [key, names] of Object.entries(owners)) {
    const choices = new Map(Object.entries(nativeProviders[key] ?? {}));
    for (const [name, provider] of choices) {
      const claims = names.get(name);
      if (
        typeof provider !== "string" ||
        !claims ||
        !Object.values(claims).some((item) => item.package === provider)
      )
        throw new RokuUserError(
          `${config}: nativeProviders.${key}.${name} selects ${JSON.stringify(provider)}, which does not supply this name.`,
        );
    }
    for (const [name, { library, companion }] of names) {
      const winner =
        choices.has(name) && choices.get(name) === companion?.package
          ? companion
          : (library ?? companion);
      found[key].push(winner);
      if (library && companion)
        warnings.push(
          `Selected ${winner.package} for ${kinds[key].noun} ${name} (${choices.has(name) ? "roku.config.json" : "library declaration"}) over ${winner === library ? companion.package : library.package}.`,
        );
    }
  }
  const real = new Set(owners.nativeModules.keys());
  const keptLibraries = new Set(kept.map(({ library }) => library));
  for (const library of [...keep].sort())
    if (!keptLibraries.has(library))
      warnings.push(
        `roku.config.json keeps ${library} on its built-in adapter ("keepAdapters"), but no installed package declares Roku code for it. The legacy adapter will handle its imports.`,
      );
  // A real declaration of a name, in a library or companion, wins over "absent".
  for (const [name, entry] of absent) if (!real.has(name)) found.nativeModules.push(entry);
  return result();
}

/**
 * The lines of the generated application entry that register the modules, or
 * an empty list when no installed library declares any. Each file loads when its
 * name is first looked up, not before. A module declared absent (no file) is stated
 * with `declareNativeModuleAbsent`.
 */
export function nativeModuleRegistrations(modules) {
  if (!modules.length) return [];
  const present = modules.filter(({ absent }) => !absent);
  const missing = modules.filter(({ absent }) => absent);
  const imports = [
    ...(missing.length ? ["declareNativeModuleAbsent"] : []),
    ...(present.length ? ["registerNativeModule"] : []),
  ];
  return [
    `import { ${imports.join(", ")} } from "react-native-roku/native";`,
    ...present.map(
      ({ name, file }) =>
        `registerNativeModule(${JSON.stringify(name)}, (platform) => require(${JSON.stringify(file)}).default(platform));`,
    ),
    ...missing.map(({ name }) => `declareNativeModuleAbsent(${JSON.stringify(name)});`),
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
 * The lines of the generated application entry that run the libraries' setup files, after the
 * registrations and before the app's entry loads, or an empty list when there are none.
 * `appManifest` is the app's evaluated config when a declaration asked for it (null when the
 * app has no config, undefined when nothing asked): it is parsed on first read. A setup that throws is reported and the app starts anyway.
 */
export function nativeSetupRegistrations(setups, appManifest) {
  const provides = appManifest !== undefined;
  if (!setups.length && !provides) return [];
  return [
    `import { ${[...(provides ? ["provideAppManifest"] : []), ...(setups.length ? ["runNativeSetup"] : [])].join(", ")} } from "react-native-roku/native";`,
    ...(provides
      ? [
          appManifest === null
            ? "provideAppManifest(() => null);"
            : `provideAppManifest(() => JSON.parse(${JSON.stringify(JSON.stringify(appManifest))}));`,
        ]
      : []),
    ...setups.map(
      ({ file, package: owner, library }) =>
        `runNativeSetup(${JSON.stringify(library ? `${owner} for ${library}` : owner)}, () => require(${JSON.stringify(file)}).default);`,
    ),
  ];
}

/**
 * The build message that says which libraries supplied which native modules and
 * views, or undefined. Views are marked "(view)", and a module declared absent "(absent)".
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
  for (const item of modules) add(item, item.absent ? `${item.name} (absent)` : item.name);
  for (const item of components) add(item, `${item.name} (view)`);
  const what = !components.length ? "modules" : !modules.length ? "views" : "modules and views";
  return `Native ${what} from installed libraries: ${[...byPackage]
    .map(([library, names]) => `${names.join(", ")} (${library})`)
    .join("; ")}.`;
}

/**
 * The build message that names the libraries kept on their built-in adapter although a package
 * supplies Roku code for them, or undefined.
 */
export function keptAdaptersMessage(kept) {
  if (!kept.length) return;
  return `Built-in adapters kept by roku.config.json "keepAdapters": ${kept
    .map(
      ({ library, package: owner, version }) =>
        `${library} (not ${owner}${version ? `@${version}` : ""})`,
    )
    .join(", ")}.`;
}

/**
 * The build messages that count, for each library, the files a companion supplies in place of
 * the library's own. Each is library code that does not run.
 */
export function libraryFilesMessages(overlays) {
  const counts = new Map();
  for (const { package: owner, version, library } of overlays) {
    const key = `${library} come from ${owner}${version ? `@${version}` : ""}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([text, count]) =>
    count === 1
      ? `1 file of ${text.replace(" come from ", " comes from ")}.`
      : `${count} files of ${text}.`,
  );
}
