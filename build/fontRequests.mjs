import { readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";

/**
 * The font names an app's source asks expo-font for in literal `useFonts({...})`
 * and `loadAsync(...)` calls, with the file each names when it is a literal
 * `require("…")`. Spread entries and computed names are skipped.
 */
export function requestedFonts(source) {
  if (!/from\s+["']expo-font["']|require\(\s*["']expo-font["']\s*\)/.test(source)) return [];
  const requests = new Map();
  const add = (name, file) => {
    if (name && !requests.has(name)) requests.set(name, file);
  };
  for (const [, argument] of source.matchAll(
    /\b(?:useFonts|loadAsync)\s*\(\s*(\{[^{}]*\}|"[^"]+"|'[^']+')/g,
  )) {
    if (!argument.startsWith("{")) {
      add(argument.slice(1, -1));
      continue;
    }
    for (const entry of argument.slice(1, -1).split(",")) {
      const text = entry.trim();
      if (!text || text.startsWith("...")) continue;
      const colon = text.indexOf(":");
      const key = (colon < 0 ? text : text.slice(0, colon)).trim();
      const name = /^["'](.+)["']$/.exec(key)?.[1] ?? (/^[A-Za-z_$][\w$]*$/.test(key) ? key : "");
      const file =
        colon < 0
          ? undefined
          : /^require\(\s*["']([^"']+\.(?:ttf|otf))["']\s*\)$/i.exec(
              text.slice(colon + 1).trim(),
            )?.[1];
      add(name, file);
    }
  }
  return [...requests].map(([name, file]) => ({ name, file }));
}

/**
 * Build warnings for fonts the app's own files ask expo-font for that
 * `roku.config.json` does not package: on the device those calls fail.
 */
export function fontRequestWarnings(metafile, root, fonts) {
  if (!metafile?.inputs) return [];
  const packaged = new Set([
    ...Object.keys(fonts?.assets ?? {}),
    ...Object.keys(fonts?.families ?? {}),
  ]);
  const warnings = [];
  for (const path of Object.keys(metafile.inputs)) {
    const file = resolve(root, path);
    if (file.split(/[\\/]/).includes("node_modules") || !/\.[cm]?[jt]sx?$/.test(file)) continue;
    let source;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const where = relative(root, file).split(sep).join("/");
    for (const { name, file: font } of requestedFonts(source)) {
      if (packaged.has(name)) continue;
      const asset = font
        ? "./" +
          relative(root, resolve(dirname(file), font))
            .split(sep)
            .join("/")
        : `./assets/fonts/${name}.ttf`;
      warnings.push(
        `${where} asks expo-font for "${name}", which roku.config.json "fonts" does not package, so it fails on the device. ` +
          `Add it: {"fonts": {"assets": {${JSON.stringify(name)}: ${JSON.stringify(asset)}}}}.`,
      );
    }
  }
  return warnings;
}
