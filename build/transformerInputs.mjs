import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ownRoot = fileURLToPath(new URL("../", import.meta.url));
const relativeSpecifier =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"']*)["']/g;

/**
 * Every package file reachable from `entry` through relative `import`, `import()` and
 * `require` specifiers: the code a module can run, which a cache of its output must follow.
 */
export function importClosure(entry) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file) || !/\.(?:mjs|cjs|js)$/.test(file) || !existsSync(file)) return;
    seen.add(file);
    for (const [, specifier] of readFileSync(file, "utf8").matchAll(relativeSpecifier))
      visit(resolve(dirname(file), specifier));
  };
  visit(resolve(entry));
  return [...seen].sort();
}

/**
 * What Metro's transform cache must follow in this package: the Roku Babel transformer and
 * every module it loads, the configuration and compatibility data those modules read, and
 * the package manifest. Metro already keys each transformed file by its own bytes, so the
 * package's other sources, tests, native components and examples are deliberately absent:
 * changing them cannot change how any file is transformed, and listing them made every
 * edit to the package discard the whole cache.
 */
export function transformerInputs(packageRoot = ownRoot) {
  const fingerprint = (path) => ({
    path: relative(packageRoot, path).split(sep).join("/"),
    sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
  });
  const walk = (directory) =>
    existsSync(directory)
      ? readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
          const path = resolve(directory, entry.name);
          if (entry.name.startsWith(".")) return [];
          if (entry.isDirectory()) return walk(path);
          return /\.(?:test|spec)\.|\.md$/.test(path) ? [] : [fingerprint(path)];
        })
      : [];
  return [
    ...importClosure(resolve(packageRoot, "build/metroTransformer.cjs")).map(fingerprint),
    ...walk(resolve(packageRoot, "config")),
    ...walk(resolve(packageRoot, "compatibility")),
    fingerprint(resolve(packageRoot, "native/manifest.json")),
    fingerprint(resolve(packageRoot, "package.json")),
  ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
