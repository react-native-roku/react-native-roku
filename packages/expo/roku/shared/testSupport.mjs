// Helpers for the tests in this package. Not shipped (see "files" in package.json).
//
// The tests read the REAL installed Expo libraries, so a name the library gains, or
// loses, shows up as a failing test. They look in node_modules folders above the
// current folder and above this file, or in the folder named by an environment
// variable (EXPO_NODE_MODULES for one folder with all of them, or one variable per library,
// such as EXPO_MODULES_CORE_DIR), and fail (never skip) when a library is missing.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** "expo-modules-core" -> EXPO_MODULES_CORE_DIR */
export const variableFor = (name) => `${name.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_DIR`;

/** The folder of an installed library. Fails when it cannot be found. */
export function libraryFolder(name) {
  const variable = variableFor(name);
  // EXPO_NODE_MODULES names one node_modules folder that holds all the libraries.
  const together = process.env.EXPO_NODE_MODULES;
  if (together && !process.env[variable] && existsSync(join(together, name, "package.json")))
    return resolve(together, name);
  const named = process.env[variable];
  if (named) {
    if (!existsSync(join(named, "package.json")))
      throw new Error(`${variable}=${named} has no package.json; name the folder of ${name}`);
    return resolve(named);
  }
  for (const start of [process.cwd(), here]) {
    for (let dir = resolve(start); ; dir = dirname(dir)) {
      const candidate = join(dir, "node_modules", name);
      if (existsSync(join(candidate, "package.json"))) return candidate;
      if (dirname(dir) === dir) break;
    }
  }
  throw new Error(
    `Cannot find ${name}. Run these tests from a folder that has it installed, or set ${variable} to its folder.`,
  );
}

/** A library: its folder, its version, and a reader for its files. */
export function library(name) {
  const folder = libraryFolder(name);
  const read = (path) => readFileSync(join(folder, path), "utf8");
  const version = JSON.parse(read("package.json")).version;
  console.log(`checking against ${name} ${version} at ${folder}`);
  return { name, folder, version, read, exists: (path) => existsSync(join(folder, path)) };
}

/** Every file under `root` (relative to `folder`) whose name matches `pattern`. */
export function files(folder, root, pattern) {
  const found = [];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (pattern.test(entry)) found.push(path);
    }
  };
  walk(join(folder, root));
  return found;
}

/** The members a module's JavaScript reads: `name.member`, `name?.member`, `name['member']`. */
export function membersRead(source, identifier) {
  const found = new Set();
  const pattern = new RegExp(
    `(?<![\\w.$])${identifier}\\??\\.([A-Za-z_$][\\w$]*)|(?<![\\w.$])${identifier}\\??\\.?\\[['"]([^'"]+)['"]\\]`,
    "g",
  );
  for (const match of source.matchAll(pattern)) found.add(match[1] ?? match[2]);
  return found;
}

/**
 * The names an Expo module defines natively, from the Swift and Kotlin sources the
 * npm package ships. `Name("X")` starts a module; then each `Function`, `AsyncFunction`,
 * `Constant`, `Property`, `Events` and `Prop`. Returns Map<member, kind>.
 */
export function nativeMembers(folder, moduleName) {
  const found = new Map();
  for (const file of [...files(folder, "ios", /\.swift$/), ...files(folder, "android", /\.kt$/)]) {
    const source = readFileSync(file, "utf8");
    // A module file names itself; `MODULE_NAME` constants are resolved from the file.
    const constant = /MODULE_NAME\s*=\s*"([^"]+)"/.exec(source)?.[1];
    // The older definition style is `Name("X")`; the newer one is `@ExpoModule("X")` with `@JS` members.
    const names = [
      ...source.matchAll(/\bName\(\s*(?:"([^"]+)"|(MODULE_NAME))\s*\)/g),
      ...source.matchAll(/@ExpoModule\(\s*"([^"]+)"\s*\)/g),
    ].map((match) => match[1] ?? match[3] ?? constant);
    if (!names.includes(moduleName)) continue;
    for (const match of source.matchAll(
      /@JS(?:\([^)]*\))?\s+(?:(?:public|private|internal|nonisolated|override|suspend|final)\s+)*(?:func|fun)\s+(\w+)/g,
    ))
      found.set(match[1], "function");
    for (const match of source.matchAll(
      /\b(StaticAsyncFunction|StaticFunction|AsyncFunction|Function|Constant|Property|Prop|Class)(?:<[^>(]*>)?\(\s*"([^"]+)"/g,
    ))
      found.set(match[2], /Function$/.test(match[1]) ? "function" : match[1].toLowerCase());
    for (const match of source.matchAll(/\bEvents\(([^)]*)\)/g))
      for (const event of match[1].matchAll(/"([^"]+)"/g)) found.set(event[1], "event");
  }
  return found;
}

/** Fails when `names` has a member `table` does not classify, or `table` classifies one that is not in `names`. */
export function checkClassified(kind, names, table) {
  const missing = [...names].filter((name) => !Object.hasOwn(table, name)).sort();
  assert.deepEqual(missing, [], `${kind} not classified in coverage.ts: ${missing.join(", ")}`);
  const stale = Object.keys(table).filter((name) => !names.has(name));
  assert.deepEqual(
    stale,
    [],
    `${kind} classified but not found in the library: ${stale.join(", ")}`,
  );
  for (const [name, entry] of Object.entries(table)) {
    assert.ok(
      ["works", "partial", "not-on-roku"].includes(entry.status),
      `${kind} ${name} has a bad status`,
    );
    if (entry.status !== "works")
      assert.ok(entry.note && entry.note.length > 8, `${kind} ${name} needs a note saying why`);
  }
}

/** Prints a count table, as the video companion's coverage test does. */
export function printCounts(title, tables, count) {
  const pad = (value, width) => String(value).padEnd(width);
  const lines = [`${pad(title, 34)} works  partial  not-on-roku  total`];
  const all = { works: 0, partial: 0, "not-on-roku": 0, total: 0 };
  for (const [name, table] of Object.entries(tables)) {
    const c = count(table);
    lines.push(
      `${pad(name, 34)} ${pad(c.works, 6)} ${pad(c.partial, 8)} ${pad(c["not-on-roku"], 12)} ${c.total}`,
    );
    for (const key of Object.keys(all)) all[key] += c[key];
  }
  lines.push(
    `${pad("all", 34)} ${pad(all.works, 6)} ${pad(all.partial, 8)} ${pad(all["not-on-roku"], 12)} ${all.total}`,
  );
  console.log(lines.join("\n"));
}

/** The member names of the `{ ... }` type or interface body that starts at `start` (members indented `indent`). */
export function typeMembers(source, start, indent = "    ") {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `cannot find "${start}"`);
  const rest = source.slice(from + start.length);
  const end = rest.search(/^(?:\};?|\})\s*$/m);
  const names = new Set();
  for (const line of rest.slice(0, end === -1 ? undefined : end).split("\n")) {
    const match = new RegExp(`^${indent}(?:readonly )?([A-Za-z_$][\\w$]*)\\??[:(<]`).exec(line);
    if (match) names.add(match[1]);
  }
  return names;
}
