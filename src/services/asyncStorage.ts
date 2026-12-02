import { nativeDeviceServices } from "../react-native/environment";
import { warnOnce } from "../host/degrade";

const section = "preferences";
type StorageCallback = (error?: Error | null) => void;
type ReadCallback = (error?: Error | null, value?: string | null) => void;

const warnStorageCallback = () =>
  warnOnce(
    "async-storage-callback",
    "C21_STORAGE_CALLBACK",
    "An AsyncStorage completion callback failed. The storage outcome remains available.",
  );

function observeStorage<Result>(
  work: () => Promise<Result>,
  callback?: (error: Error | undefined, value?: Result) => void,
): Promise<Result> {
  const result = (async () => work())();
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
export const getItem = (key: string, callback?: ReadCallback) =>
  observeStorage(
    () => nativeDeviceServices().storage.read(section, key),
    callback && ((error, value) => callback(error, value ?? null)),
  );
export const setItem = (key: string, value: string, callback?: StorageCallback) =>
  observeStorage(
    () => {
      requireStorageValue(value);
      return nativeDeviceServices().storage.write(section, key, value);
    },
    callback && ((error) => callback(error)),
  );
export const removeItem = (key: string, callback?: StorageCallback) =>
  observeStorage(
    () => nativeDeviceServices().storage.write(section, key, null),
    callback && ((error) => callback(error)),
  );
export const multiGet = (keys: readonly string[]) =>
  Promise.all(keys.map(async (key) => [key, await getItem(key)] as [string, string | null]));
export async function multiSet(entries: readonly (readonly [string, string])[]) {
  for (const [, value] of entries) requireStorageValue(value);
  for (const [key, value] of entries) await setItem(key, value);
}
export async function multiRemove(keys: readonly string[]) {
  for (const key of keys) await removeItem(key);
}
export default Object.freeze({
  getItem,
  setItem,
  removeItem,
  multiGet,
  multiSet,
  multiRemove,
});
