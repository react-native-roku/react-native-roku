import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { RokuUserError } from "./errors.mjs";

/** Packages an app cannot replace: the platform itself. */
const reserved =
  /^(react|react-dom|react-native|react-native-roku|scheduler|@roku-sdk\/[^/]+)(\/|$)/;

/**
 * Validates `roku.config.json`'s `modules`: package import paths mapped to the
 * app's own Roku implementation of them, for a library with Android or iOS code
 * and no adapter in this package. Returns the map of import path to file.
 */
export function readAppModules(root, modules, path = resolve(root, "roku.config.json")) {
  const mapped = new Map();
  if (modules === undefined) return mapped;
  if (!modules || typeof modules !== "object" || Array.isArray(modules))
    throw new RokuUserError(
      `${path}: "modules" must map package import paths to files in the app, for example {"react-native-haptic-feedback": "./src/roku/haptics.ts"}.`,
    );
  for (const [specifier, target] of Object.entries(modules)) {
    if (!specifier || specifier.startsWith(".") || isAbsolute(specifier))
      throw new RokuUserError(
        `${path}: "modules" keys are package import paths such as "some-package" or "@scope/package/sub"; got ${JSON.stringify(specifier)}.`,
      );
    if (reserved.test(specifier))
      throw new RokuUserError(
        `${path}: "modules" cannot replace ${JSON.stringify(specifier)}, which is part of the platform.`,
      );
    if (typeof target !== "string" || !target.startsWith("./"))
      throw new RokuUserError(
        `${path}: "modules.${specifier}" must be a path in the app starting with "./"; got ${JSON.stringify(target)}.`,
      );
    const file = resolve(root, target);
    const inside = relative(root, file);
    if (
      inside.startsWith("..") ||
      isAbsolute(inside) ||
      !existsSync(file) ||
      !statSync(file).isFile()
    )
      throw new RokuUserError(
        `${path}: "modules.${specifier}" points to ${target}, which is not a file inside the app.`,
      );
    mapped.set(specifier, file);
  }
  return mapped;
}

/** The app's module map, or an empty one when the app has no `roku.config.json`. */
export function appModules(root) {
  const path = resolve(root, "roku.config.json");
  if (!existsSync(path)) return new Map();
  let value;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    // readRokuConfig reports an invalid file.
    return new Map();
  }
  return readAppModules(root, value?.modules, path);
}
