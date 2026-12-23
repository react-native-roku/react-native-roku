export { supportedBindingLevels } from "./dependencyGraph.mjs";
import { registry, fixtureExports } from "./registry.mjs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { environmentPerformanceOptions } from "./performanceOptions.mjs";
import { fileURLToPath } from "node:url";

export const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(new URL("../package.json", import.meta.url));
/** Public import aliases implemented by this version of the platform. */
const modules = registry.modules;
export const adapterModules = Object.freeze(
  Object.fromEntries(
    Object.entries(modules)
      .filter(([, m]) => m.adapter)
      .map(([name, module]) => [name, module.adapter]),
  ),
);
/**
 * Subpaths of an adapted package that hold data and no code. Libraries read the
 * version in `react-native-reanimated/package.json` to detect Reanimated.
 */
export const adapterSubpaths = Object.freeze(
  !adapterModules["react-native-reanimated"]
    ? {}
    : {
        "react-native-reanimated/package.json": "react-native-roku/reanimated/package.json",
        "react-native-worklets/package.json": "react-native-roku/worklets/package.json",
      },
);
export function resolveAdapter(specifier) {
  if (modules[specifier]?.source?.startsWith("src/compatibility/legacy"))
    return resolve(packageRoot, modules[specifier].source);
  const adapter = adapterModules[specifier] ?? adapterSubpaths[specifier];
  return adapter ? resolveRuntime(adapter.slice("react-native-roku/".length)) : null;
}
/**
 * The adapted package a subpath import belongs to (`react-native-screens` for
 * `react-native-screens/native-stack`), or null. The Roku build replaces only
 * the package's main entry, so its subpaths would load the native library.
 * `react-native` subpaths have their own error.
 */
export function adaptedPackageOf(specifier) {
  for (const name of Object.keys(adapterModules))
    if (name !== "react-native" && specifier.startsWith(name + "/")) return name;
  return null;
}
export function adaptedSubpathMessage(specifier, name, importer) {
  return `${specifier}${importer ? ` (from ${importer})` : ""} is part of ${name}, which the Roku build replaces with its adapter, and the adapter covers only "${name}" itself. Import from "${name}", or give Roku its own version in a .roku.tsx file.`;
}
export function resolveRuntime(subpath = "") {
  const fixture = fixtureExports["./" + subpath];
  if (fixture) return resolve(packageRoot, fixture.default ?? fixture);
  return require.resolve(`react-native-roku${subpath ? "/" + subpath : ""}`);
}
export function isRuntimeSource(path) {
  return path.startsWith(resolve(packageRoot, "src") + sep);
}
export const nativeComponents = Object.freeze(
  JSON.parse(readFileSync(new URL("../native/manifest.json", import.meta.url))),
);

/** Copy package-owned native mechanics into the consumer's generated tree. */
export function prepareNativeComponents(
  generatedDirectory,
  {
    bitmapLabels = environmentPerformanceOptions().engine === "direct",
    testChannelStore = false,
  } = {},
) {
  const { TestChannelStore, ...production } = nativeComponents;
  const selected = testChannelStore ? nativeComponents : production;
  const components = bitmapLabels ? { ...selected, BitmapLabel: "RNRBitmapLabel" } : selected;
  const directory = resolve(generatedDirectory, "native-components");
  mkdirSync(directory, { recursive: true });
  if (!testChannelStore) {
    for (const extension of ["xml", "brs"])
      rmSync(resolve(directory, `${TestChannelStore}.${extension}`), { force: true });
  }
  const files = [];
  for (const name of Object.values(components))
    for (const extension of ["xml", "brs"]) {
      const source = resolve(packageRoot, "native/components", `${name}.${extension}`);
      const target = resolve(directory, `${name}.${extension}`);
      copyFileSync(source, target);
      files.push({
        path: relative(generatedDirectory, target).split(sep).join("/"),
        sha256: createHash("sha256").update(readFileSync(source)).digest("hex"),
      });
    }
  writeFileSync(
    resolve(generatedDirectory, "nativeComponents.ts"),
    Object.entries(components)
      .map(([key, name]) => `export {default as ${key}} from "./native-components/${name}.xml";`)
      .join("\n") + "\n",
  );
  return { components, files };
}

/** The `MAJOR.MINOR` of the React Native release the registry pins for `react-native`. */
export function packagedReactNativeMinor() {
  const registry = JSON.parse(
    readFileSync(new URL("../compatibility/registry.json", import.meta.url), "utf8"),
  );
  return /^(\d+\.\d+)\./.exec(registry.modules["react-native"].reactNativeVersion)[1];
}

/** Installed source content, including native/build files, is a build input. */
export function runtimeInputs() {
  // The package ships the status ledger of its own React Native line only:
  // not the generated surfaces, the diffs or the priorities that make it.
  const ledger = `compatibility/react-native/${packagedReactNativeMinor()}/status.json`;
  const walk = (directory) =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      if (entry.name.startsWith(".")) return [];
      const path = resolve(directory, entry.name);
      if (entry.isDirectory())
        // The library scan's and north-star check's data describe this repository, not
        // the installed package.
        return [
          "node_modules",
          "dist",
          "generated",
          "coverage",
          "library-scan",
          "north-star",
        ].includes(entry.name)
          ? []
          : walk(path);
      if (/\.(?:test|spec)\.|\.xml\.d\.ts$|\.md$/.test(path)) return [];
      const name = relative(packageRoot, path).split(sep).join("/");
      if (name.startsWith("compatibility/react-native/") && name !== ledger) return [];
      return [
        {
          path: name,
          sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
        },
      ];
    });
  return [
    ...walk(resolve(packageRoot, "config")),
    ...walk(resolve(packageRoot, "compatibility")),
    ...walk(resolve(packageRoot, "src")),
    ...walk(resolve(packageRoot, "build")),
    ...walk(resolve(packageRoot, "native")),
    ...walk(resolve(packageRoot, "bin")),
    ...walk(resolve(packageRoot, "examples/hello-roku")),
    ...["package.json", "tsconfig.consumer.json"].map((path) => ({
      path,
      sha256: createHash("sha256")
        .update(readFileSync(resolve(packageRoot, path)))
        .digest("hex"),
    })),
  ].sort((a, b) => a.path.localeCompare(b.path));
}
