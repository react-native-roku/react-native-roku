import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { RokuUserError } from "./errors.mjs";
import { resolveSourceVariants } from "./resolution.mjs";

/**
 * Roku is an Android-flavoured TV. When a module has no `.roku`, `.native` or
 * plain file, the build uses its `.android` file, then its `.ios` file, with one
 * warning per package. A file the app or package does provide always wins, so
 * this never changes how an app that already has Roku or native files resolves.
 * `roku.config.json` `"platformFallback"` chooses the order or turns it off.
 */
export const defaultFallbackPlatforms = Object.freeze(["android", "ios"]);

/** Validates `platformFallback`: false, or a list drawn from "android" and "ios". */
export function readPlatformFallback(value, path = "roku.config.json") {
  if (value === undefined) return [...defaultFallbackPlatforms];
  if (value === false) return [];
  if (
    !Array.isArray(value) ||
    new Set(value).size !== value.length ||
    !value.every((entry) => defaultFallbackPlatforms.includes(entry))
  )
    throw new RokuUserError(
      `${path}: "platformFallback" must be false, or a list drawn from "android" and "ios" in the order to try, for example ["ios", "android"]; got ${JSON.stringify(value)}.`,
    );
  return [...value];
}

/** The app's fallback order, read tolerantly (readRokuConfig reports an invalid file). */
export function appFallbackPlatforms(root) {
  const path = resolve(root, "roku.config.json");
  if (!existsSync(path)) return [...defaultFallbackPlatforms];
  try {
    return readPlatformFallback(JSON.parse(readFileSync(path, "utf8")).platformFallback, path);
  } catch {
    return [...defaultFallbackPlatforms];
  }
}

/**
 * The file a failed import falls back to, or null. `.native` is tried first
 * because it is a real native-flavoured variant the esbuild path does not look
 * for on its own; it is not a platform fallback and is not reported.
 */
export function resolveFallbackSource(base, platforms, { native = false } = {}) {
  const file = resolveSourceVariants(base, [
    ...(native ? [".native"] : []),
    ...platforms.map((platform) => "." + platform),
  ]);
  return file;
}

/** Where a bare import (`pkg` or `pkg/sub`) points on disk, before an extension is chosen. */
export function bareImportBases(specifier, fromDirectory) {
  const parts = specifier.split("/"),
    name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0],
    subpath = parts.slice(name.split("/").length).join("/");
  for (let directory = fromDirectory; ; directory = dirname(directory)) {
    const packageDirectory = join(directory, "node_modules", name);
    if (existsSync(join(packageDirectory, "package.json"))) {
      if (subpath) return [join(packageDirectory, subpath)];
      let manifest = {};
      try {
        manifest = JSON.parse(readFileSync(join(packageDirectory, "package.json"), "utf8"));
      } catch {
        // An unreadable manifest has no entry fields; index is the last resort.
      }
      const fields = ["react-native", "module", "main"]
        .map((field) => manifest[field])
        .filter((value) => typeof value === "string" && value);
      return [...fields, "index"].map((field) => resolve(packageDirectory, field));
    }
    if (dirname(directory) === directory) return [];
  }
}

/** The nearest package.json at or above a file, as { directory, name }. */
function owningPackage(file, root) {
  for (let directory = dirname(file); ; directory = dirname(directory)) {
    const manifest = join(directory, "package.json");
    if (existsSync(manifest)) {
      try {
        const name = JSON.parse(readFileSync(manifest, "utf8")).name;
        return { directory, name: typeof name === "string" && name ? name : undefined };
      } catch {
        return { directory, name: undefined };
      }
    }
    if (dirname(directory) === directory) return { directory: root, name: undefined };
  }
}

/**
 * Reports each package's first fallback once. `report` returns the warning
 * text the first time a package falls back and undefined afterwards; `reset`
 * starts a new build.
 */
export function createFallbackReporter(root) {
  const reported = new Set();
  return {
    reset: () => reported.clear(),
    report(file, specifier, importer) {
      const { directory, name } = owningPackage(file, root);
      if (reported.has(directory)) return undefined;
      reported.add(directory);
      const shown = (path) => relative(root, path).split(sep).join("/") || path;
      return (
        `${name ?? shown(directory)}: "${specifier}" has no Roku, native or plain file, so Roku uses ${shown(file)} ` +
        `(imported from ${importer ? shown(importer) : "the entry"}). Roku treats Android as the fallback platform. ` +
        `To choose the file yourself, add a .roku file next to it, map the import in roku.config.json "modules", ` +
        `or set "platformFallback" to false (or to ["ios"]) in roku.config.json. Further fallbacks in this package are not repeated.`
      );
    },
  };
}
