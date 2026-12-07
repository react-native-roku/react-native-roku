import type { DeviceServices, TextEntryPort } from "../services/DeviceServices";
import { RokuHostError } from "../scene/sceneGraph.types";

/** The part of `sessionStorage` or `localStorage` that the preview uses. */
export interface PreviewStorageBackend {
  readonly length?: number;
  key?(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PreviewDeviceServicesOptions {
  /** Preview-owned storage; never the page's own credentials. */
  readonly storage: PreviewStorageBackend;
  /** Namespaces every key, for example `my-app-preview/v1:fixtures:`. */
  readonly prefix: string;
  readonly textEntry?: TextEntryPort;
  /** Defaults to the browser's `crypto`. */
  readonly random?: {
    uuid(): string;
    bytes(length: number): Uint8Array;
  };
  /** Device facts the preview reports in place of a probe. Explicit fixtures, never a guess. */
  readonly facts?: Readonly<Record<string, unknown>>;
}

const defaultFacts = Object.freeze({
  schema: "react-native-roku-device-facts/v1",
  model: "browser-host-fixture",
  firmware: "fixture",
  videoMode: "1080p",
  video: { "h264-4.1": { result: true } },
  audio: { aac: { result: true } },
});

/**
 * The device services a browser preview supplies: storage in the page's session
 * storage, random values from the browser, text entry from the preview's
 * keyboard, and fixed device facts. Nothing here reads a device or reaches a
 * server, so a preview never claims Roku behavior it did not observe.
 */
export function createPreviewDeviceServices(options: PreviewDeviceServicesOptions): DeviceServices {
  const key = (section: string, name: string) => `${options.prefix}${section}:${name}`;
  const random = options.random ?? {
    uuid: () => globalThis.crypto.randomUUID(),
    bytes: (length: number) => globalThis.crypto.getRandomValues(new Uint8Array(length)),
  };
  const facts = options.facts ?? defaultFacts;
  return {
    ...(options.textEntry ? { textEntry: options.textEntry } : {}),
    storage: {
      async keys(section) {
        const storage = options.storage;
        if (!storage.key || storage.length === undefined)
          throw new RokuHostError("C21_STORAGE_HOST", "Preview storage cannot list keys");
        const prefix = key(section, "");
        const names: string[] = [];
        for (let index = 0; index < storage.length; index++) {
          const name = storage.key(index);
          if (name?.startsWith(prefix)) names.push(name.slice(prefix.length));
        }
        return names;
      },
      async read(section, name) {
        return options.storage.getItem(key(section, name));
      },
      async write(section, name, value) {
        if (value == null) options.storage.removeItem(key(section, name));
        else options.storage.setItem(key(section, name), value);
      },
    },
    randomUUID: () => random.uuid(),
    randomBytes: (length) => random.bytes(length),
    nativeCapabilities: {
      async probe() {
        return facts;
      },
      addListener() {
        return { remove() {} };
      },
    },
  };
}
