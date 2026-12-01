import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

/** Helpers that describe the installed tools a cached build step depended on. */

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

export const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
};

/**
 * Files under `directory` (recursively, skipping tests and nested `node_modules`), sorted,
 * as `path:sha256` lines. A directory that does not exist is a single distinct line, so
 * creating it changes the result.
 */
export function sourceDigest(directory) {
  if (!existsSync(directory)) return [`missing:${directory}`];
  const lines = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "__tests__" && entry.name !== "node_modules") walk(path);
      } else if (!/\.(?:test|spec)\./.test(entry.name))
        lines.push(`${path.slice(directory.length)}:${sha256(readFileSync(path))}`);
    }
  };
  walk(directory);
  return lines;
}

/** The directory of package `name` as Node's lookup finds it from `from`, or undefined. */
export function findPackage(name, from) {
  for (let directory = from; ; directory = dirname(directory)) {
    const candidate = join(directory, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    if (dirname(directory) === directory) return undefined;
  }
}

/**
 * `name@version` for a package and everything it depends on, as installed, sorted. Babel
 * loads its plugins and presets from this closure, so a changed version anywhere in it can
 * change what a compilation emits. A dependency that cannot be found is listed as such.
 */
export function dependencyClosure(...entries) {
  const found = new Map();
  const queue = [...entries];
  while (queue.length) {
    const directory = queue.pop();
    if (found.has(directory)) continue;
    const manifest = readJson(join(directory, "package.json")) ?? {};
    found.set(directory, `${manifest.name}@${manifest.version}`);
    for (const name of Object.keys(manifest.dependencies ?? {})) {
      const next = findPackage(name, directory);
      if (next) queue.push(next);
      else found.set(`${directory}>${name}`, `${name}@unresolved`);
    }
  }
  return [...new Set(found.values())].sort();
}

/**
 * `name@version` of the installed `@scope/name` as `from` resolves it, with its dependency
 * closure. `require` is the caller's `createRequire`, so the packages come from where the
 * caller loads them.
 */
export function installedClosure(require, ...names) {
  const directories = names.map((name) => {
    let directory = dirname(require.resolve(name));
    while (!(readJson(join(directory, "package.json"))?.name === name)) {
      const parent = dirname(directory);
      if (parent === directory) throw Error(`Cannot find the installed ${name}`);
      directory = parent;
    }
    return realpathSync(directory);
  });
  return dependencyClosure(...directories);
}
