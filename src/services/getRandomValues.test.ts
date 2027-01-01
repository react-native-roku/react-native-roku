import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 8 }),
};
const original = Object.getOwnPropertyDescriptor(globalThis, "crypto");
afterEach(() => {
  if (original) Object.defineProperty(globalThis, "crypto", original);
  else delete (globalThis as { crypto?: unknown }).crypto;
  vi.restoreAllMocks();
  vi.resetModules();
});

/** A root whose device random source counts up, so the test can see exactly where bytes come from. */
async function mount() {
  // Loaded after resetModules so the root and the module share one environment.
  const { createNativeRoot } = await import("../react-native/createNativeRoot");
  let next = 0;
  const requests: number[] = [];
  const root = createNativeRoot(new RecordingSceneGraph(), {
    viewport: { width: 640, height: 360 },
    text,
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture-uuid",
      randomBytes: (length) => {
        requests.push(length);
        return Uint8Array.from({ length }, () => next++ & 0xff);
      },
    },
  });
  return { root, requests };
}

describe("Web Crypto globals", () => {
  it("installs crypto.getRandomValues from the device's secure random bytes, never Math.random", async () => {
    delete (globalThis as { crypto?: unknown }).crypto;
    vi.resetModules();
    const { root, requests } = await mount();
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random must not be used");
    });
    (await import("./randomValueGlobals")).installRandomValueGlobals();
    const crypto = (globalThis as unknown as { crypto: Crypto }).crypto;
    const bytes = new Uint8Array(4);
    expect(crypto.getRandomValues(bytes)).toBe(bytes);
    expect([...bytes]).toEqual([0, 1, 2, 3]);
    const words = new Uint32Array(2);
    crypto.getRandomValues(words);
    expect([...new Uint8Array(words.buffer)]).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    const view = new Uint8Array(new ArrayBuffer(8), 2, 3);
    crypto.getRandomValues(view);
    expect([...new Uint8Array(view.buffer)]).toEqual([0, 0, 12, 13, 14, 0, 0, 0]);
    expect(requests).toEqual([4, 8, 3]);
    root.unmount();
  });

  it("gives version 4 UUIDs from the same bytes, in the shape uuid packages check", async () => {
    delete (globalThis as { crypto?: unknown }).crypto;
    vi.resetModules();
    const { root } = await mount();
    (await import("./randomValueGlobals")).installRandomValueGlobals();
    const crypto = (globalThis as unknown as { crypto: Crypto }).crypto;
    expect(crypto.randomUUID()).toBe("00010203-0405-4607-8809-0a0b0c0d0e0f");
    expect(crypto.randomUUID()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    root.unmount();
  });

  it("rejects what the package rejects and never hands out unfilled bytes", async () => {
    delete (globalThis as { crypto?: unknown }).crypto;
    vi.resetModules();
    const { root } = await mount();
    const { getRandomValues } = await import("./randomValueGlobals");
    try {
      expect(() => getRandomValues(new Float32Array(2) as never)).toThrow(/integer array/);
      expect(() => getRandomValues(new DataView(new ArrayBuffer(2)) as never)).toThrow(
        /integer array/,
      );
      expect(() => getRandomValues(null)).toThrow(/integer array/);
      expect(() => getRandomValues(new Uint8Array(65537))).toThrow(/65536/);
      expect(getRandomValues(new Uint8Array(65536)).length).toBe(65536);
      expect(getRandomValues(new Uint8Array(0)).length).toBe(0);
    } finally {
      root.unmount();
    }
    // No host, no bytes: the host's absence is an error, not zeros or Math.random.
    expect(() => getRandomValues(new Uint8Array(2))).toThrow(/mounted Roku root/);
  });

  it("keeps a crypto.getRandomValues the host already has", async () => {
    const host = vi.fn((array: Uint8Array) => array);
    Object.defineProperty(globalThis, "crypto", {
      value: { getRandomValues: host },
      configurable: true,
      writable: true,
    });
    vi.resetModules();
    (await import("./randomValueGlobals")).installRandomValueGlobals();
    const crypto = (globalThis as unknown as { crypto: { getRandomValues: unknown } }).crypto;
    expect(crypto.getRandomValues).toBe(host);
  });

  it("throws, rather than falling back, when the host's crypto cannot take the function", async () => {
    Object.defineProperty(globalThis, "crypto", {
      value: Object.freeze({}),
      configurable: true,
      writable: true,
    });
    vi.resetModules();
    expect((await import("./randomValueGlobals")).installRandomValueGlobals).toThrow(
      /C21_RANDOM_VALUES/,
    );
  });
});
