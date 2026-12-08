import { expect, it } from "vitest";
import { installWebRuntime } from "./installWebRuntime";
import { PortableTextDecoder } from "./textDecoder";

it("handles valid and malformed UTF-8 like the host decoder and respects typed view bounds", () => {
  const decoder = new PortableTextDecoder(" UTF8 ");
  expect(decoder.encoding).toBe("utf-8");
  for (const data of [
    [0, 0x41, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x98, 0x80],
    [0xe2, 0x82, 0x41, 0xed, 0xa0, 0x80, 0xf4, 0x90, 0x80, 0x80],
    [0xc0, 0x80, 0xe0, 0x80, 0x80, 0xf5, 0xf0, 0x9f],
  ]) {
    const bytes = Uint8Array.of(0xff, ...data, 0xff);
    const view = new DataView(bytes.buffer, 1, data.length);
    expect(decoder.decode(view)).toBe(new TextDecoder().decode(view));
  }
});

it("retains stream state across split scalars and consumes only the initial BOM", () => {
  const decoder = new PortableTextDecoder();
  expect(decoder.decode(Uint8Array.of(0xef, 0xbb), { stream: true })).toBe("");
  expect(decoder.decode(Uint8Array.of(0xbf, 0xf0, 0x9f), { stream: true })).toBe("");
  expect(decoder.decode(Uint8Array.of(0x98, 0x80, 0xef, 0xbb, 0xbf))).toBe("😀\uFEFF");
  expect(decoder.decode(Uint8Array.of(0xef, 0xbb, 0xbf, 0x41))).toBe("A");
  expect(
    new PortableTextDecoder("utf-8", { ignoreBOM: true }).decode(Uint8Array.of(0xef, 0xbb, 0xbf)),
  ).toBe("\uFEFF");
});

it("rejects invalid bytes in fatal mode and resets the decoder after failure", () => {
  const decoder = new PortableTextDecoder("utf-8", { fatal: true });
  expect(decoder.decode(Uint8Array.of(0xe2), { stream: true })).toBe("");
  expect(() => decoder.decode()).toThrow(TypeError);
  expect(decoder.decode(Uint8Array.of(0xef, 0xbb, 0xbf, 0x42))).toBe("B");
  expect(() => decoder.decode("broken" as never)).toThrow(TypeError);
  expect(() => new PortableTextDecoder("latin1")).toThrow(/UTF-8 only/);
});

it("leases a missing TextDecoder across hosts and preserves a supplied host decoder", () => {
  const target: Record<string, unknown> = {};
  const first = installWebRuntime(undefined, target);
  const second = installWebRuntime(undefined, target);
  expect(target.TextDecoder).toBe(PortableTextDecoder);
  first();
  expect(target.TextDecoder).toBe(PortableTextDecoder);
  second();
  expect(target).not.toHaveProperty("TextDecoder");
  const native = { TextDecoder };
  installWebRuntime(undefined, native)();
  expect(native.TextDecoder).toBe(TextDecoder);
});
