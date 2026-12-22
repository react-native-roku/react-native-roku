import { expect, it } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { TurboModuleRegistry } from "../react-native/nativeModules";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { registerNativeModule } from "./nativeModuleRegistry";
import { RegistryStorage, type RegistryPort, type RegistrySectionPort } from "./RegistryStorage";
import * as builtIn from "./secureStore";
import { decodeUtf8, encodeUtf8, fromHex, toHex } from "./utf8";
import type { RokuPlatform } from "./nativeModuleRegistry";

// Keep the registry layout readable to libraries using the public storage API.
function createStore(platform: RokuPlatform) {
  return platform.storage("secure");
}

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

type CompanionStore = ReturnType<typeof createStore>;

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
  registerNativeModule("ExternalStore", createStore);
  const companion = TurboModuleRegistry.getEnforcing("ExternalStore") as CompanionStore;
  try {
    // Written by the adapter, read and removed by the companion.
    await builtIn.setItemAsync("session", "token-1 ✓");
    expect(await companion.read("session")).toBe("token-1 ✓");
    await companion.write("session", null);
    expect(await builtIn.getItemAsync("session")).toBeNull();

    // Written by the companion, read and removed by the adapter.
    await companion.write("session", "token-2");
    expect(await builtIn.getItemAsync("session")).toBe("token-2");
    await builtIn.deleteItemAsync("session");
    expect(await companion.read("session")).toBeNull();

    // An overwrite by either is what the other reads next.
    await builtIn.setItemAsync("server", "a");
    await companion.write("server", "b");
    expect(await builtIn.getItemAsync("server")).toBe("b");
    await builtIn.setItemAsync("server", "c");
    expect(await companion.read("server")).toBe("c");

    // Both used one entry per key: after the deletes only "server" is stored.
    expect([...registry.values.keys()]).toEqual([expect.stringContaining("server")]);
  } finally {
    root.unmount();
  }
});
