import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildCacheDirectory,
  buildCacheLimit,
  cacheKey,
  createBuildCache,
  stableJson,
} from "./buildCache.mjs";

const scratch = (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-build-cache-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
};

test("a key changes with every part and ignores object key order", () => {
  const base = cacheKey("tool", { minify: true, target: "es2021" }, "source");
  assert.equal(base, cacheKey("tool", { target: "es2021", minify: true }, "source"));
  for (const other of [
    cacheKey("tool2", { minify: true, target: "es2021" }, "source"),
    cacheKey("tool", { minify: false, target: "es2021" }, "source"),
    cacheKey("tool", { minify: true, target: "es2022" }, "source"),
    cacheKey("tool", { minify: true, target: "es2021" }, "source "),
    cacheKey("tool", { minify: true, target: "es2021" }),
  ])
    assert.notEqual(other, base);
  // Parts are length-prefixed: moving a boundary between parts is a different key.
  assert.notEqual(cacheKey("ab", "c"), cacheKey("a", "bc"));
  assert.notEqual(cacheKey(Buffer.from("a")), cacheKey("a", ""));
  assert.equal(cacheKey(Buffer.from("a")), cacheKey("a"));
  assert.equal(
    stableJson({ b: 1, a: { d: 1, c: [{ y: 1, x: 2 }] } }),
    '{"a":{"c":[{"x":2,"y":1}],"d":1},"b":1}',
  );
});

test("entries round-trip, and a missing, torn or edited entry is a miss", (t) => {
  const cache = createBuildCache({ directory: join(scratch(t), "cache"), maxBytes: 1 << 20 });
  const key = cacheKey("a");
  assert.equal(cache.get(key), undefined);
  cache.put(key, "hello");
  assert.equal(cache.get(key).toString(), "hello");
  assert.deepEqual({ hits: cache.stats.hits, misses: cache.stats.misses }, { hits: 1, misses: 1 });
  const path = join(cache.directory, key.slice(0, 2), key);
  writeFileSync(path, Buffer.concat([Buffer.alloc(32), Buffer.from("hello")]));
  assert.equal(cache.get(key), undefined, "an entry whose digest does not match is not served");
  assert.equal(cache.stats.corrupt, 1);
  assert.equal(cache.get(key), undefined, "and it was removed");
  writeFileSync(path, "short");
  assert.equal(cache.get(key), undefined, "a truncated entry is not served");
});

test("a cache without a directory never hits or throws", () => {
  const cache = createBuildCache({});
  cache.put(cacheKey("a"), "x");
  assert.equal(cache.get(cacheKey("a")), undefined);
  assert.deepEqual(cache.prune(), { removed: 0, bytes: 0 });
});

test("pruning removes the least recently used entries down to 80% of the budget", (t) => {
  const directory = join(scratch(t), "cache");
  const cache = createBuildCache({ directory, maxBytes: 1000 });
  const keys = ["a", "b", "c", "d"].map((name) => cacheKey(name));
  for (const [index, key] of keys.entries()) {
    cache.put(key, Buffer.alloc(300, index));
    const when = new Date(Date.now() - (keys.length - index) * 60_000);
    utimesSync(join(directory, key.slice(0, 2), key), when, when);
  }
  // Reading the oldest entry makes it the most recently used.
  assert.ok(cache.get(keys[0]));
  const result = cache.prune();
  assert.equal(result.removed, 2);
  assert.ok(result.bytes <= 800);
  assert.ok(cache.get(keys[0]), "the entry used last survives");
  assert.equal(cache.get(keys[1]), undefined, "the least recently used entries went first");
  assert.equal(cache.get(keys[2]), undefined);
  assert.ok(cache.get(keys[3]));
  assert.equal(
    createBuildCache({ directory, maxBytes: 1 << 20 }).prune().removed,
    0,
    "under budget keeps everything",
  );
});

test("writes are atomic: no temporary file remains", (t) => {
  const cache = createBuildCache({ directory: join(scratch(t), "cache") });
  const key = cacheKey("a");
  cache.put(key, "x");
  assert.deepEqual(readdirSync(join(cache.directory, key.slice(0, 2))), [key]);
});

test("the cache lives in the project's node_modules unless the environment says otherwise", () => {
  assert.equal(buildCacheDirectory("/p", {}), "/p/node_modules/.cache/react-native-roku");
  assert.equal(buildCacheDirectory("/p", { RNR_BUILD_CACHE: "/elsewhere" }), "/elsewhere");
  for (const off of ["off", "0", "false", "OFF"])
    assert.equal(buildCacheDirectory("/p", { RNR_BUILD_CACHE: off }), undefined);
  assert.equal(buildCacheLimit({}), 768 * 1048576);
  assert.equal(buildCacheLimit({ RNR_BUILD_CACHE_MAX_MB: "64" }), 64 * 1048576);
  assert.equal(buildCacheLimit({ RNR_BUILD_CACHE_MAX_MB: "junk" }), 768 * 1048576);
});
