import { nativeDeviceServices } from "../react-native/environment";
import { warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { DeviceStorage } from "./DeviceServices";

// The registry section has held only AsyncStorage values since the adapter was added.
const section = "preferences";
const pending = new WeakMap<DeviceStorage, Promise<void>>();
type StorageCallback = (error?: Error | null) => void;
type ReadCallback = (error?: Error | null, value?: string | null) => void;
type KeysCallback = (error?: Error | null, keys?: readonly string[]) => void;
type KeyValuePair = [string, string | null];
type BatchErrors = readonly (Error | null)[] | null;
type BatchCallback = (errors?: BatchErrors) => void;
type BatchReadCallback = (errors?: BatchErrors, values?: readonly KeyValuePair[]) => void;

const warnStorageCallback = () =>
  warnOnce(
    "async-storage-callback",
    "C21_STORAGE_CALLBACK",
    "An AsyncStorage completion callback failed. The storage outcome remains available.",
  );

function observeStorage<Result>(
  work: (storage: DeviceStorage) => Promise<Result>,
  callback?: (error: Error | undefined, value?: Result) => void,
): Promise<Result> {
  const result = (async () => {
    const storage = nativeDeviceServices().storage;
    // Keep a merge's read and write together with respect to other AsyncStorage operations.
    const next = (pending.get(storage) ?? Promise.resolve()).then(() => work(storage));
    pending.set(
      storage,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  })();
  if (!callback) return result;
  const notify = (error: Error | undefined, value?: Result) => {
    try {
      const completion: unknown = callback(error, value);
      if (
        completion != null &&
        (typeof completion === "object" || typeof completion === "function")
      )
        void Promise.resolve(completion).catch(warnStorageCallback);
    } catch {
      warnStorageCallback();
    }
  };
  // Attach the callback to the same promise returned to callers. An app using
  // only the callback still observes a failure, and await still receives it.
  void result.then(
    (value) => notify(undefined, value),
    (failure: unknown) =>
      notify(
        failure instanceof Error
          ? failure
          : new Error("AsyncStorage operation failed", { cause: failure }),
      ),
  );
  return result;
}

function requireStorageValue(value: string): void {
  if (value == null) throw new TypeError("Use AsyncStorage.removeItem to remove a stored value");
}
async function listKeys(storage: DeviceStorage): Promise<string[]> {
  if (storage.keys) return storage.keys(section);
  if (storage.sync) return storage.sync.keys(section);
  throw new RokuHostError("C21_STORAGE_HOST", "This host cannot list AsyncStorage keys");
}

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function parseObject(value: string): JsonObject {
  const result: unknown = JSON.parse(value);
  if (!isObject(result)) throw new TypeError("AsyncStorage merge requires JSON objects");
  return result;
}

function mergeObjects(previous: JsonObject, patch: JsonObject): JsonObject {
  const result: JsonObject = Object.assign(Object.create(null), previous);
  for (const [key, incoming] of Object.entries(patch)) {
    const current = result[key];
    result[key] =
      isObject(current) && isObject(incoming) ? mergeObjects(current, incoming) : incoming;
  }
  return result;
}

async function mergeEntries(
  storage: DeviceStorage,
  entries: readonly (readonly [string, string])[],
): Promise<void> {
  const merged = new Map<string, JsonObject>();
  // Validate the whole batch before changing the registry. Repeated keys merge in input order.
  for (const [key, json] of entries) {
    const patch = parseObject(json);
    let current = merged.get(key);
    if (!current) {
      const stored = await storage.read(section, key);
      current = stored === null ? {} : parseObject(stored);
    }
    merged.set(key, mergeObjects(current, patch));
  }
  for (const [key, value] of merged) await storage.write(section, key, JSON.stringify(value));
}

export const getItem = (key: string, callback?: ReadCallback) =>
  observeStorage(
    (storage) => storage.read(section, key),
    callback && ((error, value) => callback(error, value ?? null)),
  );
export const setItem = (key: string, value: string, callback?: StorageCallback) =>
  observeStorage(
    (storage) => {
      requireStorageValue(value);
      return storage.write(section, key, value);
    },
    callback && ((error) => callback(error)),
  );
export const removeItem = (key: string, callback?: StorageCallback) =>
  observeStorage(
    (storage) => storage.write(section, key, null),
    callback && ((error) => callback(error)),
  );
export const getAllKeys = (callback?: KeysCallback) => observeStorage(listKeys, callback);
export const clear = (callback?: StorageCallback) =>
  observeStorage(
    async (storage) => {
      for (const key of await listKeys(storage)) await storage.write(section, key, null);
    },
    callback && ((error) => callback(error)),
  );
export const mergeItem = (key: string, value: string, callback?: StorageCallback) =>
  observeStorage(
    (storage) => mergeEntries(storage, [[key, value]]),
    callback && ((error) => callback(error)),
  );
export const multiGet = (keys: readonly string[], callback?: BatchReadCallback) =>
  observeStorage(
    (storage) =>
      Promise.all(
        keys.map(async (key): Promise<KeyValuePair> => [key, await storage.read(section, key)]),
      ),
    callback && ((error, values) => (error ? callback([error]) : callback(null, values))),
  );
export function multiSet(
  entries: readonly (readonly [string, string])[],
  callback?: BatchCallback,
) {
  return observeStorage(
    async (storage) => {
      for (const [, value] of entries) requireStorageValue(value);
      for (const [key, value] of entries) await storage.write(section, key, value);
    },
    callback && ((error) => callback(error ? [error] : null)),
  );
}
export function multiRemove(keys: readonly string[], callback?: BatchCallback) {
  return observeStorage(
    async (storage) => {
      for (const key of keys) await storage.write(section, key, null);
    },
    callback && ((error) => callback(error ? [error] : null)),
  );
}
export function multiMerge(
  entries: readonly (readonly [string, string])[],
  callback?: BatchCallback,
) {
  return observeStorage(
    (storage) => mergeEntries(storage, entries),
    callback && ((error) => callback(error ? [error] : null)),
  );
}
export default Object.freeze({
  getItem,
  setItem,
  removeItem,
  getAllKeys,
  clear,
  mergeItem,
  multiGet,
  multiSet,
  multiRemove,
  multiMerge,
});

/** A key-scoped view over the same app-local store. */
export function useAsyncStorage(key: string) {
  return {
    getItem: (callback?: ReadCallback) => getItem(key, callback),
    setItem: (value: string, callback?: StorageCallback) => setItem(key, value, callback),
    removeItem: (callback?: StorageCallback) => removeItem(key, callback),
    mergeItem: (value: string, callback?: StorageCallback) => mergeItem(key, value, callback),
  };
}
