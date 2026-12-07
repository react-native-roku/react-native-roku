import { expect, it, vi } from "vitest";
import { createPreviewDeviceServices, type PreviewStorageBackend } from "./PreviewServices";

function backend() {
  const values = new Map<string, string>();
  const storage: PreviewStorageBackend = {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
  return { values, storage };
}

it("keeps each section and key under the preview's own prefix", async () => {
  const { values, storage } = backend();
  const services = createPreviewDeviceServices({ storage, prefix: "app-preview/v1:fixtures:" });
  await services.storage.write("credentials", "token", "secret");
  await services.storage.write("preferences", "token", "other");
  expect([...values]).toEqual([
    ["app-preview/v1:fixtures:credentials:token", "secret"],
    ["app-preview/v1:fixtures:preferences:token", "other"],
  ]);
  await expect(services.storage.read("credentials", "token")).resolves.toBe("secret");
  await expect(services.storage.read("credentials", "missing")).resolves.toBeNull();
  await expect(services.storage.keys!("preferences")).resolves.toEqual(["token"]);
  await services.storage.write("credentials", "token", null);
  await expect(services.storage.read("credentials", "token")).resolves.toBeNull();
  expect(values.size).toBe(1);
});

it("separates two previews that share one storage object", async () => {
  const { storage } = backend();
  const a = createPreviewDeviceServices({ storage, prefix: "a:" });
  const b = createPreviewDeviceServices({ storage, prefix: "b:" });
  await a.storage.write("s", "k", "1");
  await expect(b.storage.read("s", "k")).resolves.toBeNull();
});

it("reports explicit device facts and never probes anything", async () => {
  const { storage } = backend();
  const services = createPreviewDeviceServices({ storage, prefix: "p:" });
  await expect(services.nativeCapabilities!.probe({ anything: true })).resolves.toMatchObject({
    schema: "react-native-roku-device-facts/v1",
    model: "browser-host-fixture",
    video: { "h264-4.1": { result: true } },
  });
  const listener = services.nativeCapabilities!.addListener("change", () => {});
  expect(() => listener.remove()).not.toThrow();
  const facts = { schema: "custom" };
  const custom = createPreviewDeviceServices({ storage, prefix: "p:", facts });
  await expect(custom.nativeCapabilities!.probe({})).resolves.toBe(facts);
});

it("takes random values from the browser unless the page supplies its own", () => {
  const { storage } = backend();
  const services = createPreviewDeviceServices({ storage, prefix: "p:" });
  expect(services.randomUUID()).toMatch(/^[0-9a-f-]{36}$/);
  expect(services.randomBytes(8)).toHaveLength(8);
  const random = {
    uuid: vi.fn(() => "fixed"),
    bytes: vi.fn((length: number) => new Uint8Array(length).fill(7)),
  };
  const fixed = createPreviewDeviceServices({ storage, prefix: "p:", random });
  expect(fixed.randomUUID()).toBe("fixed");
  expect([...fixed.randomBytes(2)]).toEqual([7, 7]);
});

it("passes the preview's text entry through and omits it otherwise", () => {
  const { storage } = backend();
  const textEntry = { open: vi.fn() };
  expect(createPreviewDeviceServices({ storage, prefix: "p:", textEntry }).textEntry).toBe(
    textEntry,
  );
  expect("textEntry" in createPreviewDeviceServices({ storage, prefix: "p:" })).toBe(false);
});
