import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMetroCacheStore, projectMetroCache } from "./metroCacheStore.mjs";

const scratch = (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-metro-store-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
};
const key = (byte) => Buffer.from([byte, 1, 2, 3, 4, 5, 6, 7]);

test("the store keeps Metro's layout: JSON values and binary values round-trip", async (t) => {
  const directory = scratch(t);
  const store = createMetroCacheStore(join(directory, "metro"));
  assert.equal(await store.get(key(0xab)), null);
  await store.set(key(0xab), { code: "x", map: [1, 2] });
  assert.deepEqual(await store.get(key(0xab)), { code: "x", map: [1, 2] });
  await store.set(key(0xcd), Buffer.from([0, 255, 7]));
  assert.deepEqual([...(await store.get(key(0xcd)))], [0, 255, 7]);
  // Metro's own FileStore wrote files here: shard directory named by the first key byte.
  assert.equal(
    readFileSync(join(directory, "metro", "ab", "01020304050607"), "utf8"),
    '{"code":"x","map":[1,2]}',
  );
  assert.deepEqual(
    readdirSync(join(directory, "metro", "ab")),
    ["01020304050607"],
    "no temporary files remain",
  );
  writeFileSync(join(directory, "metro", "ab", "01020304050607"), "{not json");
  assert.equal(await store.get(key(0xab)), null, "an entry that cannot be decoded is a miss");
  store.clear();
  assert.equal(await store.get(key(0xcd)), null);
});

test("reading an entry keeps it through pruning", async (t) => {
  const directory = scratch(t);
  const environment = {
    RNR_BUILD_CACHE: join(directory, "caches"),
    RNR_BUILD_CACHE_MAX_MB: "0.001",
  };
  const cache = projectMetroCache(directory, environment);
  const [store] = cache.stores;
  for (const byte of [1, 2, 3]) {
    await store.set(key(byte), Buffer.alloc(500, byte));
    const old = new Date(Date.now() - (10 - byte) * 60_000);
    utimesSync(
      join(store.directory, byte.toString(16).padStart(2, "0"), "01020304050607"),
      old,
      old,
    );
  }
  assert.ok(await store.get(key(1)), "the oldest entry is used again");
  cache.prune();
  assert.ok(await store.get(key(1)), "the entry read last survives");
  assert.equal(await store.get(key(2)), null, "the least recently used entries went first");
  assert.equal(await store.get(key(3)), null);
});

test("a project without build caches leaves Metro its own store", (t) => {
  const directory = scratch(t);
  assert.equal(projectMetroCache(directory, { RNR_BUILD_CACHE: "off" }), undefined);
  const cache = projectMetroCache(directory, {});
  assert.equal(
    cache.stores[0].directory,
    join(directory, "node_modules/.cache/react-native-roku/metro"),
  );
});
