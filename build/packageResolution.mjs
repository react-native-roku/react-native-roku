import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

/**
 * How a Roku build chooses a package's entry file. It follows React Native and
 * Metro: the `react-native` entry first, then `browser`, then the ordinary ones.
 * A browser build can assume a DOM, so a package that ships a React Native
 * entry must never lose to its browser one, whichever comes first in the file.
 *
 * - Fields (`main` style entries): `react-native`, `browser`, `module`, `main`.
 * - `exports`: conditions `roku`, `react-native`, `browser`, then
 *   `import` or `require`, `module` and `default`. Conditions match in the
 *   order a package lists them, so when a package lists both `react-native`
 *   and `browser`, `entryByPreference` tries each tier on its own: the
 *   `react-native` entry wins if the package has one for this import, then the
 *   `browser` entry, then the rest.
 *
 * esbuild and Metro share this module so both builds take the same entry.
 */
export const rokuMainFields = Object.freeze(["react-native", "browser", "module", "main"]);
/** Conditions both bundlers are given (esbuild adds `import` or `require` by how a file is imported); see `entryByPreference` for the order between tiers. */
export const rokuConditions = Object.freeze(["roku", "react-native", "browser", "default"]);
export const preferredConditions = Object.freeze(["react-native", "browser"]);

const subpathPatterns = (map) =>
  Object.keys(map)
    .filter((key) => key.includes("*"))
    .sort((a, b) => b.indexOf("*") - a.indexOf("*") || b.length - a.length);

/** The target a conditions object, array or string gives, noting the conditions it matched. */
function targetOf(value, conditions, used) {
  if (typeof value === "string") return value;
  if (value === null) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = targetOf(item, conditions, used);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      if (key !== "default" && !conditions.has(key)) continue;
      const trail = new Set();
      const found = targetOf(entry, conditions, trail);
      if (found === undefined) continue;
      used.add(key);
      for (const name of trail) used.add(name);
      return found;
    }
  }
  return undefined;
}

/**
 * Node's package `exports` lookup for `subpath` ("." or "./x") with a set of
 * conditions. Returns `{ target, used }`, where `used` holds the condition names
 * that matched on the way to the target, or undefined when nothing matches.
 */
export function resolveExports(exports, subpath, conditions) {
  if (exports === undefined || exports === null) return undefined;
  const keys = typeof exports === "object" && !Array.isArray(exports) ? Object.keys(exports) : [];
  const isMap = keys.length > 0 && keys.every((key) => key.startsWith("."));
  const map = isMap ? exports : { ".": exports };
  const used = new Set();
  const finish = (value, match) => {
    const target = targetOf(value, conditions, used);
    if (typeof target !== "string") return undefined;
    return { target: match === undefined ? target : target.split("*").join(match), used };
  };
  if (Object.hasOwn(map, subpath) && !subpath.includes("*")) return finish(map[subpath]);
  for (const key of subpathPatterns(map)) {
    const star = key.indexOf("*");
    const head = key.slice(0, star),
      tail = key.slice(star + 1);
    if (
      subpath.startsWith(head) &&
      subpath.length >= key.length &&
      (tail === "" || subpath.endsWith(tail))
    )
      return finish(map[key], subpath.slice(head.length, subpath.length - tail.length));
  }
  return undefined;
}

/**
 * The `exports` target to use for `subpath`, or undefined. `kind` is "import" or
 * "require". Each preferred condition gets its own pass, so `react-native` beats
 * `browser` even when a package lists `browser` first, and `browser` beats
 * `default`. A pass only counts when that condition is what matched.
 */
export function entryByPreference(exports, subpath, kind = "import") {
  const base = ["roku", kind, "module", "default"];
  for (const preferred of preferredConditions) {
    const found = resolveExports(exports, subpath, new Set([preferred, ...base]));
    if (found?.used.has(preferred)) return found.target;
  }
  return resolveExports(exports, subpath, new Set(base))?.target;
}

/** True when `exports` names both preferred conditions anywhere, so key order could pick the wrong one. */
export function exportsNeedPreference(exports) {
  const text = JSON.stringify(exports ?? null);
  return preferredConditions.every((name) => text.includes(`"${name}"`));
}

/** `{ name, subpath }` for a bare specifier: `@a/b/c` is `{ name: "@a/b", subpath: "./c" }`. */
export function splitSpecifier(specifier) {
  const parts = specifier.split("/");
  const count = specifier.startsWith("@") ? 2 : 1;
  const name = parts.slice(0, count).join("/");
  return { name, subpath: parts.length > count ? "./" + parts.slice(count).join("/") : "." };
}

const manifestCache = new Map();
/** The nearest `node_modules/<name>` above `directory` that has a package.json, or undefined. */
export function findPackage(name, directory) {
  for (let current = resolve(directory); ; current = dirname(current)) {
    const manifestPath = join(current, "node_modules", name, "package.json");
    if (existsSync(manifestPath)) {
      let manifest = manifestCache.get(manifestPath);
      if (!manifest) {
        try {
          manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
        } catch {
          manifest = {};
        }
        manifestCache.set(manifestPath, manifest);
      }
      return { directory: join(current, "node_modules", name), manifest };
    }
    if (dirname(current) === current) return undefined;
  }
}

/** A workspace may have separate copies of TanStack Query for each React peer,
 * although Roku uses the same React renderer throughout a bundle. Its hooks
 * and provider must use the same copy of a given Query version. */
export function queryContextFromApp(specifier, directory, root) {
  if (specifier !== "@tanstack/react-query" || !directory) return false;
  const app = findPackage(specifier, root);
  const dependency = findPackage(specifier, directory);
  if (!app || !dependency || dependency.directory === app.directory) return false;
  const sameQuery = app.manifest.version && dependency.manifest.version === app.manifest.version;
  return (
    sameQuery && Object.keys(app.manifest.peerDependencies ?? {}).every((peer) => peer === "react")
  );
}

// The app's Metro resolver can explicitly make a context package resolve from
// the app root. Recognize that delegation without replacing esbuild's resolver.
export function metroQueryContextChoice(root, require) {
  let resolver;
  return (specifier, importer) => {
    try {
      if (resolver === undefined) {
        resolver = null;
        const file = ["metro.config.js", "metro.config.cjs", "metro.config.mjs"]
          .map((name) => resolve(root, name))
          .find(existsSync);
        if (file) {
          const config = require(file);
          resolver = (config.default ?? config).resolver ?? null;
        }
      }
      const delegated = {};
      const context = {
        originModulePath: importer,
        resolveRequest(next, name) {
          if (
            name === specifier &&
            realpathSync(dirname(next.originModulePath)) === realpathSync(root)
          )
            return delegated;
        },
      };
      if (resolver?.resolveRequest?.(context, specifier, "roku") !== delegated) return undefined;
      const conditions = resolver.unstable_conditionNames ?? ["require"];
      return conditions.includes("import") ? "import-statement" : "require-call";
    } catch {
      // A Metro resolver that requires Metro-specific context stays on Metro.
      return undefined;
    }
  };
}

const versionManifests = new Set([
  "expo/package.json",
  "expo-router/package.json",
  "@shopify/react-native-skia/package.json",
]);

/** These published manifests expose installed versions without loading mobile code. */
export function installedVersionManifest(specifier, fromDirectory) {
  if (!versionManifests.has(specifier)) return;
  try {
    const file = createRequire(resolve(fromDirectory, "package.json")).resolve(specifier);
    if (basename(file) === "package.json") return file;
  } catch {}
}

/**
 * The file a bare import takes when its package lists both `react-native` and
 * `browser` in `exports`, or undefined when the bundler's own lookup is right
 * (no such package, no matching entry, or no file at the target).
 */
export function preferredEntryFile(specifier, fromDirectory, kind = "import") {
  const { name, subpath } = splitSpecifier(specifier);
  const found = findPackage(name, fromDirectory);
  if (!found || !exportsNeedPreference(found.manifest.exports)) return undefined;
  const target = entryByPreference(found.manifest.exports, subpath, kind);
  if (typeof target !== "string" || !target.startsWith("./")) return undefined;
  const file = resolve(found.directory, target);
  try {
    return statSync(file).isFile() ? file : undefined;
  } catch {
    return undefined;
  }
}

const ownerCache = new Map();
/** The package.json nearest above `directory`: `{ directory, manifest }`, or undefined. */
export function owningPackage(directory) {
  const start = resolve(directory);
  if (ownerCache.has(start)) return ownerCache.get(start);
  let found;
  for (let current = start; ; current = dirname(current)) {
    const manifestPath = join(current, "package.json");
    if (existsSync(manifestPath)) {
      try {
        found = { directory: current, manifest: JSON.parse(readFileSync(manifestPath, "utf8")) };
      } catch {
        found = { directory: current, manifest: {} };
      }
      break;
    }
    if (dirname(current) === current) break;
  }
  ownerCache.set(start, found);
  return found;
}

const sourceSuffixes = ["", ".js", ".mjs", ".cjs", ".json", ".ts", ".tsx", ".jsx"];
/** Whether a map key (an absolute path, perhaps without its extension) names the imported file. */
const sameFile = (key, wanted) =>
  sourceSuffixes.some(
    (suffix) =>
      key === wanted + suffix ||
      key === wanted + "/index" + suffix ||
      key + suffix === wanted ||
      key + "/index" + suffix === wanted,
  );

/**
 * A package's own path map for an import made by one of its files: its object-form
 * `react-native` or `browser` field (the first that is an object, as Metro reads them).
 * Returns `{ path }` for a redirect (an absolute file, or a bare specifier for another
 * package), `{ disabled: true }` for `false` (an empty module), or undefined. esbuild applies
 * `browser` maps only to its browser platform, and Roku builds use the neutral one, so the
 * plugin does it here for every package, the way Metro does.
 */
export function browserRemap(specifier, importerDirectory) {
  const owner = owningPackage(importerDirectory);
  if (!owner) return undefined;
  const map = [owner.manifest["react-native"], owner.manifest.browser].find(
    (field) => field && typeof field === "object" && !Array.isArray(field),
  );
  if (!map) return undefined;
  const relative = specifier.startsWith(".");
  const wanted = relative ? resolve(importerDirectory, specifier) : specifier;
  for (const [key, value] of Object.entries(map)) {
    const keyIsFile = key.startsWith(".");
    if (relative !== keyIsFile) continue;
    const hit = relative ? sameFile(resolve(owner.directory, key), wanted) : key === wanted;
    if (!hit) continue;
    if (value === false) return { disabled: true };
    if (typeof value !== "string") return undefined;
    return { path: value.startsWith(".") ? resolve(owner.directory, value) : value };
  }
  return undefined;
}

/** An installed Roku v6 video package opts an app into the same component for both import names. */
export function installedVideoEntry(root) {
  const name = "react-native-video-roku";
  const found = findPackage(name, root);
  if (found?.manifest.name !== name) return undefined;
  // A parent installation can be either a workspace hoist or an unrelated checkout.
  // A project must name the fork to opt into replacing its canonical video import.
  if (found.directory !== resolve(root, "node_modules", name)) {
    const manifestPath = resolve(root, "package.json");
    if (!existsSync(manifestPath)) return undefined;
    const project = JSON.parse(readFileSync(manifestPath, "utf8"));
    const sections = [
      "dependencies",
      "optionalDependencies",
      "peerDependencies",
      "devDependencies",
    ];
    if (!sections.some((section) => Object.hasOwn(project[section] ?? {}, name))) return undefined;
  }
  const entry = found.manifest.roku;
  if (typeof entry !== "string" || !entry || isAbsolute(entry)) return undefined;
  const path = resolve(found.directory, entry);
  const inside = relative(found.directory, path);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) return undefined;
  try {
    return statSync(path).isFile() ? path : undefined;
  } catch {
    return undefined;
  }
}
