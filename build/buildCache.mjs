import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

/**
 * Content-addressed storage for deterministic build steps.
 *
 * A step that is a pure function of its inputs (a source file, the options it was
 * compiled with, the versions of the tools that compiled it) can skip its work when the
 * same inputs come back. The caller builds a key from every one of those inputs with
 * `cacheKey`; an entry is only ever found by that key, so changing an input, an option
 * or a tool version looks in a different place and misses.
 *
 * Entries live in one directory the caller owns (by default inside the built project's
 * `node_modules/.cache`, which is never committed). Each entry carries a digest of its own
 * bytes, so a torn or edited file is a miss rather than output. The directory is bounded:
 * `prune` removes the least recently used entries once it exceeds `maxBytes`.
 *
 * Bump `BUILD_CACHE_FORMAT` when the way entries are stored changes.
 */
export const BUILD_CACHE_FORMAT = 1;
/** Disk budget for one project's caches, unless `RNR_BUILD_CACHE_MAX_MB` says otherwise. */
export const DEFAULT_BUILD_CACHE_MEGABYTES = 768;

const sha256 = (data) => createHash("sha256").update(data).digest();

/**
 * A key for the given inputs. Every part is length-prefixed, so ["ab", "c"] and ["a", "bc"]
 * differ. Strings, buffers and plain JSON values are accepted; objects are serialised with
 * sorted keys so the order they were built in does not matter.
 */
export function cacheKey(...parts) {
  const hash = createHash("sha256").update(`rnr-build-cache/v${BUILD_CACHE_FORMAT}\0`);
  for (const part of parts) {
    const bytes = Buffer.isBuffer(part)
      ? part
      : Buffer.from(typeof part === "string" ? part : stableJson(part));
    hash.update(`${bytes.length}:`).update(bytes);
  }
  return hash.digest("hex");
}

/** JSON with sorted object keys; `undefined` and functions are dropped, as JSON does. */
export function stableJson(value) {
  return JSON.stringify(value ?? null, (_key, entry) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : entry,
  );
}

/**
 * Where a project keeps its build caches, or undefined when they are turned off.
 * `RNR_BUILD_CACHE=off` (or `0`/`false`) disables every cache; any other value names the
 * directory to use instead of `<root>/node_modules/.cache/react-native-roku`.
 */
export function buildCacheDirectory(root, environment = process.env) {
  const setting = environment.RNR_BUILD_CACHE;
  if (setting !== undefined && ["off", "0", "false", "none"].includes(setting.toLowerCase()))
    return undefined;
  return setting ? resolve(setting) : resolve(root, "node_modules/.cache/react-native-roku");
}

/** The byte budget for a project's caches. */
export function buildCacheLimit(environment = process.env) {
  const megabytes = Number(environment.RNR_BUILD_CACHE_MAX_MB);
  return (
    (Number.isFinite(megabytes) && megabytes > 0 ? megabytes : DEFAULT_BUILD_CACHE_MEGABYTES) *
    1048576
  );
}

/**
 * A cache in `directory`. `get` returns the stored bytes or undefined; `put` stores bytes
 * (atomically, so a concurrent reader never sees half an entry); `prune` enforces the budget.
 * With no directory every call is a miss, so callers need no separate "disabled" path.
 */
export function createBuildCache({ directory, maxBytes = buildCacheLimit() } = {}) {
  const stats = { hits: 0, misses: 0, stored: 0, corrupt: 0 };
  const file = (key) => join(directory, key.slice(0, 2), key);
  return {
    directory,
    stats,
    enabled: Boolean(directory),
    get(key) {
      if (!directory) return undefined;
      const path = file(key);
      let stored;
      try {
        stored = readFileSync(path);
      } catch {
        stats.misses++;
        return undefined;
      }
      const payload = stored.subarray(32);
      if (stored.length < 32 || !sha256(payload).equals(stored.subarray(0, 32))) {
        stats.corrupt++;
        stats.misses++;
        rmSync(path, { force: true });
        return undefined;
      }
      stats.hits++;
      // Recently used entries survive pruning.
      try {
        const now = new Date();
        utimesSync(path, now, now);
      } catch {}
      return payload;
    },
    put(key, data) {
      if (!directory) return;
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
      const path = file(key);
      const temporary = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
      try {
        mkdirSync(join(directory, key.slice(0, 2)), { recursive: true });
        writeFileSync(temporary, Buffer.concat([sha256(bytes), bytes]));
        renameSync(temporary, path);
        stats.stored++;
      } catch {
        // A cache that cannot be written only costs the next build its hit.
        rmSync(temporary, { force: true });
      }
    },
    /** Deletes least recently used entries until the directory is under 80% of the budget. */
    prune() {
      if (!directory || !existsSync(directory)) return { removed: 0, bytes: 0 };
      const entries = [];
      let total = 0;
      for (const shard of readdirSync(directory, { withFileTypes: true })) {
        if (!shard.isDirectory()) continue;
        const shardPath = join(directory, shard.name);
        for (const name of readdirSync(shardPath)) {
          const path = join(shardPath, name);
          let info;
          try {
            info = statSync(path);
          } catch {
            continue;
          }
          // Temporary files from a crashed writer are never read again.
          if (name.endsWith(".tmp") && Date.now() - info.mtimeMs > 3600_000) {
            rmSync(path, { force: true });
            continue;
          }
          entries.push({ path, size: info.size, used: info.mtimeMs });
          total += info.size;
        }
      }
      if (total <= maxBytes) return { removed: 0, bytes: total };
      entries.sort((a, b) => a.used - b.used);
      const target = maxBytes * 0.8;
      let removed = 0;
      for (const entry of entries) {
        if (total <= target) break;
        rmSync(entry.path, { force: true });
        total -= entry.size;
        removed++;
      }
      return { removed, bytes: total };
    },
  };
}

/**
 * The named cache of a project, in the default (or `RNR_BUILD_CACHE`) directory and within
 * its byte budget. Disabled caches miss on every lookup.
 */
export function openBuildCache(root, name, environment = process.env) {
  const directory = buildCacheDirectory(root, environment);
  return createBuildCache({
    directory: directory ? join(directory, name) : undefined,
    maxBytes: buildCacheLimit(environment),
  });
}
