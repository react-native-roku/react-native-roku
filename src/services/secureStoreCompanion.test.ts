import { expect, it } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { TurboModuleRegistry } from "../react-native/nativeModules";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { registerNativeModule } from "./nativeModuleRegistry";
import { RegistryStorage, type RegistryPort, type RegistrySectionPort } from "./RegistryStorage";
import * as builtIn from "./secureStore";
import { decodeUtf8, encodeUtf8, fromHex, toHex } from "./utf8";
// The Expo companion's Roku module for expo-secure-store, as the generated entry registers it.
import createExpoSecureStore from "../../packages/expo/roku/expo-secure-store/ExpoSecureStore";

// An app that moves expo-secure-store between the built-in adapter and the Expo companion,
// either way, must keep every stored value: the two write the same registry section and keys.

class Registry implements RegistryPort {
  values = new Map<string, string>();
  create(section: string): RegistrySectionPort {
    const key = (name: string) => `${section}/${name}`;
    return {
      read: (name) => this.values.get(key(name)) ?? null,
      write: (name, value) => (this.values.set(key(name), value), true),
      delete: (name) => this.values.delete(key(name)),
      exists: (name) => this.values.has(key(name)),
    };
  }
  async flush() {
    return true;
  }
}
const codec = {
  encode: async (value: string) => `fixture-cipher:${toHex(encodeUtf8(value))}`,
  decode: async (value: string) => decodeUtf8(fromHex(value.slice(15))),
};

type CompanionStore = ReturnType<typeof createExpoSecureStore>;

it("a value the built-in adapter stored is read by the companion, and the reverse", async () => {
  const registry = new Registry();
  const root = createNativeRoot(new RecordingSceneGraph(), {
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
    services: {
      storage: new RegistryStorage(registry, codec),
      randomUUID: () => "fixture-uuid",
      randomBytes: (size) => new Uint8Array(size),
    },
  });
  registerNativeModule("ExpoSecureStore", createExpoSecureStore);
  const companion = TurboModuleRegistry.getEnforcing("ExpoSecureStore") as CompanionStore;
  try {
    // Written by the adapter, read and removed by the companion.
    await builtIn.setItemAsync("session", "token-1 ✓");
    expect(await companion.getValueWithKeyAsync("session")).toBe("token-1 ✓");
    await companion.deleteValueWithKeyAsync("session");
    expect(await builtIn.getItemAsync("session")).toBeNull();

    // Written by the companion (the library calls it value first), read and removed by the adapter.
    expect(await companion.setValueWithKeyAsync("token-2", "session")).toBe(true);
    expect(await builtIn.getItemAsync("session")).toBe("token-2");
    await builtIn.deleteItemAsync("session");
    expect(await companion.getValueWithKeyAsync("session")).toBeNull();

    // An overwrite by either is what the other reads next.
    await builtIn.setItemAsync("server", "a");
    await companion.setValueWithKeyAsync("b", "server");
    expect(await builtIn.getItemAsync("server")).toBe("b");
    await builtIn.setItemAsync("server", "c");
    expect(await companion.getValueWithKeyAsync("server")).toBe("c");

    // Both used one entry per key: after the deletes only "server" is stored.
    expect([...registry.values.keys()]).toEqual([expect.stringContaining("server")]);
  } finally {
    root.unmount();
  }
});
