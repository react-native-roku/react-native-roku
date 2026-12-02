import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { mountApplication } from "./mountApplication";

const warnings = developmentWarnings();
function fixture() {
  const randomBytes = vi.fn((length: number) => new Uint8Array(length).fill(0x11));
  return {
    randomBytes,
    viewport: { width: 800, height: 600 },
    scene: new RecordingSceneGraph(),
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
    services: {
      randomBytes,
      randomUUID: () => "fixture-only",
      storage: { read: async () => null, write: async () => {} },
    },
  };
}

it("makes standard crypto methods available when a Roku app's modules first run", async () => {
  vi.stubGlobal("crypto", { getRandomBytes: "host extension" });
  const context = fixture();
  const app = mountApplication(context, {
    createContent() {
      const values = new Uint8Array(3);
      expect(crypto.getRandomValues(values)).toBe(values);
      expect([...values]).toEqual([0x11, 0x11, 0x11]);
      const bigValues = new BigUint64Array(1);
      expect(crypto.getRandomValues(bigValues)).toBe(bigValues);
      expect([...new Uint8Array(bigValues.buffer)]).toEqual(Array(8).fill(0x11));
      expect(crypto.randomUUID()).toBe("11111111-1111-4111-9111-111111111111");
      expect((crypto as unknown as { getRandomBytes: string }).getRandomBytes).toBe(
        "host extension",
      );
      return { element: null };
    },
  });
  try {
    expect(context.randomBytes.mock.calls).toEqual([[3], [8], [16]]);
    expect(warnings.count("C21_RANDOM_VALUES")).toBe(0);
  } finally {
    await app.dispose();
  }
});

it("preserves host web mode and lets a read-only crypto object leave methods unavailable", async () => {
  const readonly = Object.freeze({});
  vi.stubGlobal("crypto", readonly);
  const createContent = () => ({ element: null });
  const host = mountApplication(fixture(), { webRuntime: "host", createContent });
  try {
    expect(crypto).toBe(readonly);
    expect(warnings.count("C21_RANDOM_VALUES")).toBe(0);
  } finally {
    await host.dispose();
  }
  const portable = mountApplication(fixture(), { createContent });
  try {
    expect(crypto).toBe(readonly);
    expect(warnings.count("C21_RANDOM_VALUES")).toBe(1);
  } finally {
    await portable.dispose();
  }
});
