import { describe, expect, it, vi } from "vitest";
import { RegistryStorage, type RegistryPort, type RegistrySectionPort } from "./RegistryStorage";
import { decodeUtf8, encodeUtf8, fromHex, toHex } from "./utf8";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import * as secure from "./secureStore";
import storage from "./asyncStorage";
import { createMMKV } from "./mmkv";
import { getRandomBytes, randomUUID } from "./crypto";
import { developmentWarnings } from "../host/degrade.fixture";

const warnings = developmentWarnings();
class Registry implements RegistryPort {
  buffered = new Map<string, string>();
  durable = new Map<string, string>();
  outcomes: boolean[] = [];
  flushes = 0;
  beforeFlush?: () => Promise<void>;
  create(section: string): RegistrySectionPort {
    const key = (name: string) => `${section}/${name}`;
    return {
      read: (name) => this.buffered.get(key(name)) ?? null,
      write: (name, value) => {
        this.buffered.set(key(name), value);
        return true;
      },
      delete: (name) => this.buffered.delete(key(name)),
      exists: (name) => this.buffered.has(key(name)),
    };
  }
  async flush() {
    this.flushes++;
    await this.beforeFlush?.();
    const ok = this.outcomes.shift() ?? true;
    if (ok) this.durable = new Map(this.buffered);
    return ok;
  }
}
class ListingRegistry extends Registry {
  override create(section: string): RegistrySectionPort {
    return {
      ...super.create(section),
      getKeyList: () =>
        [...this.buffered.keys()]
          .filter((name) => name.startsWith(section + "/"))
          .map((name) => name.slice(section.length + 1)),
    };
  }
}

const fixtureCodec = {
  encode: async (value: string) => `fixture-cipher:${toHex(encodeUtf8(value))}`,
  decode: async (value: string) => decodeUtf8(fromHex(value.slice(15))),
};
describe("durable Roku device storage", () => {
  it("serializes overlapping writes and does not resolve a write before its flush", async () => {
    const registry = new Registry(),
      service = new RegistryStorage(registry);
    let release!: () => void,
      settled = 0;
    registry.beforeFlush = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    const first = service.write("preferences", "one", "A").then(() => settled++);
    const second = service.write("preferences", "two", "B").then(() => settled++);
    await Promise.resolve();
    await Promise.resolve();
    expect(registry.flushes).toBe(1);
    expect(settled).toBe(0);
    expect([...registry.durable]).toEqual([]);
    expect([...registry.buffered.values()]).toEqual(["A"]);
    registry.beforeFlush = undefined;
    release();
    await Promise.all([first, second]);
    expect(settled).toBe(2);
    expect([...registry.durable.values()]).toEqual(["A", "B"]);
  });
  it("rolls a failed write back and allows later work without poisoning the queue", async () => {
    const registry = new Registry(),
      service = new RegistryStorage(registry);
    await service.write("preferences", "theme", "old");
    registry.outcomes = [false, true];
    await expect(service.write("preferences", "theme", "new")).rejects.toThrow(/C21_STORAGE_FLUSH/);
    expect(await service.read("preferences", "theme")).toBe("old");
    expect([...registry.durable.values()]).toEqual(["old"]);
    await service.write("preferences", "theme", "final");
    expect(await service.read("preferences", "theme")).toBe("final");
    await service.write("preferences", "theme", null);
    expect(await service.read("preferences", "theme")).toBeNull();
  });
  it("refuses further access after an unconfirmed rollback", async () => {
    const registry = new Registry(),
      service = new RegistryStorage(registry);
    registry.outcomes = [false, false];
    await expect(service.write("preferences", "theme", "value")).rejects.toThrow(
      /C21_STORAGE_RECOVERY/,
    );
    await expect(service.read("preferences", "theme")).rejects.toThrow(/awaits app recovery/);
  });
  it("keeps credential ciphertext separate and refuses missing encryption capabilities", async () => {
    const registry = new Registry(),
      service = new RegistryStorage(registry, fixtureCodec);
    await service.write("secure", "device", "token-🪵-Alex");
    expect([...registry.durable.keys()]).toEqual(["react-native-roku-secure/device"]);
    expect([...registry.durable.values()][0]).not.toContain("token");
    expect(await service.read("secure", "device")).toBe("token-🪵-Alex");
    const missing = new RegistryStorage(registry);
    await expect(missing.read("secure", "device")).rejects.toThrow(/encryption is unavailable/);
    await expect(missing.write("secure", "second", "secret")).rejects.toThrow(
      /encryption is unavailable/,
    );
    await missing.write("secure", "device", null);
    expect(registry.durable.size).toBe(0);
  });
  it("executes existing storage/crypto API adapters against only the mounted device port", async () => {
    const registry = new Registry(),
      service = new RegistryStorage(registry, fixtureCodec);
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 800, height: 600 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: () => 10 }),
      },
      services: {
        storage: service,
        randomUUID: () => "fixture-uuid",
        randomBytes: (size) => new Uint8Array(size).fill(7),
      },
    });
    try {
      await storage.setItem("connection", "server");
      await secure.setItemAsync("credential", "token", {
        keychainAccessible: secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
      expect(await storage.getItem("connection")).toBe("server");
      expect(await secure.getItemAsync("credential")).toBe("token");
      for (const options of [
        { keychainService: "A" },
        { keychainService: "B" },
        { keychainService: "" },
        { accessGroup: "shared" },
      ]) {
        await expect(secure.getItemAsync("credential", options)).rejects.toThrow(
          /C21_SECRET_POLICY/,
        );
        await expect(secure.setItemAsync("credential", "wrong", options)).rejects.toThrow(
          /C21_SECRET_POLICY/,
        );
        await expect(secure.deleteItemAsync("credential", options)).rejects.toThrow(
          /C21_SECRET_POLICY/,
        );
        expect(await secure.getItemAsync("credential")).toBe("token");
      }
      for (const keychainAccessible of [
        secure.WHEN_UNLOCKED,
        secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        secure.AFTER_FIRST_UNLOCK,
        secure.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
        secure.ALWAYS,
        secure.ALWAYS_THIS_DEVICE_ONLY,
        secure.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
        undefined,
      ]) {
        const options = { keychainAccessible };
        await secure.setItemAsync("ios-setting", "stored", options);
        expect(await secure.getItemAsync("ios-setting", options)).toBe("stored");
        await secure.deleteItemAsync("ios-setting", options);
        expect(await secure.getItemAsync("ios-setting")).toBeNull();
      }
      await expect(
        secure.getItemAsync("credential", { requireAuthentication: true }),
      ).rejects.toMatchObject({ code: "C21_SECRET_POLICY" });
      await expect
        .soft(secure.getItemAsync("missing", { requireAuthentication: true }))
        .resolves.toBeNull();
      await expect(
        secure.setItemAsync("credential", "changed", {
          keychainAccessible: secure.WHEN_UNLOCKED,
          requireAuthentication: true,
        }),
      ).rejects.toMatchObject({ code: "C21_SECRET_POLICY" });
      expect(await secure.getItemAsync("credential")).toBe("token");
      await expect
        .soft(secure.deleteItemAsync("credential", { requireAuthentication: true }))
        .resolves.toBeUndefined();
      expect(await secure.getItemAsync("credential")).toBeNull();
      expect(randomUUID()).toBe("fixture-uuid");
      expect(getRandomBytes(3)).toEqual(new Uint8Array([7, 7, 7]));
    } finally {
      root.unmount();
    }
    expect(() => randomUUID()).toThrow(/mounted Roku root/);
    expect(() => getRandomBytes(-1)).toThrow(/C21_RANDOM_LENGTH/);
  });
  it("rejects nullish AsyncStorage writes before deleting or partially updating durable data", async () => {
    const registry = new Registry();
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 800, height: 600 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: () => 10 }),
      },
      services: {
        storage: new RegistryStorage(registry),
        randomUUID: () => "fixture-uuid",
        randomBytes: (length) => new Uint8Array(length),
      },
    });
    try {
      await storage.setItem("connection", "server");
      const single = await storage.setItem("connection", null as never).catch((error) => error);
      expect(await storage.getItem("connection")).toBe("server");
      expect(single).toBeInstanceOf(TypeError);
      await expect(
        storage.multiSet([
          ["unrelated", "new"],
          ["connection", undefined as never],
        ]),
      ).rejects.toThrow(/removeItem/);
      expect(await storage.getItem("unrelated")).toBeNull();
      expect(await storage.getItem("connection")).toBe("server");
      expect(registry.flushes).toBe(1);
      await storage.removeItem("connection");
      expect(await storage.getItem("connection")).toBeNull();
    } finally {
      root.unmount();
    }
  });
  it("delivers AsyncStorage single-operation callbacks and preserves durable outcomes", async () => {
    const registry = new Registry();
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 800, height: 600 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: () => 10 }),
      },
      services: {
        storage: new RegistryStorage(registry),
        randomUUID: () => "fixture-uuid",
        randomBytes: (length) => new Uint8Array(length),
      },
    });
    try {
      await storage.setItem("connection", "original");
      registry.outcomes.push(false, true);
      const write = vi.fn().mockRejectedValue(new Error("write observer rejected"));
      // Exercise the callback-only entry point with no consumer of the promise.
      void storage.setItem("connection", "rejected", write);
      await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
      expect(write.mock.calls[0][0]).toMatchObject({ code: "C21_STORAGE_FLUSH" });
      const read = vi.fn().mockImplementation(() => {
        throw new Error("read observer threw");
      });
      await expect(storage.getItem("connection", read)).resolves.toBe("original");
      expect(read).toHaveBeenCalledExactlyOnceWith(undefined, "original");
      const removed = vi.fn();
      await storage.removeItem("connection", removed);
      expect(removed).toHaveBeenCalledExactlyOnceWith(undefined);
      expect(await storage.getItem("connection")).toBeNull();
      expect(warnings.count("C21_STORAGE_CALLBACK")).toBe(1);
    } finally {
      root.unmount();
    }
  });
  it("delivers AsyncStorage batch callbacks and preserves the first storage failure", async () => {
    const registry = new Registry();
    const service = new RegistryStorage(registry);
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 800, height: 600 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: () => 10 }),
      },
      services: {
        storage: service,
        randomUUID: () => "fixture-uuid",
        randomBytes: (length) => new Uint8Array(length),
      },
    });
    try {
      await storage.multiSet([["connection", "original"]]);
      const transportError = new Error("registry read failed");
      vi.spyOn(service, "read").mockRejectedValueOnce(transportError);
      const failedRead = vi.fn();
      void storage.multiGet(["connection"], failedRead);
      await vi.waitFor(() => expect(failedRead).toHaveBeenCalledExactlyOnceWith([transportError]));
      const read = vi.fn();
      await expect(storage.multiGet(["absent", "connection"], read)).resolves.toEqual([
        ["absent", null],
        ["connection", "original"],
      ]);
      expect(read).toHaveBeenCalledExactlyOnceWith(null, [
        ["absent", null],
        ["connection", "original"],
      ]);
      registry.outcomes.push(false, true);
      const write = vi.fn().mockRejectedValue(new Error("batch observer rejected"));
      const failedWrite = await storage
        .multiSet([["connection", "rejected"]], write)
        .catch((error) => error);
      expect(failedWrite).toMatchObject({ code: "C21_STORAGE_FLUSH" });
      expect(write).toHaveBeenCalledExactlyOnceWith([failedWrite]);
      expect(await storage.getItem("connection")).toBe("original");
      const removed = vi.fn();
      await storage.multiRemove(["connection"], removed);
      expect(removed).toHaveBeenCalledExactlyOnceWith(null);
      expect(await storage.getItem("connection")).toBeNull();
      expect(warnings.count("C21_STORAGE_CALLBACK")).toBe(1);
    } finally {
      root.unmount();
    }
  });
  it("preserves a stored credential through invalid set values until explicit deletion", async () => {
    const registry = new Registry();
    const service = new RegistryStorage(registry, fixtureCodec);
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 800, height: 600 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
      services: {
        storage: service,
        randomUUID: () => "fixture-uuid",
        randomBytes: (size) => new Uint8Array(size),
      },
    });
    try {
      await secure.setItemAsync("credential", "existing");
      const before = [...registry.durable];
      for (const value of [null, undefined, 42]) {
        await expect(secure.setItemAsync("credential", value as never)).rejects.toThrow(/string/);
        expect(await secure.getItemAsync("credential")).toBe("existing");
        expect([...registry.durable]).toEqual(before);
      }
      expect(registry.flushes).toBe(1);
      await secure.deleteItemAsync("credential");
      expect(await secure.getItemAsync("credential")).toBeNull();
      expect(registry.durable.size).toBe(0);
    } finally {
      root.unmount();
    }
  });
  it("matches standard UTF-8 encoding, round-trips Unicode, and rejects corrupt encodings", () => {
    const samples = ["", "ASCII", "Crème brûlée", "日本語", "👩🏽‍💻", "a\ud800b"];
    let seed = 123;
    for (let sample = 0; sample < 500; sample++) {
      let value = "";
      for (let index = 0; index < 24; index++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        value += String.fromCharCode(seed & 0xffff);
      }
      samples.push(value);
    }
    for (const value of samples) {
      const bytes = new TextEncoder().encode(value);
      expect(encodeUtf8(value)).toEqual(bytes);
      expect(decodeUtf8(bytes)).toBe(new TextDecoder().decode(bytes));
    }
    for (const bytes of [
      [0xc0, 0x80],
      [0xed, 0xa0, 0x80],
      [0xf4, 0x90, 0x80, 0x80],
      [0xe2, 0x82],
    ])
      expect(() => decodeUtf8(new Uint8Array(bytes))).toThrow(/Invalid UTF-8/);
    expect(() => fromHex("f")).toThrow(/encoding/);
    expect(() => fromHex("gg")).toThrow(/encoding/);
  });
});

describe("synchronous registry access", () => {
  it("reads and writes plain sections at once, and confirms durability with one flush", async () => {
    const registry = new ListingRegistry();
    const service = new RegistryStorage(registry);
    const first = service.sync.write("plain", "a", "1");
    const second = service.sync.write("plain", "b", "2");
    expect(service.sync.read("plain", "a")).toBe("1");
    expect(service.sync.keys("plain").sort()).toEqual(["a", "b"]);
    expect(registry.durable.size).toBe(0);
    await Promise.all([first, second]);
    expect(registry.durable.size).toBe(2);
    expect(registry.flushes).toBe(1);
    await service.sync.write("plain", "a", null);
    expect(service.sync.read("plain", "a")).toBeNull();
    // The asynchronous path sees the same data.
    expect(await service.read("plain", "b")).toBe("2");
  });

  it("refuses credentials, reports a failed flush, and listing needs a registry that can list", async () => {
    const registry = new Registry();
    const service = new RegistryStorage(registry);
    expect(() => service.sync.read("secure", "token")).toThrow(/C21_SECRET_STORAGE/);
    expect(() => service.sync.keys("plain")).toThrow(/C21_STORAGE_HOST/);
    registry.outcomes.push(false);
    await expect(service.sync.write("plain", "a", "1")).rejects.toThrow(/C21_STORAGE_FLUSH/);
  });
});

function asyncStorageFixture() {
  const registry = new ListingRegistry();
  const service = new RegistryStorage(registry, fixtureCodec);
  const root = createNativeRoot(new RecordingSceneGraph(), {
    viewport: { width: 800, height: 600 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: () => 10 }),
    },
    services: {
      storage: service,
      randomUUID: () => "fixture-uuid",
      randomBytes: (length) => new Uint8Array(length),
    },
  });
  return { registry, service, root };
}

it("lists and clears AsyncStorage keys while preserving the other registry sections", async () => {
  const { registry, service, root } = asyncStorageFixture();
  try {
    const mmkv = createMMKV({ id: "async-storage-clear" });
    mmkv.set("shared", "MMKV value");
    await secure.setItemAsync("shared", "SecureStore value");
    await service.credentials.update("rnr-fixture", () => "rnr adapter state");
    await service.write("preferences", "legacy", "an existing AsyncStorage value");
    await storage.setItem("shared", "AsyncStorage value");

    const list = vi.fn();
    expect((await storage.getAllKeys(list)).sort()).toEqual(["legacy", "shared"]);
    expect(list).toHaveBeenCalledExactlyOnceWith(
      undefined,
      expect.arrayContaining(["legacy", "shared"]),
    );

    const cleared = vi.fn();
    await storage.clear(cleared);
    expect(cleared).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(await storage.getAllKeys()).toEqual([]);
    expect(await storage.getItem("legacy")).toBeNull();
    expect(await storage.getItem("shared")).toBeNull();
    expect(await secure.getItemAsync("shared")).toBe("SecureStore value");
    expect(await service.credentials.read("rnr-fixture")).toBe("rnr adapter state");
    expect(registry.durable.get("react-native-roku-mmkv/19:async-storage-clear|shared")).toBe(
      "sMMKV value",
    );
  } finally {
    root.unmount();
  }
});

it("merges nested JSON, replaces arrays and serializes writes to the same key", async () => {
  const { root } = asyncStorageFixture();
  try {
    const callback = vi.fn();
    await storage.setItem("profile", JSON.stringify({ nested: { kept: true }, list: [1, 2] }));
    await Promise.all([
      storage.mergeItem("profile", JSON.stringify({ nested: { first: 1 } }), callback),
      storage.mergeItem("profile", JSON.stringify({ nested: { second: 2 }, list: [3] })),
    ]);
    expect(callback).toHaveBeenCalledExactlyOnceWith(undefined);

    const batch = vi.fn();
    await storage.multiMerge(
      [
        ["profile", JSON.stringify({ nested: { first: 3 } })],
        ["profile", JSON.stringify({ nested: { third: 4 } })],
        ["new", JSON.stringify({ value: false })],
      ],
      batch,
    );
    expect(batch).toHaveBeenCalledExactlyOnceWith(null);
    expect(JSON.parse((await storage.getItem("profile"))!)).toEqual({
      nested: { kept: true, first: 3, second: 2, third: 4 },
      list: [3],
    });
    expect(await storage.getItem("new")).toBe('{"value":false}');
  } finally {
    root.unmount();
  }
});

it("rejects invalid merge data and reports a failed durable write", async () => {
  const { registry, root } = asyncStorageFixture();
  try {
    await storage.setItem("profile", '{"existing":true}');
    const invalid = vi.fn();
    await expect(
      storage.multiMerge(
        [
          ["profile", '{"partial":true}'],
          ["new", "{"],
        ],
        invalid,
      ),
    ).rejects.toThrow(SyntaxError);
    expect(invalid).toHaveBeenCalledExactlyOnceWith([expect.any(SyntaxError)]);
    expect(await storage.getItem("profile")).toBe('{"existing":true}');
    expect(await storage.getItem("new")).toBeNull();

    registry.outcomes.push(false, true);
    await expect(storage.mergeItem("profile", '{"changed":true}')).rejects.toThrow(
      /C21_STORAGE_FLUSH/,
    );
    expect(await storage.getItem("profile")).toBe('{"existing":true}');
  } finally {
    root.unmount();
  }
});
