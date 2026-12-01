import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, utimesSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { openBuildCache } from "./buildCache.mjs";

const NULL_BYTE = Buffer.from([0]);

/**
 * A Metro cache store with Metro's own file layout and encoding, plus what Metro's
 * `FileStore` lacks: a write goes to a temporary file first so a reader never sees half of
 * it, and a read marks the entry as recently used so `prune` (see buildCache.mjs) keeps what
 * builds keep asking for. An entry Metro cannot decode is a miss.
 */
export function createMetroCacheStore(directory) {
  const path = (key) =>
    join(directory, key.subarray(0, 1).toString("hex"), key.subarray(1).toString("hex"));
  return {
    directory,
    async get(key) {
      const file = path(key);
      try {
        const data = await readFile(file);
        const now = new Date();
        try {
          utimesSync(file, now, now);
        } catch {}
        return data[0] === 0 ? data.subarray(1) : JSON.parse(data.toString("utf8"));
      } catch (error) {
        if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
        throw error;
      }
    },
    async set(key, value) {
      const file = path(key);
      const content = Buffer.isBuffer(value)
        ? Buffer.concat([NULL_BYTE, value])
        : Buffer.from(JSON.stringify(value) ?? "null");
      const temporary = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
      mkdirSync(dirname(file), { recursive: true });
      try {
        await writeFile(temporary, content);
        await rename(temporary, file);
      } catch (error) {
        rmSync(temporary, { force: true });
        throw error;
      }
    },
    clear() {
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

/**
 * Metro cache stores for a project: its own bounded directory under the build cache, or
 * nothing when build caches are off (Metro then keeps its default store). `prune` trims the
 * directory to the cache budget and belongs after the build.
 */
export function projectMetroCache(root, environment = process.env) {
  const cache = openBuildCache(root, "metro", environment);
  if (!cache.enabled) return undefined;
  return { stores: [createMetroCacheStore(cache.directory)], prune: () => cache.prune() };
}
