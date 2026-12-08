import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

import rokuAssert from "../src/node/assert.cjs";
import rokuPath from "../src/node/path.cjs";
import rokuUrl from "../src/node/url.cjs";
import rokuUtil from "../src/node/util.cjs";

test("POSIX dirname preserves the root", () => {
  for (const filename of ["/", "///", "/movie", "movies/title", "movie/"])
    assert.equal(rokuPath.dirname(filename), path.posix.dirname(filename), filename);
});

test("POSIX format joins a path supplied as the root and directory", () => {
  for (const filename of ["/", "/movie.ts", "/movies/part.ts", "movie.ts"]) {
    const parts = path.posix.parse(filename);
    assert.equal(rokuPath.format(parts), path.posix.format(parts), filename);
  }
});

test("file URLs escape filename delimiters and preserve directory slashes", () => {
  const filename = "/movies/Trailer #1? 100%/clip\\launch/";
  const url = rokuUrl.pathToFileURL(filename);
  assert.equal(url.href, pathToFileURL(filename).href);
  assert.equal(rokuUrl.fileURLToPath(url), filename);
  assert.equal(rokuUrl.pathToFileURL("movies/../clip").href, "file:///clip");
});

test("strict node equality compares properties, prototypes and primitive values", () => {
  const symbol = Symbol("title");
  const pairs = [
    [
      { a: undefined, b: { first: 1, second: 2 } },
      { b: { second: 2, first: 1 }, a: undefined },
    ],
    [{ a: undefined }, {}],
    [{ [symbol]: 1 }, { [symbol]: 2 }],
    [Object.create(null), {}],
    [
      { [Symbol.toStringTag]: "Date", id: 1 },
      { [Symbol.toStringTag]: "Date", id: 1 },
    ],
    [NaN, null],
    [0, -0],
    [1n, 1n],
    [Array(1), []],
  ];
  for (const [left, right] of pairs) {
    assert.equal(rokuUtil.isDeepStrictEqual(left, right), isDeepStrictEqual(left, right));
  }
});

test("strict node equality handles cyclic collections and standard object values", () => {
  const left = new Map();
  const right = new Map();
  left.set({ title: "Film" }, new Set([left, { id: 1 }]));
  right.set({ title: "Film" }, new Set([{ id: 1 }, right]));
  const pairs = [
    [left, right],
    [new Date(NaN), new Date(NaN)],
    [/one/, /two/],
    [new Uint16Array([5]), new Uint16Array([6])],
    [Object.assign(new Error("film"), { cause: "network" }), new Error("film")],
  ];
  for (const [actual, expected] of pairs) {
    assert.equal(rokuUtil.isDeepStrictEqual(actual, expected), isDeepStrictEqual(actual, expected));
  }
});

test("assert.throws calls predicate validators and requires a true result", () => {
  const failure = new Error("movie failed");
  const action = () => {
    throw failure;
  };
  let calls = 0;
  rokuAssert.throws(action, (error) => {
    calls += 1;
    return error === failure;
  });
  assert.equal(calls, 1);
  assert.throws(() => rokuAssert.throws(action, () => false), { code: "ERR_ASSERTION" });
  assert.throws(() => rokuAssert.throws(action, () => 1), { code: "ERR_ASSERTION" });
});

test("assert.throws matches error validators by class and object properties", () => {
  const failure = Object.assign(new TypeError("movie failed"), { detail: { code: 3 } });
  const action = () => {
    throw failure;
  };
  rokuAssert.throws(action, TypeError);
  rokuAssert.throws(action, { name: "TypeError", message: /movie/, detail: { code: 3 } });
  assert.throws(() => rokuAssert.throws(action, { detail: { code: 4 } }), {
    code: "ERR_ASSERTION",
  });
  assert.throws(() => rokuAssert.throws(action, RangeError), { code: "ERR_ASSERTION" });
});
