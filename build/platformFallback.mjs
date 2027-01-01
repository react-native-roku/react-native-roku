import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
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

const require = createRequire(import.meta.url);
const platformFile = /\.(?:roku|tv|native|web|android|ios)\.[cm]?[jt]sx?$/;

/** Some dependency leaves use an explicit React Native Web API in their plain file. */
export function resolveBrowserApiSibling(file, platforms, order) {
  if (order?.dependencies || !file.split(sep).includes("node_modules") || platformFile.test(file))
    return null;
  if (!/\.[cm]?[jt]sx?$/.test(file)) return null;
  const sibling = resolveFallbackSource(file, platforms, { native: true });
  if (!sibling) return null;
  const source = readFileSync(file, "utf8");
  if (!source.includes("unstable_createElement") && !source.includes("react-native-web/"))
    return null;

  const ts = require("@typescript/typescript6");
  const parsed = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TSX,
  );
  return parsed.statements.some((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      return false;
    const specifier = statement.moduleSpecifier.text;
    const { isTypeOnly, namedBindings } = statement.importClause ?? {};
    // A runtime import of a web renderer subpath needs a browser. Type
    // imports disappear and must not change the selected implementation.
    if (specifier.startsWith("react-native-web/")) {
      return (
        !isTypeOnly &&
        (!namedBindings ||
          statement.importClause.name ||
          ts.isNamespaceImport(namedBindings) ||
          namedBindings.elements.some((element) => !element.isTypeOnly))
      );
    }
    if (!["react-native", "react-native-web"].includes(specifier)) return false;
    return (
      !isTypeOnly &&
      namedBindings &&
      ts.isNamedImports(namedBindings) &&
      namedBindings.elements.some(
        (element) =>
          !element.isTypeOnly &&
          (element.propertyName ?? element.name).text === "unstable_createElement",
      )
    );
  })
    ? sibling
    : null;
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
    report(file, specifier, importer, browserApi = false) {
      const { directory, name } = owningPackage(file, root);
      if (reported.has(directory)) return undefined;
      reported.add(directory);
      const shown = (path) => relative(root, path).split(sep).join("/") || path;
      const reason = browserApi
        ? "uses a browser-only React Native API in its plain file"
        : "has no Roku, native or plain file";
      return (
        `${name ?? shown(directory)}: "${specifier}" ${reason}, so Roku uses ${shown(file)} ` +
        `(imported from ${importer ? shown(importer) : "the entry"}). Roku treats Android as the fallback platform. ` +
        `To choose the file yourself, add a .roku file next to it, map the import in roku.config.json "modules", ` +
        `or set "platformFallback" to false (or to ["ios"]) in roku.config.json. Further fallbacks in this package are not repeated.`
      );
    },
  };
}
