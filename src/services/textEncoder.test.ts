import { expect, it } from "vitest";
import { installWebRuntime } from "./installWebRuntime";

it("installs TextEncoder before app modules can read it and leases the missing global", () => {
  const target: Record<string, unknown> = {};
  const releaseFirst = installWebRuntime(undefined, target);
  const releaseSecond = installWebRuntime(undefined, target);
  const Encoder = target.TextEncoder as typeof TextEncoder;
  const encoder = new Encoder();
  expect(encoder.encoding).toBe("utf-8");
  expect(encoder.encode()).toEqual(new Uint8Array());
  expect([...encoder.encode("aé✓😀\ud800")]).toEqual([...new TextEncoder().encode("aé✓😀\ud800")]);
  releaseFirst();
  expect(target.TextEncoder).toBe(Encoder);
  releaseSecond();
  expect(target).not.toHaveProperty("TextEncoder");
});

it("does not split a scalar when encoding into a view or count it as read", () => {
  const target: Record<string, unknown> = {};
  const release = installWebRuntime(undefined, target);
  try {
    const Encoder = target.TextEncoder as typeof TextEncoder;
    const encoder = new Encoder();
    const bytes = new Uint8Array(7).fill(255);
    const view = bytes.subarray(1, 6);
    expect(encoder.encodeInto("é😀x", view)).toEqual({ read: 1, written: 2 });
    expect([...bytes]).toEqual([255, 195, 169, 255, 255, 255, 255]);
    expect(encoder.encodeInto("😀x", view)).toEqual({ read: 3, written: 5 });
    expect([...bytes]).toEqual([255, 240, 159, 152, 128, 120, 255]);
    expect(() => encoder.encodeInto("a", new Uint16Array(1) as never)).toThrow(TypeError);
  } finally {
    release();
  }
});

it("preserves a working host TextEncoder", () => {
  const target = { TextEncoder };
  const release = installWebRuntime(undefined, target);
  expect(target.TextEncoder).toBe(TextEncoder);
  release();
  expect(target.TextEncoder).toBe(TextEncoder);
});
