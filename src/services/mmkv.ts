import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { warnOnce } from "../host/degrade";
import { nativeDeviceServices } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { DeviceStorageSync } from "./DeviceServices";
import { decodeBase64, encodeBase64 } from "./base64";
import { MMKVCipher } from "./mmkvCipher";

/**
 * `react-native-mmkv` (version 3's `new MMKV()` and version 4's `createMMKV()`
 * with the same hooks), kept in the channel's device registry.
 *
 * The API is synchronous and so is the registry, so every call reads or writes
 * the registry at once. Writes become durable when the registry flushes; one
 * flush covers the writes made before it starts. Data is never lost silently:
 *
 * - a write the registry refuses (the registry is small, about 32 KB for a
 *   channel) throws from `set`, `remove` or `clearAll`;
 * - a flush that fails later is reported through `console.error`, and the
 *   instance then throws `C21_MMKV_PERSIST` from its next write, so the app
 *   learns the data is not being kept;
 * - a host with no synchronous registry throws `C21_MMKV_STORAGE` when the
 *   instance is used, because an in-memory store would forget everything on
 *   restart without saying so.
 *
 * An app-supplied key protects values with AES-GCM. An older plaintext value
 * still reads and is encrypted when written. Several instances with one id
 * share one store. `path` and `mode` are ignored.
 */
export type Mode = "single-process" | "multi-process";
export type EncryptionType = "AES-128" | "AES-256";
export type RecoveryStrategy = "discard-on-error" | "recover-on-error";
export interface Configuration {
  id?: string;
  path?: string;
  encryptionKey?: string;
  encryptionType?: EncryptionType;
  mode?: Mode;
  readOnly?: boolean;
  compareBeforeSet?: boolean;
  recoveryStrategy?: RecoveryStrategy;
}
export type MMKVConfiguration = Configuration;
export interface Listener {
  remove: () => void;
}

const section = "mmkv";
const defaultId = "mmkv.default";

/** What one id holds, shared by every instance with that id. */
class Store {
  readonly values = new Map<string, string>();
  readonly listeners = new Set<(key: string) => void>();
  private failure?: { reason: unknown };
  private cipher: MMKVCipher | undefined;
  private opened = false;
  private warnedUnreadable = false;
  constructor(
    readonly storage: DeviceStorageSync,
    readonly prefix: string,
  ) {
    for (const stored of storage.keys(section))
      if (stored.startsWith(prefix)) {
        const value = storage.read(section, stored);
        if (value !== null) this.values.set(stored.slice(prefix.length), value);
      }
  }
  authorize(cipher: MMKVCipher | undefined): boolean {
    if (this.cipher && this.values.size > 0)
      return cipher === this.cipher || cipher?.matches(this.cipher) === true;
    if (!this.opened) {
      for (const [key, value] of this.values) {
        if (!MMKVCipher.isEncrypted(value)) continue;
        if (!cipher) return false;
        try {
          cipher.open(this.prefix + key, value);
        } catch {
          return false;
        }
        this.cipher = cipher;
        break;
      }
      this.opened = true;
    }
    return true;
  }
  warnUnreadable(): void {
    if (this.warnedUnreadable) return;
    this.warnedUnreadable = true;
    try {
      console.warn(
        "C21_MMKV_ENCRYPTION",
        "MMKV could not open an encrypted store with the supplied key. Reads are empty until a matching key is supplied or a write starts fresh.",
      );
    } catch {
      // Logging cannot prevent an app from opening an empty store.
    }
  }
  recrypt(cipher: MMKVCipher | undefined): void {
    const changes = new Map<string, string>();
    // Prepare all records before any write, so a failed read or nonce leaves the store intact.
    for (const [key, raw] of this.values) {
      const physical = this.prefix + key;
      const value = this.cipher?.open(physical, raw) ?? raw;
      if (cipher || value !== raw) changes.set(key, cipher?.seal(physical, value) ?? value);
    }
    this.applyChanges(changes);
    this.cipher = cipher;
  }
  restart(key: string, value: string, cipher: MMKVCipher | undefined): void {
    const changes = new Map<string, string | null>();
    for (const previous of this.values.keys()) changes.set(previous, null);
    changes.set(key, value);
    this.applyChanges(changes);
    this.cipher = cipher;
    this.opened = true;
    this.notify(key);
  }
  private applyChanges(changes: ReadonlyMap<string, string | null>): void {
    const applied: [string, string | null][] = [];
    try {
      for (const [key, value] of changes) {
        const previous = this.values.get(key) ?? null;
        this.persist(key, value);
        applied.push([key, previous]);
      }
    } catch (error) {
      try {
        // The registry batches these synchronous writes into one asynchronous flush.
        for (const [key, previous] of applied.reverse()) this.persist(key, previous);
      } catch (rollbackError) {
        this.failure = { reason: rollbackError };
        throw new RokuHostError(
          "C21_MMKV_PERSIST",
          "MMKV could not restore an interrupted storage change",
        );
      }
      throw error;
    }
  }
  private persist(key: string, value: string | null): void {
    if (this.failure)
      throw new RokuHostError(
        "C21_MMKV_PERSIST",
        `An earlier write to MMKV could not be made persistent (${String(this.failure.reason)}); data written since may be lost on restart`,
      );
    this.storage.write(section, this.prefix + key, value).catch((error) => {
      if (this.failure) return;
      this.failure = { reason: error };
      console.error("C21_MMKV_PERSIST", "MMKV could not persist a write:", error);
    });
    if (value === null) this.values.delete(key);
    else this.values.set(key, value);
  }
  put(key: string, value: string | null, cipher?: MMKVCipher): void {
    this.persist(key, value);
    if (value !== null) this.cipher = cipher;
    this.notify(key);
  }
  private notify(key: string): void {
    const warn = () =>
      warnOnce(
        "mmkv-value-listener",
        "C21_MMKV_LISTENER",
        "An MMKV listener failed after the write was accepted. Other listeners still receive the change.",
      );
    for (const listener of [...this.listeners]) {
      try {
        void Promise.resolve(listener(key)).catch(warn);
      } catch {
        warn();
      }
    }
  }
}
const stores = new Map<string, Store>();
const storeFor = (id: string): Store => {
  let store = stores.get(id);
  if (!store) {
    const storage = nativeDeviceServices().storage.sync;
    if (!storage)
      throw new RokuHostError(
        "C21_MMKV_STORAGE",
        "react-native-mmkv needs a synchronous device registry and this host has none; an in-memory store would lose the data on restart",
      );
    store = new Store(storage, `${id.length}:${id}|`);
    stores.set(id, store);
  }
  return store;
};

type Value = boolean | string | number | ArrayBuffer;
const encode = (value: Value): string =>
  typeof value === "string"
    ? "s" + value
    : typeof value === "number"
      ? "n" + String(value)
      : typeof value === "boolean"
        ? value
          ? "b1"
          : "b0"
        : value instanceof ArrayBuffer
          ? "a" + encodeBase64(new Uint8Array(value))
          : fail(value);
const fail = (value: unknown): never => {
  throw new Error(`MMKV: Type ${typeof value} is not supported!`);
};

const encodedBuffer = Symbol("MMKV buffer encoding");

function decodeStoredBuffer(value: string | undefined): ArrayBuffer | undefined {
  if (value === undefined) return undefined;
  try {
    const bytes = decodeBase64(value.slice(1));
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  } catch {
    warnOnce(
      "mmkv-invalid-buffer",
      "C21_MMKV_BUFFER",
      "An MMKV buffer has invalid bytes. The read returns undefined and preserves the stored value.",
    );
    return undefined;
  }
}

export class MMKV {
  readonly id: string;
  readonly isReadOnly: boolean;
  readonly #storeId: string;
  #store: Store | undefined;
  #cipher: MMKVCipher | undefined;
  constructor(configuration: Configuration = {}) {
    this.id = configuration.id ?? defaultId;
    this.#storeId = configuration.path ? `${this.id}\u0001${configuration.path}` : this.id;
    this.isReadOnly = configuration.readOnly === true;
    if (configuration.encryptionKey != null)
      this.#cipher = new MMKVCipher(
        configuration.encryptionKey,
        configuration.encryptionType ?? "AES-128",
      );
  }
  get #data(): Store {
    return (this.#store ??= storeFor(this.#storeId));
  }
  #readable(): Store | undefined {
    const store = this.#data;
    if (store.authorize(this.#cipher)) return store;
    store.warnUnreadable();
    return undefined;
  }
  #write(key: string, value: string | null): void {
    if (this.isReadOnly) throw new Error(`MMKV instance "${this.id}" is read-only`);
    const store = this.#data;
    const readable = this.#readable();
    if (value === null) {
      readable?.put(key, null);
      return;
    }
    const raw = this.#cipher?.seal(store.prefix + key, value) ?? value;
    if (readable) store.put(key, raw, this.#cipher);
    else store.restart(key, raw, this.#cipher);
  }
  #read(key: string): string | undefined {
    const store = this.#readable();
    if (!store) return undefined;
    const raw = store.values.get(key);
    return raw === undefined ? undefined : (this.#cipher?.open(store.prefix + key, raw) ?? raw);
  }
  #changeCipher(cipher: MMKVCipher | undefined): void {
    if (!cipher && !this.#cipher) return;
    if (this.isReadOnly) throw new Error(`MMKV instance "${this.id}" is read-only`);
    this.#readable()?.recrypt(cipher);
    this.#cipher = cipher;
  }
  get length(): number {
    return this.#readable()?.values.size ?? 0;
  }
  /** Bytes the values take, as text. */
  get size(): number {
    let size = 0;
    const store = this.#readable();
    if (store) for (const [key, value] of store.values) size += key.length + value.length;
    return size;
  }
  get byteSize(): number {
    return this.size;
  }
  get isEncrypted(): boolean {
    return this.#cipher !== undefined;
  }
  set(key: string, value: Value): void {
    this.#write(key, encode(value));
  }
  getBoolean(key: string): boolean | undefined {
    const value = this.#read(key);
    return value === "b1" ? true : value === "b0" ? false : undefined;
  }
  getString(key: string): string | undefined {
    const value = this.#read(key);
    return value?.[0] === "s" ? value.slice(1) : undefined;
  }
  getNumber(key: string): number | undefined {
    const value = this.#read(key);
    return value?.[0] === "n" ? Number(value.slice(1)) : undefined;
  }
  getBuffer(key: string): ArrayBuffer | undefined {
    return decodeStoredBuffer(this[encodedBuffer](key));
  }
  [encodedBuffer](key: string): string | undefined {
    const value = this.#read(key);
    return value?.[0] === "a" ? value : undefined;
  }
  contains(key: string): boolean {
    return this.#readable()?.values.has(key) ?? false;
  }
  /** Version 4's name for `delete`; resolves whether the key existed. */
  remove(key: string): boolean {
    const had = this.contains(key);
    if (had) this.#write(key, null);
    return had;
  }
  /** Version 3's name for `remove`. */
  delete(key: string): void {
    this.remove(key);
  }
  getAllKeys(): string[] {
    const store = this.#readable();
    return store ? [...store.values.keys()] : [];
  }
  clearAll(): void {
    for (const key of this.getAllKeys()) this.#write(key, null);
  }
  recrypt(key: string | undefined): void {
    this.#changeCipher(
      key === undefined ? undefined : new MMKVCipher(key, this.#cipher?.type ?? "AES-128"),
    );
  }
  encrypt(key: string, encryptionType: EncryptionType = "AES-128"): void {
    this.#changeCipher(new MMKVCipher(key, encryptionType));
  }
  decrypt(): void {
    this.#changeCipher(undefined);
  }
  trim(): void {}
  checkContentChanged(): void {}
  addOnValueChangedListener(onValueChanged: (key: string) => void): Listener {
    const listeners = this.#data.listeners;
    const listener = (key: string) => {
      if (this.#readable()) return onValueChanged(key);
    };
    listeners.add(listener);
    return { remove: () => void listeners.delete(listener) };
  }
  importAllFrom(other: MMKV): number {
    let count = 0;
    for (const key of other.getAllKeys()) {
      const value = other.#read(key);
      if (value !== undefined) {
        this.#write(key, value);
        count++;
      }
    }
    return count;
  }
}

/** An instance of the store `configuration.id` names, or the default one. */
export function createMMKV(configuration?: Configuration): MMKV {
  return new MMKV(configuration);
}
/** Deletes everything stored under `id`; false when nothing was. */
export function deleteMMKV(id: string): boolean {
  const store = storeFor(id);
  const had = store.values.size > 0;
  for (const key of [...store.values.keys()]) store.put(key, null);
  return had;
}
/** Whether `id` holds any data (an empty store leaves no registry entry to find). */
export function existsMMKV(id: string): boolean {
  return storeFor(id).values.size > 0;
}

let defaultInstance: MMKV | undefined;
const getDefaultMMKVInstance = () => (defaultInstance ??= createMMKV());

const sameConfiguration = (left?: Configuration, right?: Configuration) =>
  left == null || right == null
    ? left == null && right == null
    : left.id === right.id &&
      left.path === right.path &&
      left.encryptionKey === right.encryptionKey &&
      left.encryptionType === right.encryptionType &&
      left.mode === right.mode &&
      left.readOnly === right.readOnly;

/** The default shared instance, or one for `configuration` that is kept while it stays equal. */
export function useMMKV(configuration?: Configuration): MMKV {
  const instance = useRef<MMKV | undefined>(undefined);
  const last = useRef<Configuration | undefined>(undefined);
  if (configuration == null) return getDefaultMMKVInstance();
  if (instance.current == null || !sameConfiguration(last.current, configuration)) {
    last.current = configuration;
    instance.current = createMMKV(configuration);
  }
  return instance.current;
}

function createHook<T>(
  read: (instance: MMKV, key: string) => T,
  snapshot: (instance: MMKV, key: string) => () => T = (instance, key) => () => read(instance, key),
) {
  return (
    key: string,
    instance?: MMKV,
  ): [value: T, setValue: (value: T | ((current: T) => T) | undefined) => void] => {
    const mmkv = instance ?? getDefaultMMKVInstance();
    const getSnapshot = useMemo(() => snapshot(mmkv, key), [key, mmkv]);
    const value = useSyncExternalStore(
      useCallback(
        (onChange) => {
          const listener = mmkv.addOnValueChangedListener((changed) => {
            if (changed === key) onChange();
          });
          return () => listener.remove();
        },
        [key, mmkv],
      ),
      getSnapshot,
      getSnapshot,
    );
    const set = useCallback(
      (next: T | ((current: T) => T) | undefined) => {
        const resolved = typeof next === "function" ? (next as (v: T) => T)(read(mmkv, key)) : next;
        if (resolved === undefined) mmkv.remove(key);
        else if (
          typeof resolved === "number" ||
          typeof resolved === "string" ||
          typeof resolved === "boolean" ||
          resolved instanceof ArrayBuffer
        )
          mmkv.set(key, resolved);
        else throw new Error(`MMKV: Type ${typeof resolved} is not supported!`);
      },
      [key, mmkv],
    );
    return [value, set];
  };
}
export const useMMKVString = createHook((instance, key) => instance.getString(key));
export const useMMKVNumber = createHook((instance, key) => instance.getNumber(key));
export const useMMKVBoolean = createHook((instance, key) => instance.getBoolean(key));
export const useMMKVBuffer = createHook(
  (instance, key) => instance.getBuffer(key),
  (instance, key) => {
    let previous: string | undefined;
    let value: ArrayBuffer | undefined;
    return () => {
      const encoded = instance[encodedBuffer](key);
      if (encoded !== previous) {
        previous = encoded;
        value = decodeStoredBuffer(encoded);
      }
      return value;
    };
  },
);

function decodeStoredObject<T>(json: string | undefined): T | undefined {
  if (json === undefined) return undefined;
  try {
    return JSON.parse(json) as T;
  } catch {
    warnOnce(
      "mmkv-invalid-json",
      "C21_MMKV_JSON",
      "An MMKV value is not valid JSON. The object hook returns undefined and preserves the stored bytes.",
    );
    return undefined;
  }
}

/** An object kept as JSON under `key`. */
export function useMMKVObject<T>(
  key: string,
  instance?: MMKV,
): [
  value: T | undefined,
  setValue: (value: T | undefined | ((previous: T | undefined) => T | undefined)) => void,
] {
  const [json, setJson] = useMMKVString(key, instance);
  // The parsed object is stable while the stored text is.
  const parsed = useRef<{ json: string | undefined; value: T | undefined } | undefined>(undefined);
  if (!parsed.current || parsed.current.json !== json)
    parsed.current = { json, value: decodeStoredObject<T>(json) };
  const setValue = useCallback(
    (next: T | undefined | ((previous: T | undefined) => T | undefined)) => {
      if (typeof next === "function")
        setJson((current) => {
          const result = (next as (previous: T | undefined) => T | undefined)(
            decodeStoredObject<T>(current),
          );
          return result != null ? JSON.stringify(result) : undefined;
        });
      else setJson(next != null ? JSON.stringify(next) : undefined);
    },
    [setJson],
  );
  return [parsed.current.value, setValue];
}

/** Calls `listener` with the key whenever a value in the instance changes. */
export function useMMKVListener(listener: (key: string) => void, instance?: MMKV): void {
  const latest = useRef(listener);
  latest.current = listener;
  const mmkv = instance ?? getDefaultMMKVInstance();
  useEffect(() => {
    const subscription = mmkv.addOnValueChangedListener((key) => latest.current(key));
    return () => subscription.remove();
  }, [mmkv]);
}

/** Every key in the instance; updates as keys come and go. */
export function useMMKVKeys(instance?: MMKV): string[] {
  const mmkv = instance ?? getDefaultMMKVInstance();
  const [keys, setKeys] = useState(() => mmkv.getAllKeys());
  useMMKVListener((key) => {
    setKeys((current) =>
      current.includes(key) !== mmkv.contains(key) ? mmkv.getAllKeys() : current,
    );
  }, mmkv);
  return keys;
}

/** Test hook: forget the stores opened so far. */
export function resetMMKVForTests(): void {
  stores.clear();
  defaultInstance = undefined;
}
