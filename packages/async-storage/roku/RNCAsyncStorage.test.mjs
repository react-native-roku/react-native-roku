// Run with: node --test roku/*.test.mjs  (Node 24 or newer), from a folder that has
// @react-native-async-storage/async-storage installed, or with ASYNC_STORAGE_DIR naming its folder.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import createRNCAsyncStorage from "./RNCAsyncStorage.ts";
import { methods as coverage } from "./coverage.ts";

const here = dirname(fileURLToPath(import.meta.url));
/**
 * Finds the real, installed library, so the checks read ITS spec files and not a copy.
 * Looks in the folder named by the environment variable, then in node_modules folders
 * above the current folder and above this file. Fails (never skips) when it is not found.
 */
function libraryFolder(name, variable) {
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

const library = libraryFolder("@react-native-async-storage/async-storage", "ASYNC_STORAGE_DIR");
console.log(
  `checking against @react-native-async-storage/async-storage ${JSON.parse(readFileSync(join(library, "package.json"), "utf8")).version} at ${library}`,
);

/** A registry in memory, with the device's habit of refusing writes when full. */
function fakePlatform({ limit = Infinity } = {}) {
  const sections = new Map();
  const used = () =>
    [...sections.values()].reduce(
      (total, section) =>
        total + [...section].reduce((sum, [k, v]) => sum + k.length + v.length, 0),
      0,
    );
  return {
    sections,
    storage(name) {
      if (!sections.has(name)) sections.set(name, new Map());
      const section = sections.get(name);
      return {
        keys: async () => [...section.keys()],
        read: async (key) => (section.has(key) ? section.get(key) : null),
        write: async (key, value) => {
          if (value === null) {
            section.delete(key);
            return;
          }
          const previous = section.get(key);
          section.set(key, value);
          if (used() > limit) {
            if (previous === undefined) section.delete(key);
            else section.set(key, previous);
            throw new Error("The device registry is full");
          }
        },
      };
    },
  };
}

/** Calls a callback-style native method and resolves with the callback's arguments. */
const call = (module, method, ...args) =>
  new Promise((resolve) => module[method](...args, (...result) => resolve(result)));

test("implements every method of the library's native module spec", () => {
  const spec = readFileSync(join(library, "src/NativeAsyncStorageModule.ts"), "utf8");
  const body = spec.slice(spec.indexOf("export interface Spec"));
  const wanted = [...body.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]);
  assert.deepEqual(wanted, [
    "multiGet",
    "multiSet",
    "multiRemove",
    "multiMerge",
    "getAllKeys",
    "clear",
  ]);
  const module = createRNCAsyncStorage(fakePlatform());
  const missing = wanted.filter((name) => typeof module[name] !== "function");
  assert.deepEqual(missing, []);
  // The coverage record lists exactly the spec's methods, so a new upstream method fails here.
  assert.deepEqual(Object.keys(coverage).sort(), [...wanted].sort());
});

test("sets, reads, lists, removes and clears values", async () => {
  const platform = fakePlatform();
  const module = createRNCAsyncStorage(platform);
  assert.deepEqual(
    await call(module, "multiSet", [
      ["a", "1"],
      ["b", "2"],
    ]),
    [undefined],
  );
  assert.deepEqual(await call(module, "multiGet", ["a", "b", "none"]), [
    undefined,
    [
      ["a", "1"],
      ["b", "2"],
      ["none", null],
    ],
  ]);
  assert.deepEqual(await call(module, "getAllKeys"), [undefined, ["a", "b"]]);
  assert.deepEqual(await call(module, "multiRemove", ["a"]), [undefined]);
  assert.deepEqual(await call(module, "getAllKeys"), [undefined, ["b"]]);
  assert.deepEqual(await call(module, "clear"), [undefined]);
  assert.deepEqual(await call(module, "getAllKeys"), [undefined, []]);
  // Values are kept in the section AsyncStorage has always used on Roku.
  assert.deepEqual([...platform.sections.keys()], ["preferences"]);
});

test("merges JSON objects key by key and stores a first value as given", async () => {
  const module = createRNCAsyncStorage(fakePlatform());
  await call(module, "multiMerge", [["user", '{"name":"A","tags":{"x":1}}']]);
  await call(module, "multiMerge", [["user", '{"tags":{"y":2},"age":3}']]);
  const [, [[, stored]]] = await call(module, "multiGet", ["user"]);
  assert.deepEqual(JSON.parse(stored), { name: "A", tags: { x: 1, y: 2 }, age: 3 });
});

test("reports a failed key and keeps the keys that worked", async () => {
  const module = createRNCAsyncStorage(fakePlatform({ limit: 12 }));
  const [errors] = await call(module, "multiSet", [
    ["ok", "1"],
    ["big", "x".repeat(64)],
  ]);
  assert.deepEqual(errors, [{ message: "The device registry is full", key: "big" }]);
  assert.deepEqual(await call(module, "multiGet", ["ok", "big"]), [
    undefined,
    [
      ["ok", "1"],
      ["big", null],
    ],
  ]);
  await call(module, "multiSet", [["list", "[1]"]]);
  const [mergeErrors] = await call(module, "multiMerge", [["list", "{}"]]);
  assert.deepEqual(mergeErrors, [
    { message: "AsyncStorage can only merge JSON objects", key: "list" },
  ]);
});

test("runs operations in the order they were asked for", async () => {
  const module = createRNCAsyncStorage(fakePlatform());
  const seen = [];
  module.multiSet([["n", '{"a":1}']], () => seen.push("set"));
  module.multiMerge([["n", '{"b":2}']], () => seen.push("merge"));
  const [, [[, value]]] = await call(module, "multiGet", ["n"]);
  assert.deepEqual(seen, ["set", "merge"]);
  assert.deepEqual(JSON.parse(value), { a: 1, b: 2 });
});

test("an error thrown by the app's callback is logged and does not hold up later operations", async (t) => {
  const logged = t.mock.method(console, "error", () => undefined);
  const module = createRNCAsyncStorage(fakePlatform());
  module.multiSet([["a", "1"]], () => {
    throw new Error("from the app");
  });
  assert.deepEqual(await call(module, "multiGet", ["a"]), [undefined, [["a", "1"]]]);
  assert.equal(logged.mock.callCount(), 1);
  assert.equal(logged.mock.calls[0].arguments[1].message, "from the app");
});
