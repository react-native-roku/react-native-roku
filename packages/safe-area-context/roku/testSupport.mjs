// Helpers for the tests in this package. Not shipped (see "files" in package.json).
//
// The tests read the REAL installed library, so a name it gains or loses shows up as a
// failing test. They look in node_modules folders above the current folder and above this
// file, or in the folder named by REACT_NATIVE_SAFE_AREA_CONTEXT_DIR, and fail (never skip)
// when the library cannot be found.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const NAME = "react-native-safe-area-context";
const VARIABLE = "REACT_NATIVE_SAFE_AREA_CONTEXT_DIR";

function libraryFolder() {
  const named = process.env[VARIABLE];
  if (named) {
    if (!existsSync(join(named, "package.json")))
      throw new Error(`${VARIABLE}=${named} has no package.json; name the folder of ${NAME}`);
    return resolve(named);
  }
  for (const start of [process.cwd(), here]) {
    for (let dir = resolve(start); ; dir = dirname(dir)) {
      const candidate = join(dir, "node_modules", NAME);
      if (existsSync(join(candidate, "package.json"))) return candidate;
      if (dirname(dir) === dir) break;
    }
  }
  throw new Error(
    `Cannot find ${NAME}. Run these tests from a folder that has it installed, or set ${VARIABLE} to its folder.`,
  );
}

/** The library: its folder, its version, a reader and a lister for its files. */
export function library() {
  const folder = libraryFolder();
  const read = (path) => readFileSync(join(folder, path), "utf8");
  const version = JSON.parse(read("package.json")).version;
  console.log(`checking against ${NAME} ${version} at ${folder}`);
  return { name: NAME, folder, version, read, exists: (path) => existsSync(join(folder, path)) };
}

/** Every file under `root` (relative to `folder`), as a path relative to `folder`. */
export function filesUnder(folder, root) {
  const found = [];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else found.push(path.slice(folder.length + 1));
    }
  };
  walk(join(folder, root));
  return found.sort();
}

/**
 * The member names of the `{ ... }` block that starts on the line holding `start`: those one
 * level in. The block ends at the first line that closes at the indent of the starting line.
 */
export function blockMembers(source, start) {
  const lines = source.split("\n");
  const first = lines.findIndex((line) => line.includes(start));
  assert.notEqual(first, -1, `cannot find "${start}"`);
  const indent = /^ */.exec(lines[first])[0].length;
  const names = [];
  for (const line of lines.slice(first + 1)) {
    const own = /^ */.exec(line)[0].length;
    if (line.trim() !== "" && own <= indent && /^\s*[}>)]/.test(line)) break;
    const match =
      own === indent + 2 ? /^\s*(?:readonly )?([A-Za-z_$][\w$]*)\??[:(<]/.exec(line) : null;
    if (match) names.push(match[1]);
  }
  return names;
}

/** The string members of a union written `'a' | 'b'` inside the text that follows `start`. */
export function unionValues(source, start) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `cannot find "${start}"`);
  const text = source.slice(from + start.length).split(/[;,]\s*\n|\)/)[0];
  return [...text.matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

/** Fails when `spec` has a name `table` does not classify, or `table` has one that is not in `spec`. */
export function checkClassified(kind, spec, table) {
  const names = new Set(spec);
  const missing = [...names].filter((name) => !Object.hasOwn(table, name)).sort();
  assert.deepEqual(
    missing,
    [],
    `${kind} not classified in roku/coverage.ts: ${missing.join(", ")}`,
  );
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
    if (entry.status !== "works" || entry.note !== undefined)
      assert.ok(entry.note && entry.note.length > 8, `${kind} ${name} needs a note saying why`);
    if (entry.status !== "works") assert.ok(entry.note, `${kind} ${name} needs a note`);
  }
}
