/**
 * Roku implementation of the `RNCAsyncStorage` native module.
 *
 * react-native-roku finds this file through the "react-native-roku" entry in
 * package.json and calls the default export once, the first time the module is
 * asked for. The rest of the library runs unchanged on top of it.
 *
 * Values live in the channel's device registry. The registry is small (about
 * 32 KB for a whole channel), so a write the device refuses is reported through
 * the callback like any other storage error.
 */
import type { Spec } from "@react-native-async-storage/async-storage/src/NativeAsyncStorageModule";
import type { ErrorLike } from "@react-native-async-storage/async-storage/src/types";

/** The part of react-native-roku's platform object this module uses. */
type RokuStorageSection = {
  keys(): Promise<string[]>;
  read(key: string): Promise<string | null>;
  write(key: string, value: string | null): Promise<void>;
};
type RokuPlatform = { storage(section: string): RokuStorageSection };

// The registry section AsyncStorage values have always used on Roku.
const SECTION = "preferences";

type JsonObject = Record<string, unknown>;
type SingleErrorCallback = (error?: ErrorLike) => void;
type KeysCallback = (error?: ErrorLike, keys?: string[]) => void;

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function parseObject(json: string): JsonObject {
  const value: unknown = JSON.parse(json);
  if (!isObject(value)) {
    throw new Error("AsyncStorage can only merge JSON objects");
  }
  return value;
}

/**
 * The rule the Android and iOS modules use: objects merge key by key, and any
 * other value is replaced.
 */
function merge(previous: JsonObject, patch: JsonObject): JsonObject {
  const result: JsonObject = Object.assign(Object.create(null), previous);
  for (const [key, incoming] of Object.entries(patch)) {
    const current = result[key];
    result[key] = isObject(current) && isObject(incoming) ? merge(current, incoming) : incoming;
  }
  return result;
}

function toError(error: unknown, key?: string): ErrorLike {
  const message = error instanceof Error ? error.message : String(error);
  return key === undefined ? { message } : { message, key };
}

export default function createRNCAsyncStorage(platform: RokuPlatform): Spec {
  const store = platform.storage(SECTION);
  let last: Promise<void> = Promise.resolve();

  /**
   * Runs one operation at a time, so a merge's read and write stay together.
   * The operation returns the call that reports its outcome. That call runs
   * outside the queue, so an error thrown by the app's callback is logged and
   * does not hold up later operations.
   */
  function inOrder(work: () => Promise<() => void>): void {
    const done = last.then(work);
    last = done.then(
      () => undefined,
      () => undefined,
    );
    void done.then((report) => {
      try {
        report();
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error("[AsyncStorage] A storage callback threw an error.", error);
      }
    });
  }

  /** Applies `change` to every key and reports the keys that failed. */
  function forEachKey<T>(
    items: readonly T[],
    keyOf: (item: T) => string,
    change: (item: T) => Promise<void>,
    callback: (errors?: ErrorLike[]) => void,
  ): void {
    inOrder(async () => {
      const errors: ErrorLike[] = [];
      for (const item of items) {
        try {
          await change(item);
        } catch (error) {
          errors.push(toError(error, keyOf(item)));
        }
      }
      return () => callback(errors.length ? errors : undefined);
    });
  }

  return {
    multiGet(keys, callback) {
      inOrder(async () => {
        const errors: ErrorLike[] = [];
        const result: [string, string | null][] = [];
        for (const key of keys) {
          try {
            // A key with no value is reported as [key, null], as on other platforms.
            result.push([key, await store.read(key)]);
          } catch (error) {
            errors.push(toError(error, key));
          }
        }
        return () => callback(errors.length ? errors : undefined, result as [string, string][]);
      });
    },

    multiSet(kvPairs, callback) {
      forEachKey(
        kvPairs,
        ([key]) => key,
        ([key, value]) => store.write(key, value),
        callback,
      );
    },

    multiRemove(keys, callback) {
      forEachKey(
        keys,
        (key) => key,
        (key) => store.write(key, null),
        callback,
      );
    },

    multiMerge(kvPairs, callback) {
      forEachKey(
        kvPairs,
        ([key]) => key,
        async ([key, value]) => {
          const stored = await store.read(key);
          await store.write(
            key,
            stored === null
              ? value
              : JSON.stringify(merge(parseObject(stored), parseObject(value))),
          );
        },
        callback,
      );
    },

    getAllKeys(callback) {
      // The library's JavaScript reads one error and a list of keys here.
      const report = callback as unknown as KeysCallback;
      inOrder(async () => {
        try {
          const keys = await store.keys();
          return () => report(undefined, keys);
        } catch (error) {
          return () => report(toError(error));
        }
      });
    },

    clear(callback) {
      // The library's JavaScript reads one error here, not a list.
      const report = callback as unknown as SingleErrorCallback;
      inOrder(async () => {
        try {
          for (const key of await store.keys()) {
            await store.write(key, null);
          }
          return () => report(undefined);
        } catch (error) {
          return () => report(toError(error));
        }
      });
    },
  };
}
