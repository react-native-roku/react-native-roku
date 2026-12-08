import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";

/**
 * Icon fonts. A library such as @expo/vector-icons or react-native-vector-icons draws
 * each glyph with `<Text style={{ fontFamily }}>` over a font file, and a Roku channel
 * packages its fonts when it is built (docs/compatibility.md, "Fonts through expo-font").
 * An app would otherwise have to list every icon font by hand under roku.config.json
 * "fonts". Instead the build reads the icon-set modules that reached the bundle, pairs the
 * family each one names with its font file, and packages those fonts, so the glyphs draw.
 * Only the sets the bundle uses are packaged (a Roku channel is limited to 4 MB, and the
 * 20 sets of @expo/vector-icons are 3.9 MB of fonts). A font roku.config.json already
 * names wins.
 *
 * Pairs come from `createIconSet(glyphMap, "family", font)`, where `font` is an imported
 * `.ttf` (@expo/vector-icons) or a file name inside the package's `Fonts` folder
 * (react-native-vector-icons). FontAwesome 5 and 6 compute their family names.
 * The available styles of those sets are paired from their package filenames.
 */
export const iconFontPackages = Object.freeze(["@expo/vector-icons", "react-native-vector-icons"]);

const create =
  /createIconSet[\w$.]*\)?\s*\(\s*[\w$.]+\s*,\s*(["'])([^"']+)\1\s*,\s*(?:(["'])([^"']+\.(?:ttf|otf))\3|([\w$]+))/g;
const importOf =
  /(?:import\s+([\w$]+)\s+from|(?:const|var|let)\s+([\w$]+)\s*=\s*require\()\s*(["'])([^"']+\.(?:ttf|otf))\3/g;
const materialSymbolFace =
  /[/\\]node_modules[/\\]@expo-google-fonts[/\\]material-symbols[/\\][^/\\]+[/\\](MaterialSymbols_\w+)\.ttf$/;

function fontAwesomeFaces(source, file, packageDirectory) {
  const set = /^FontAwesome([56])(Pro)?$/.exec(basename(file, extname(file)));
  if (!set || basename(packageDirectory) !== "react-native-vector-icons") return [];
  const [, release, pro] = set;
  if (!new RegExp(`\\bcreateFA${release}iconSet\\s*\\(`).test(source)) return [];
  const name = `FontAwesome${release}`;
  const family = name + (pro ? "Pro" : "Free");
  const styles = {
    [`${name}Brands-Regular`]: release === "6" && pro ? "Pro_Brands" : "Brands",
  };
  for (const style of ["Regular", "Solid", "Light", ...(release === "6" ? ["Thin"] : [])]) {
    styles[`${family}-${style}`] = pro ? `Pro_${style}` : style;
  }
  if (release === "6" && pro) {
    for (const style of ["Regular", "Solid", "Light"])
      styles[`${name}Sharp-${style}`] = `Pro_Sharp_${style}`;
    styles[`${name}Duotone-Solid`] = "Pro_Duotone";
  }
  return Object.entries(styles)
    .map(([family, style]) => ({
      family,
      file: join(packageDirectory, "Fonts", `${name}_${style}.ttf`),
    }))
    .filter(({ file }) => existsSync(file));
}

/** The package directory a file sits in, if it is one of the icon packages. */
export function iconPackageOf(file) {
  const parts = file.split(/[\\/]/);
  const index = parts.lastIndexOf("node_modules");
  if (index < 0) return undefined;
  for (const name of iconFontPackages) {
    const segments = name.split("/");
    if (segments.every((segment, i) => parts[index + 1 + i] === segment))
      return parts.slice(0, index + 1 + segments.length).join(sep);
  }
  return undefined;
}

/** `[{ family, file }]` for the icon sets one module defines. `file` is absolute and exists. */
export function iconFontsIn(source, file, packageDirectory) {
  const found = fontAwesomeFaces(source, file, packageDirectory);
  if (!source.includes("createIconSet")) return found;
  const imports = new Map();
  for (const [, first, second, , path] of source.matchAll(importOf))
    imports.set(first ?? second, resolve(dirname(file), path));
  for (const [, , family, , literal, identifier] of source.matchAll(create)) {
    const candidates = literal
      ? ["Fonts", "fonts", "."].map((directory) => join(packageDirectory, directory, literal))
      : [imports.get(identifier)];
    const path = candidates.find((candidate) => candidate && existsSync(candidate));
    if (path) found.push({ family, file: path });
  }
  return found;
}

/**
 * The names an app's own source imports from the icon packages: `Ionicons` for
 * `import { Ionicons } from "@expo/vector-icons"` and for `"@expo/vector-icons/Ionicons"`.
 * A bundler that cannot tell which sets run (Metro includes every module a package requires)
 * uses these to package only the sets the app asks for.
 */
export function iconSetNamesImported(source) {
  const names = new Set();
  const packages = iconFontPackages.map((name) => name.replace(/[/@.-]/g, "\\$&")).join("|");
  for (const [, braces, , , subpath] of source.matchAll(
    new RegExp(
      `import\\s*(?:[\\w$]+\\s*,\\s*)?\\{([^}]*)\\}\\s*from\\s*(["'])(?:${packages})\\2|(?:from|require\\(|import\\()\\s*(["'])(?:${packages})/(?:build/)?(\\w+)\\3`,
      "g",
    ),
  ))
    if (braces)
      for (const entry of braces.split(","))
        names.add(
          entry
            .trim()
            .split(/\s+as\s+/)[0]
            .replace(/^type\s+/, ""),
        );
    else if (subpath) names.add(subpath);
  return names;
}

/**
 * The fonts to package for the bundled files (absolute paths): a map from the family a
 * set draws with to its font file. `only`, when given, limits the result to sets named by
 * the app (see `iconSetNamesImported`); the set is the module's file name.
 */
export function iconFontAssets(bundledFiles, { only } = {}) {
  const assets = {};
  for (const file of bundledFiles) {
    const symbol = materialSymbolFace.exec(file);
    if (symbol && existsSync(file)) {
      assets[symbol[1]] ??= file;
      continue;
    }
    if (!/\.[cm]?jsx?$/.test(file)) continue;
    const packageDirectory = iconPackageOf(file);
    if (!packageDirectory) continue;
    if (only && !only.has(basename(file, extname(file)))) continue;
    let source;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const { family, file: font } of iconFontsIn(source, file, packageDirectory))
      assets[family] ??= font;
  }
  return assets;
}
