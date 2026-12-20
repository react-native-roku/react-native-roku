import { existsSync, readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { adapterModules } from "./index.mjs";

const nativeLibrarySupport =
  JSON.parse(readFileSync(new URL("../compatibility/registry.json", import.meta.url), "utf8"))
    .nativeLibrarySupport ?? {};

/** What to use on Roku instead of a native library that has no Roku code. */
export const nativeLibraryAlternatives = Object.freeze({
  "react-native-encrypted-storage": "expo-secure-store",
  "react-native-keychain": "expo-secure-store",
  "react-native-webview": "nothing: Roku has no web view",
  "react-native-orientation-locker": "nothing: a TV does not rotate",
  "react-native-splash-screen":
    "nothing: Roku shows roku.config.json's background color while it starts",
  "react-native-bootsplash":
    "nothing: Roku shows roku.config.json's background color while it starts",
});

/** The installed package a bundled file belongs to, or undefined for app source. */
function packageOf(path) {
  const parts = path.split(/[\\/]/);
  const index = parts.lastIndexOf("node_modules");
  if (index < 0 || index + 1 >= parts.length) return;
  const scoped = parts[index + 1].startsWith("@");
  const name = scoped ? `${parts[index + 1]}/${parts[index + 2]}` : parts[index + 1];
  const root = parts.slice(0, index + (scoped ? 3 : 2)).join(sep);
  return { name, root };
}

/** Android or iOS code that React Native would link at build time. */
export function hasNativeCode(packageRoot) {
  try {
    const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8"));
    if (manifest.codegenConfig) return true;
  } catch {
    return false;
  }
  if (
    existsSync(resolve(packageRoot, "android", "build.gradle")) ||
    existsSync(resolve(packageRoot, "android", "build.gradle.kts"))
  )
    return true;
  try {
    return readdirSync(packageRoot).some((entry) => entry.endsWith(".podspec"));
  } catch {
    return false;
  }
}

const ignored = new Set(["react", "react-native", "react-native-roku", "react-dom", "scheduler"]);

/**
 * Installed packages in the Roku bundle that carry Android or iOS code, with
 * the app file that imports each and a Roku alternative when there is one.
 * Such code cannot load on Roku: its views throw C03_NATIVE_COMPONENT and its
 * native modules are stubs that do nothing. A package in `supplied` ships its own
 * Roku native modules (build/libraryNativeModules.mjs) and is left out.
 */
export function findNativeLibraries(metafile, root, supplied = new Set()) {
  if (!metafile) return [];
  const bundled = new Set();
  for (const output of Object.values(metafile.outputs ?? {}))
    for (const [path, input] of Object.entries(output.inputs ?? {}))
      if (!input || input.bytesInOutput === undefined || input.bytesInOutput > 0) bundled.add(path);
  const libraries = new Map();
  for (const path of bundled) {
    const owner = packageOf(resolve(root, path));
    if (
      !owner ||
      ignored.has(owner.name) ||
      adapterModules[owner.name] ||
      supplied.has(owner.name) ||
      libraries.has(owner.name)
    )
      continue;
    if (hasNativeCode(owner.root))
      libraries.set(owner.name, { name: owner.name, root: owner.root });
  }
  if (!libraries.size) return [];
  // The first app file (outside node_modules) that imports each library.
  const importers = new Map();
  for (const [path, input] of Object.entries(metafile.inputs ?? {})) {
    if (packageOf(resolve(root, path))) continue;
    for (const item of input.imports ?? []) {
      const owner = item.path && packageOf(resolve(root, item.path));
      if (owner && libraries.has(owner.name) && !importers.has(owner.name))
        importers.set(owner.name, relative(root, resolve(root, path)).split(sep).join("/"));
    }
  }
  return [...libraries.values()]
    .map(({ name }) => ({
      name,
      ...(importers.has(name) ? { importer: importers.get(name) } : {}),
      ...(nativeLibraryAlternatives[name] ? { alternative: nativeLibraryAlternatives[name] } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function nativeLibraryWarning({ name, importer, alternative }) {
  const partial = nativeLibrarySupport[name];
  if (partial)
    return [
      name + (importer ? ` (imported by ${importer})` : "") + " includes platform-specific code.",
      partial.supported,
      partial.limitations,
    ].join(" ");
  return [
    `${name}${importer ? ` (imported by ${importer})` : ""} contains Android or iOS code, which Roku cannot load.`,
    "Code that needs its native view throws C03_NATIVE_COMPONENT on the device, and its native modules do nothing.",
    alternative
      ? `On Roku use ${alternative}, for example in a .roku.tsx file next to the importing file.`
      : `Give Roku its own version: map "${name}" to a file in roku.config.json "modules", use a .roku.tsx file next to the importing file, or leave it out of the Roku build.`,
  ].join(" ");
}

/**
 * A bundler failure inside a package with Android or iOS code, explained:
 * such packages often ship source for React Native's own bundler (Flow types,
 * platform files) that the Roku build cannot read. Undefined for other failures.
 */
export function explainNativeBuildFailure(error, root) {
  const files = (error?.errors ?? []).map((item) => item?.location?.file).filter(Boolean);
  const owners = new Map();
  for (const file of files) {
    const owner = packageOf(resolve(root, file));
    if (owner && !ignored.has(owner.name) && hasNativeCode(owner.root))
      owners.set(owner.name, owner);
  }
  if (!owners.size) return;
  const advice = [...owners.keys()].map((name) => {
    const alternative = nativeLibraryAlternatives[name];
    return `${name} contains Android or iOS code, which Roku cannot load, and its JavaScript is written for React Native's own bundler. ${
      alternative
        ? `On Roku use ${alternative}, for example in a .roku.tsx file next to the file that imports it.`
        : "Give Roku its own version in a .roku.tsx file next to the file that imports it, or leave it out of the Roku build."
    }`;
  });
  const explained = new Error(
    [
      `The Roku build stopped inside a native library.`,
      ...advice,
      "",
      String(error.message ?? error),
    ].join("\n"),
  );
  explained.cause = error;
  return explained;
}
