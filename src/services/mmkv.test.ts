import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { RegistryStorage, type RegistryPort, type RegistrySectionPort } from "./RegistryStorage";
import { resetDevWarnings } from "../host/degrade";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 8 }),
};

/** A registry that keeps what is written in `buffered` and what a flush confirmed in `durable`. */
class Registry implements RegistryPort {
  buffered = new Map<string, string>();
  durable = new Map<string, string>();
  flushOutcomes: boolean[] = [];
  refuse = new Set<string>();
  flushes = 0;
  create(section: string): RegistrySectionPort {
    const key = (name: string) => `${section}/${name}`;
    return {
      getKeyList: () =>
        [...this.buffered.keys()]
          .filter((name) => name.startsWith(section + "/"))
          .map((name) => name.slice(section.length + 1)),
      read: (name) => this.buffered.get(key(name)) ?? null,
      write: (name, value) => {
        if (this.refuse.has(name)) return false;
        this.buffered.set(key(name), value);
        return true;
      },
      delete: (name) => this.buffered.delete(key(name)),
      exists: (name) => this.buffered.has(key(name)),
    };
  }
  async flush() {
    this.flushes++;
    const ok = this.flushOutcomes.shift() ?? true;
    if (ok) this.durable = new Map(this.buffered);
    return ok;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  resetDevWarnings();
});

async function mount(
  registry = new Registry(),
  options: { sync?: boolean; randomBytes?: (length: number) => Uint8Array } = {},
) {
  vi.resetModules();
  const { createNativeRoot } = await import("../react-native/createNativeRoot");
  const storage = new RegistryStorage(registry);
  const root = createNativeRoot(new RecordingSceneGraph(), {
    viewport: { width: 640, height: 360 },
    text,
    services: {
      storage:
        options.sync === false
          ? { read: storage.read.bind(storage), write: storage.write.bind(storage) }
          : storage,
      randomUUID: () => "fixture-uuid",
      randomBytes: options.randomBytes ?? ((length) => new Uint8Array(length)),
    },
  });
  const mmkv = await import("./mmkv");
  return { root, registry, mmkv };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("react-native-mmkv on the Roku registry", () => {
  it("stores strings, numbers, booleans and buffers synchronously and keeps their types apart", async () => {
    const { root, mmkv, registry } = await mount();
    const storage = new mmkv.MMKV();
    storage.set("name", "Marc");
    storage.set("count", 42.5);
    storage.set("on", false);
    storage.set("empty", "");
    storage.set("buffer", new Uint8Array([1, 2, 255]).buffer);
    expect(storage.getString("name")).toBe("Marc");
    expect(storage.getNumber("count")).toBe(42.5);
    expect(storage.getBoolean("on")).toBe(false);
    expect(storage.getString("empty")).toBe("");
    expect([...new Uint8Array(storage.getBuffer("buffer")!)]).toEqual([1, 2, 255]);
    // A key read as another type is absent, not coerced.
    expect(storage.getNumber("name")).toBeUndefined();
    expect(storage.getString("count")).toBeUndefined();
    expect(storage.getBoolean("count")).toBeUndefined();
    expect(storage.getString("missing")).toBeUndefined();
    expect(storage.contains("name")).toBe(true);
    expect(storage.contains("missing")).toBe(false);
    expect(storage.getAllKeys().sort()).toEqual(["buffer", "count", "empty", "name", "on"]);
    expect(storage.length).toBe(5);
    expect(storage.isEncrypted).toBe(false);
    expect(() => storage.set("bad", { a: 1 } as never)).toThrow(/not supported/);
    await settle();
    expect(registry.durable.size).toBe(5);
    root.unmount();
  });

  it("removes, deletes and clears, with the version 3 and version 4 names", async () => {
    const { root, mmkv, registry } = await mount();
    const storage = mmkv.createMMKV({ id: "user" });
    storage.set("a", "1");
    storage.set("b", "2");
    storage.set("c", "3");
    expect(storage.remove("a")).toBe(true);
    expect(storage.remove("a")).toBe(false);
    storage.delete("b");
    expect(storage.getAllKeys()).toEqual(["c"]);
    storage.clearAll();
    expect(storage.getAllKeys()).toEqual([]);
    expect(storage.length).toBe(0);
    await settle();
    expect(registry.durable.size).toBe(0);
    root.unmount();
  });

  it("persists across a restart and keeps instances apart, sharing one id", async () => {
    const registry = new Registry();
    const first = await mount(registry);
    const a = new first.mmkv.MMKV({ id: "a" });
    const ab = new first.mmkv.MMKV({ id: "ab" });
    a.set("k", "from a");
    ab.set("k", "from ab");
    new first.mmkv.MMKV({ id: "a" }).set("shared", "yes");
    expect(a.getString("shared")).toBe("yes");
    expect(ab.getString("shared")).toBeUndefined();
    await settle();
    first.root.unmount();
    const second = await mount(registry);
    const again = new second.mmkv.MMKV({ id: "a" });
    expect(again.getString("k")).toBe("from a");
    expect(again.getAllKeys().sort()).toEqual(["k", "shared"]);
    expect(new second.mmkv.MMKV({ id: "ab" }).getString("k")).toBe("from ab");
    expect(second.mmkv.existsMMKV("a")).toBe(true);
    expect(second.mmkv.existsMMKV("other")).toBe(false);
    expect(second.mmkv.deleteMMKV("a")).toBe(true);
    expect(again.getAllKeys()).toEqual([]);
    expect(second.mmkv.deleteMMKV("a")).toBe(false);
    second.root.unmount();
  });

  it("coalesces writes into one flush", async () => {
    const { root, mmkv, registry } = await mount();
    const storage = new mmkv.MMKV();
    for (let index = 0; index < 20; index++) storage.set(`k${index}`, "v");
    await settle();
    expect(registry.flushes).toBeLessThanOrEqual(2);
    expect(registry.durable.size).toBe(20);
    root.unmount();
  });

  it("imports typed values between paths without moving or rewriting the original store", async () => {
    const { root, mmkv } = await mount();
    try {
      const from = mmkv.createMMKV({ id: "settings", path: "profile-1" });
      const to = mmkv.createMMKV({ id: "settings", path: "profile-2", encryptionKey: "fixture" });
      from.set("subtitles", true);
      from.set("size", 24);
      from.set("color", "white");
      from.set("palette", new Uint8Array([255, 32, 0]).buffer);
      to.set("size", 18);
      to.set("other", "kept");
      expect(to.importAllFrom(from)).toBe(4);
      expect(to.isEncrypted).toBe(true);
      expect(to.getBoolean("subtitles")).toBe(true);
      expect(to.getNumber("size")).toBe(24);
      expect(to.getString("color")).toBe("white");
      expect([...new Uint8Array(to.getBuffer("palette")!)]).toEqual([255, 32, 0]);
      expect(to.getString("other")).toBe("kept");
      expect(to.length).toBe(5);
      expect(to.byteSize).toBeGreaterThan(from.byteSize);
      expect(from.getString("other")).toBeUndefined();
      expect(from.isEncrypted).toBe(false);
      expect(from.length).toBe(4);
      to.decrypt();
      expect(to.isEncrypted).toBe(false);
      expect(to.getNumber("size")).toBe(24);
      expect(from.getNumber("size")).toBe(24);
      await settle();
    } finally {
      root.unmount();
    }
  });

  it("notifies listeners and drives the hooks", async () => {
    const { root, mmkv } = await mount();
    const storage = new mmkv.MMKV();
    const seen: string[] = [];
    const subscription = storage.addOnValueChangedListener((key) => seen.push(key));
    storage.set("x", 1);
    storage.remove("x");
    subscription.remove();
    storage.set("x", 2);
    expect(seen).toEqual(["x", "x"]);

    const { Text } = await import("../react-native/primitives");
    let setter!: (value: string | undefined) => void;
    const rendered: (string | undefined)[] = [];
    let objectSetter!: (value: { n: number } | ((p?: { n: number }) => { n: number })) => void;
    const objects: ({ n: number } | undefined)[] = [];
    function Screen() {
      const [value, set] = mmkv.useMMKVString("hook", storage);
      const [object, setObject] = mmkv.useMMKVObject<{ n: number }>("object", storage);
      const [n] = mmkv.useMMKVNumber("x", storage);
      setter = set;
      objectSetter = setObject as never;
      rendered.push(value);
      objects.push(object);
      return createElement(Text, {}, `${value} ${n}`);
    }
    root.render(createElement(Screen));
    await root.whenCommitted();
    expect(rendered.at(-1)).toBeUndefined();
    setter("one");
    await root.whenCommitted();
    expect(rendered.at(-1)).toBe("one");
    setter(undefined);
    await root.whenCommitted();
    expect(rendered.at(-1)).toBeUndefined();
    objectSetter({ n: 1 });
    await root.whenCommitted();
    expect(objects.at(-1)).toEqual({ n: 1 });
    const last = objects.at(-1);
    storage.set("unrelated", "x");
    await root.whenCommitted();
    expect(objects.at(-1)).toBe(last);
    objectSetter((previous) => ({ n: (previous?.n ?? 0) + 1 }));
    await root.whenCommitted();
    expect(objects.at(-1)).toEqual({ n: 2 });
    expect(storage.getString("object")).toBe('{"n":2}');
    root.unmount();
  });

  it("blocks later writes when the registry rejects its flush without a reason", async () => {
    const { root, mmkv, registry } = await mount();
    const flush = vi.spyOn(registry, "flush").mockRejectedValueOnce(undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const storage = mmkv.createMMKV({ id: "flush-fault" });
    try {
      storage.set("first", "unconfirmed");
      storage.set("coalesced", "shares the first flush");
      await settle();
      expect(error).toHaveBeenCalledTimes(1);
      expect(registry.durable.size).toBe(0);
      expect(() => storage.set("second", "new")).toThrow(/C21_MMKV_PERSIST/);
      expect(storage.getString("second")).toBeUndefined();
      expect(flush).toHaveBeenCalledTimes(1);
    } finally {
      root.unmount();
    }
  });

  it("throws where data would be lost: a refused write, a failed flush, a read-only instance, a host without a synchronous registry", async () => {
    const registry = new Registry();
    const { root, mmkv } = await mount(registry);
    const storage = new mmkv.MMKV({ id: "limits" });
    storage.set("kept", "yes");
    registry.refuse.add("6:limits|big");
    expect(() => storage.set("big", "x")).toThrow(/refused the write/);
    // The refused value was not half-applied.
    expect(storage.contains("big")).toBe(false);
    expect(storage.getString("kept")).toBe("yes");
    await settle();

    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    registry.flushOutcomes.push(false);
    storage.set("lost", "maybe");
    await settle();
    expect(error).toHaveBeenCalledWith("C21_MMKV_PERSIST", expect.any(String), expect.anything());
    expect(() => storage.set("after", "x")).toThrow(/C21_MMKV_PERSIST/);
    // Reads still answer from what is held.
    expect(storage.getString("lost")).toBe("maybe");
    root.unmount();

    const readOnly = await mount();
    expect(() => new readOnly.mmkv.MMKV({ readOnly: true }).set("a", "b")).toThrow(/read-only/);
    readOnly.root.unmount();

    const plain = await mount(new Registry(), { sync: false });
    expect(() => new plain.mmkv.MMKV().getString("a")).toThrow(/C21_MMKV_STORAGE/);
    plain.root.unmount();
  });

  it("refuses an invalid key or a missing nonce without changing the legacy store", async () => {
    const { root, mmkv, registry } = await mount(new Registry(), {
      randomBytes: () => new Uint8Array(0),
    });
    try {
      expect(() => mmkv.createMMKV({ encryptionKey: "" })).toThrow(/C21_MMKV_ENCRYPTION/);
      const storage = new mmkv.MMKV();
      storage.set("plain", "kept");
      const before = [...registry.buffered];
      expect(() => storage.encrypt("fixture")).toThrow(/C21_MMKV_ENCRYPTION/);
      expect(storage.isEncrypted).toBe(false);
      expect(storage.getString("plain")).toBe("kept");
      expect([...registry.buffered]).toEqual(before);
    } finally {
      root.unmount();
    }
  });
});

it("keeps accepted registry writes and notifies later listeners after callback failure", async () => {
  const { root, mmkv, registry } = await mount();
  vi.stubGlobal("__DEV__", true);
  const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
  const storage = new mmkv.MMKV({ id: "listeners" });
  const delivered = vi.fn();
  storage.addOnValueChangedListener(() => {
    throw Error("storage listener threw");
  });
  storage.addOnValueChangedListener(async () => {
    throw Error("storage listener rejected");
  });
  storage.addOnValueChangedListener(delivered);
  try {
    expect(() => storage.set("one", "first")).not.toThrow();
    expect(() => storage.set("two", "second")).not.toThrow();
    await settle();
    expect(storage.getString("two")).toBe("second");
    expect(registry.durable.size).toBe(2);
    expect(delivered.mock.calls).toEqual([["one"], ["two"]]);
    expect(warnings.mock.calls.filter((call) => call[0] === "C21_MMKV_LISTENER")).toHaveLength(1);
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
  }
});

it("renders an absent object for invalid persisted JSON and replaces it only on an explicit write", async () => {
  const { root, mmkv, registry } = await mount();
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const storage = new mmkv.MMKV({ id: "decode" });
  const invalid = "{invalid";
  storage.set("object", invalid);
  await settle();
  const { Text } = await import("../react-native/primitives");
  let update!: (set: (old?: { visits: number }) => { visits: number }) => void;
  const rendered: unknown[] = [];
  function Screen() {
    const [object, setObject] = mmkv.useMMKVObject<{ visits: number }>("object", storage);
    update = setObject;
    rendered.push(object);
    return createElement(Text, {}, String(object?.visits ?? 0));
  }
  try {
    root.render(createElement(Screen));
    await root.whenCommitted();
    expect(rendered).toEqual([undefined]);
    expect(storage.getString("object")).toBe(invalid);
    expect(registry.flushes).toBe(1);
    const replace = vi.fn((old?: { visits: number }) => ({ visits: (old?.visits ?? 0) + 1 }));
    update(replace);
    await root.whenCommitted();
    await settle();
    expect(replace).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(storage.getString("object")).toBe('{"visits":1}');
    expect(rendered.at(-1)).toEqual({ visits: 1 });
    expect(warn.mock.calls.filter((call) => call[0] === "C21_MMKV_JSON")).toHaveLength(1);
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
  }
});

it("keeps a screen mounted when a persisted MMKV buffer is malformed", async () => {
  const registry = new Registry();
  const id = "decode-buffer";
  const path = `react-native-roku-mmkv/${id.length}:${id}|bytes`;
  registry.buffered.set(path, "a!!!?");
  registry.durable.set(path, "a!!!?");
  const { root, mmkv } = await mount(registry);
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const storage = new mmkv.MMKV({ id });
  const rendered: Array<ArrayBuffer | undefined> = [];
  function Screen() {
    const [value] = mmkv.useMMKVBuffer("bytes", storage);
    rendered.push(value);
    return null;
  }
  try {
    root.render(createElement(Screen));
    await root.whenCommitted();
    expect(rendered).toEqual([undefined]);
    expect(storage.getBuffer("bytes")).toBeUndefined();
    expect(registry.durable.get(path)).toBe("a!!!?");
    expect(registry.flushes).toBe(0);
    root.render(null);
    await root.whenCommitted();
    storage.set("bytes", new Uint8Array([1, 2, 255]).buffer);
    await root.whenCommitted();
    await settle();
    expect([...new Uint8Array(storage.getBuffer("bytes")!)]).toEqual([1, 2, 255]);
    expect(registry.durable.get(path)).toBe("aAQL/");
    expect(warn.mock.calls.filter((call) => call[0] === "C21_MMKV_BUFFER")).toHaveLength(1);
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
  }
});

it("reads stable buffer snapshots across commits and publishes a replacement after a write", async () => {
  const { root, mmkv } = await mount();
  const storage = new mmkv.MMKV({ id: "buffer-snapshot" });
  const snapshots: Array<ArrayBuffer | undefined> = [];
  function Screen({ revision }: { revision: number }) {
    const [value] = mmkv.useMMKVBuffer("bytes", storage);
    snapshots[revision] = value;
    return null;
  }
  try {
    storage.set("bytes", new Uint8Array([1, 2]).buffer);
    await settle();
    root.render(createElement(Screen, { revision: 0 }));
    await root.whenCommitted();
    expect([...new Uint8Array(snapshots[0]!)]).toEqual([1, 2]);
    root.render(createElement(Screen, { revision: 1 }));
    await root.whenCommitted();
    expect(snapshots[1]).toBe(snapshots[0]);
    const copied = new Uint8Array(storage.getBuffer("bytes")!);
    copied[0] = 99;
    expect([...new Uint8Array(snapshots[1]!)]).toEqual([1, 2]);
    storage.set("bytes", new Uint8Array([3, 4]).buffer);
    await root.whenCommitted();
    expect(snapshots[1]).not.toBe(snapshots[0]);
    expect([...new Uint8Array(snapshots[1]!)]).toEqual([3, 4]);
  } finally {
    root.unmount();
  }
});

it("opens legacy data synchronously and encrypts a value on its next write", async () => {
  const registry = new Registry();
  const physical = "react-native-roku-mmkv/6:legacy|prefs";
  registry.buffered.set(physical, "soriginal");
  await registry.flush();

  let iv = 0;
  const randomBytes = vi.fn((length: number) => new Uint8Array(length).fill(++iv));
  const { root, mmkv } = await mount(registry, { randomBytes });
  try {
    const storage = mmkv.createMMKV({ id: "legacy", encryptionKey: "fixture" });
    expect(storage.isEncrypted).toBe(true);
    expect(storage.getString("prefs")).toBe("original");
    expect(registry.buffered.get(physical)).toBe("soriginal");
    storage.set("prefs", "sensitive fixture value");
    const first = registry.buffered.get(physical)!;
    expect(first).not.toContain("sensitive fixture value");
    storage.set("prefs", "sensitive fixture value");
    expect(registry.buffered.get(physical)).not.toBe(first);
    expect(randomBytes).toHaveBeenCalledTimes(2);
    expect(storage.getString("prefs")).toBe("sensitive fixture value");
    await settle();
    expect(registry.buffered.get(physical)).toBe(registry.durable.get(physical));
  } finally {
    root.unmount();
  }

  const reopened = await mount(registry);
  try {
    expect(
      reopened.mmkv.createMMKV({ id: "legacy", encryptionKey: "wrong-fixture" }).getString("prefs"),
    ).toBeUndefined();
    expect(reopened.mmkv.createMMKV({ id: "legacy" }).getString("prefs")).toBeUndefined();
    expect(
      reopened.mmkv.createMMKV({ id: "legacy", encryptionKey: "fixture" }).getString("prefs"),
    ).toBe("sensitive fixture value");
  } finally {
    reopened.root.unmount();
  }
});

it.each(["wrong-fixture", undefined])(
  "preserves encrypted storage on every mutation with key %s",
  async (encryptionKey) => {
    const registry = new Registry();
    const originalKey = "original-fixture";
    let nonce = 0;
    const options = { randomBytes: (length: number) => new Uint8Array(length).fill(++nonce) };
    const initial = await mount(registry, options);
    try {
      const original = initial.mmkv.createMMKV({ encryptionKey: originalKey });
      original.set("counter", 3);
      original.set("secret", "fixture only");
      await settle();
    } finally {
      initial.root.unmount();
    }
    const before = new Map(registry.durable);
    const opened = await mount(registry, options);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const storage = opened.mmkv.createMMKV({ encryptionKey });
      expect(storage.getString("secret")).toBeUndefined();
      expect(storage.getNumber("counter")).toBeUndefined();
      expect(storage.contains("counter")).toBe(false);
      expect(storage.length).toBe(0);
      expect(storage.getAllKeys()).toEqual([]);
      expect(warn.mock.calls.filter(([code]) => code === "C21_MMKV_ENCRYPTION")).toHaveLength(1);
      expect(registry.buffered).toEqual(before);

      const original = opened.mmkv.createMMKV({ encryptionKey: originalKey });
      expect(original.getString("secret")).toBe("fixture only");
      for (const change of [
        () => storage.set("replacement", "fresh"),
        () => storage.remove("counter"),
        () => storage.clearAll(),
        () => storage.decrypt(),
        () => storage.recrypt("next"),
        () =>
          opened.mmkv
            .createMMKV({ encryptionKey, recoveryStrategy: "discard-on-error" })
            .set("secret", "new"),
      ])
        expect(change).toThrow(/C21_MMKV_ENCRYPTION/);
      expect(registry.buffered).toEqual(before);
      vi.stubGlobal("__RNR_STRICT_FALLBACK_CODES__", ["C21_MMKV_ENCRYPTION"]);
      try {
        expect(() => storage.getString("secret")).toThrow(/C21_MMKV_ENCRYPTION/);
        expect(() => storage.length).toThrow(/C21_MMKV_ENCRYPTION/);
        expect(() => storage.set("counter", 0)).toThrow(/C21_MMKV_ENCRYPTION/);
      } finally {
        vi.unstubAllGlobals();
      }
      await settle();
    } finally {
      opened.root.unmount();
    }
    const restarted = await mount(registry, options);
    try {
      const recovered = restarted.mmkv.createMMKV({ encryptionKey: originalKey });
      expect(recovered.getString("secret")).toBe("fixture only");
      expect(recovered.getNumber("counter")).toBe(3);
      expect(registry.durable).toEqual(before);
      expect(restarted.mmkv.deleteMMKV("mmkv.default")).toBe(true);
      expect(recovered.length).toBe(0);
    } finally {
      restarted.root.unmount();
    }
  },
);

it("recrypts stored values synchronously and removes encryption on request", async () => {
  let iv = 0;
  const { root, registry, mmkv } = await mount(new Registry(), {
    randomBytes: (length) => new Uint8Array(length).fill(++iv),
  });
  try {
    const store = mmkv.createMMKV({ id: "rotate", encryptionKey: "original-fixture" });
    store.set("count", 42);
    store.set("name", "fixture value");
    store.set("unicode", "two chars 👋 unpaired surrogate \ud800");
    store.encrypt("next-fixture", "AES-256");
    expect(store.isEncrypted).toBe(true);
    expect(store.getNumber("count")).toBe(42);
    expect(store.getString("unicode")).toBe("two chars 👋 unpaired surrogate \ud800");
    expect(
      mmkv.createMMKV({ id: "rotate", encryptionKey: "original-fixture" }).getNumber("count"),
    ).toBeUndefined();
    store.recrypt("latest-fixture");
    expect(store.getString("name")).toBe("fixture value");
    store.recrypt(undefined);
    expect(store.isEncrypted).toBe(false);
    expect(registry.buffered.get("react-native-roku-mmkv/6:rotate|count")).toBe("n42");
    expect(mmkv.createMMKV({ id: "rotate" }).getString("name")).toBe("fixture value");
  } finally {
    root.unmount();
  }
});

it("restores the preceding registry writes if a key change is interrupted", async () => {
  let iv = 0;
  const { root, registry, mmkv } = await mount(new Registry(), {
    randomBytes: (length) => new Uint8Array(length).fill(++iv),
  });
  try {
    const store = mmkv.createMMKV({ id: "rotate", encryptionKey: "old-fixture" });
    store.set("first", "original");
    store.set("second", "also original");
    await settle();
    const before = [...registry.durable];
    registry.refuse.add("6:rotate|second");
    expect(() => store.recrypt("new-fixture")).toThrow(/C21_STORAGE_WRITE/);
    expect(store.getString("first")).toBe("original");
    expect(store.getString("second")).toBe("also original");
    await settle();
    expect([...registry.durable]).toEqual(before);
  } finally {
    root.unmount();
  }
});
