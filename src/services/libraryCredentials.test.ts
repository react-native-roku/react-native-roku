import { afterEach, describe, expect, it, vi } from "vitest";
import encryptedStorageFactory from "../../legacy/builtInModules/RNEncryptedStorage";
import keychainFactory from "../../legacy/builtInModules/RNKeychainManager";
import { bindNativeEnvironment, NativeModules } from "../react-native/environment";
import { TurboModuleRegistry } from "../react-native/nativeModules";
import { registerNativeModule } from "./nativeModuleRegistry";
import { RegistryStorage } from "./RegistryStorage";
import EncryptedStorage from "./reactNativeEncryptedStorage";
import type { encryptedStorageModule, keychainModule } from "./libraryCredentials";

const releases: (() => void)[] = [];
afterEach(() => {
  for (const release of releases.splice(0).reverse()) release();
});

function fixture() {
  const sections = new Map<string, Map<string, string>>();
  const registry = {
    create(section: string) {
      const items = sections.get(section) ?? new Map<string, string>();
      sections.set(section, items);
      return {
        exists: (key: string) => items.has(key),
        read: (key: string) => items.get(key) ?? null,
        write: (key: string, value: string) => !!items.set(key, value),
        delete: (key: string) => items.delete(key),
      };
    },
    flush: vi.fn().mockResolvedValue(true),
  };
  const codec = {
    encode: vi.fn(async (value: string) => "sealed:" + Buffer.from(value).toString("base64")),
    decode: vi.fn(async (value: string) => Buffer.from(value.slice(7), "base64").toString()),
  };
  const storage = new RegistryStorage(registry, codec, "fixture");
  releases.push(
    bindNativeEnvironment({
      viewport: { width: 800, height: 600 },
      services: { storage, randomUUID: () => "", randomBytes: (length) => new Uint8Array(length) },
    }),
  );
  return { sections, registry, codec, storage };
}

// The build registers these when react-native-encrypted-storage and react-native-keychain are installed.
registerNativeModule("RNEncryptedStorage", encryptedStorageFactory);
registerNativeModule("RNKeychainManager", keychainFactory);
const encrypted = (NativeModules as Record<string, unknown>)
  .RNEncryptedStorage as typeof encryptedStorageModule;
const keychain = TurboModuleRegistry.getEnforcing("RNKeychainManager") as typeof keychainModule;

describe("third-party secure storage", () => {
  it("preserves concurrent writes and clears only the encrypted-storage namespace", async () => {
    const { sections, storage, codec } = fixture();
    await Promise.all([
      encrypted.setItem("__proto__", "secret-a"),
      encrypted.setItem("session", ""),
      keychain.setGenericPasswordForOptions({ service: "session" }, "user", "secret-b"),
      storage.write("secure", "session", "secret-c"),
    ]);
    expect(await encrypted.getItem("__proto__")).toBe("secret-a");
    expect(await encrypted.getItem("session")).toBe("");
    expect(await keychain.getGenericPasswordForOptions({ service: "session" })).toMatchObject({
      service: "session",
      username: "user",
      password: "secret-b",
    });
    const privateSection = sections.get("fixture-secure.library")!;
    expect(privateSection.size).toBe(2);
    expect([...privateSection.values()].every((value) => value.startsWith("sealed:"))).toBe(true);
    expect(codec.encode).toHaveBeenCalledTimes(4);
    expect(() => storage.sync.read("secure.library", "react-native-encrypted-storage")).toThrow(
      "C21_STORAGE_SECTION",
    );
    await encrypted.clear();
    expect(await encrypted.getItem("__proto__")).toBeNull();
    expect(await encrypted.getItem("session")).toBeNull();
    expect(await storage.read("secure", "session")).toBe("secret-c");
    expect(await keychain.hasGenericPasswordForOptions({ service: "session" })).toBe(true);
  });

  it("isolates Keychain services and servers and rejects unavailable security policies", async () => {
    const { codec } = fixture();
    await keychain.setGenericPasswordForOptions({ service: "same" }, "generic", "g");
    await keychain.setInternetCredentialsForServer("same", "internet", "i");
    expect(await keychain.getAllGenericPasswordServices()).toEqual(["same"]);
    expect(await keychain.getAllInternetCredentialServers()).toEqual(["same"]);
    expect(await keychain.getInternetCredentialsForServer("same")).toMatchObject({
      server: "same",
      username: "internet",
      password: "i",
    });
    for (const policy of [
      { accessControl: "DevicePasscode" },
      { cloudSync: true },
      { accessGroup: "another-app" },
      { accessible: "AccessibleWhenUnlocked" },
      { securityLevel: "SECURE_HARDWARE" },
      { storage: "KeystoreAESGCM" },
    ]) {
      await expect(keychain.setGenericPasswordForOptions(policy, "user", "secret")).rejects.toThrow(
        "C21_SECRET_POLICY",
      );
    }
    expect(codec.encode).toHaveBeenCalledTimes(2);
    await expect(
      keychain.getGenericPasswordForOptions({ accessControl: "BiometryAny" }),
    ).rejects.toThrow("C21_SECRET_POLICY");
    expect(await keychain.getSecurityLevel()).toBeNull();
    expect(await keychain.isPasscodeAuthAvailable()).toBe(false);
    expect(await keychain.resetInternetCredentialsForOptions({ server: "same" })).toBe(true);
    expect(await keychain.getInternetCredentialsForServer("same")).toBe(false);
    expect(await keychain.hasGenericPasswordForOptions({ service: "same" })).toBe(true);
  });

  it("rejects an unconfirmed write and keeps the prior encrypted document", async () => {
    const { registry } = fixture();
    await encrypted.setItem("session", "first");
    registry.flush.mockResolvedValueOnce(false);
    await expect(encrypted.setItem("session", "second")).rejects.toThrow("C21_STORAGE_FLUSH");
    expect(await encrypted.getItem("session")).toBe("first");
    await encrypted.removeItem("session");
    expect(await encrypted.getItem("session")).toBeNull();
  });
});

it("keeps the public encrypted-storage promise and legacy callback contracts", async () => {
  const { registry } = fixture();
  const written = vi.fn();
  expect(EncryptedStorage.setItem("session", "one", written)).toBeUndefined();
  await expect.poll(() => written.mock.lastCall).toEqual([undefined]);
  await expect(EncryptedStorage.getItem("session")).resolves.toBe("one");

  const observed = vi.fn();
  expect(EncryptedStorage.getItem("session", observed)).toBeUndefined();
  await expect.poll(() => observed.mock.lastCall).toEqual(["one"]);

  registry.flush.mockResolvedValueOnce(false);
  const failure = vi.fn();
  expect(EncryptedStorage.setItem("session", "two", failure)).toBeUndefined();
  await expect.poll(() => failure.mock.lastCall?.[0]?.message).toContain("C21_STORAGE_FLUSH");
  await expect(EncryptedStorage.getItem("session")).resolves.toBe("one");
  await EncryptedStorage.removeItem("session");
  await expect(EncryptedStorage.getItem("session")).resolves.toBeNull();
  await EncryptedStorage.setItem("final", "three");
  await EncryptedStorage.clear();
  await expect(EncryptedStorage.getItem("final")).resolves.toBeNull();
});
