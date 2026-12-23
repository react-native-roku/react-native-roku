import { hasNativeCode } from "./packageInspection.mjs";
export { hasNativeCode };
import { relative, resolve, sep } from "node:path";

const advice = "Check for a Roku binding or a .roku file. See docs/library-support.md.";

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

const ignored = new Set(["react", "react-native", "react-native-roku", "react-dom", "scheduler"]);

/**
 * Installed packages in the Roku bundle that carry Android or iOS code, with
 * their first app importer. A package in `supplied` has a Roku declaration
 * and is left out.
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
    if (!owner || ignored.has(owner.name) || supplied.has(owner.name) || libraries.has(owner.name))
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
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function nativeLibraryWarning({ name, importer }) {
  return [
    `${name}${importer ? ` (imported by ${importer})` : ""} contains Android or iOS code, which Roku cannot load.`,
    advice,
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
  const details = [...owners.keys()].map(
    (name) => `${name} includes Android or iOS code. ${advice}`,
  );
  const explained = new Error(
    [
      `The Roku build stopped inside a native library.`,
      ...details,
      "",
      String(error.message ?? error),
    ].join("\n"),
  );
  explained.cause = error;
  return explained;
}
