import { expect, it, vi } from "vitest";
import { TextRasterCache, type TextRasterTransport } from "./TextRasterCache";
import { textRasterSpec } from "./textRasterGeometry";
import type { TextRasterRequest, TextRasterSpec } from "./textRaster.types";
const request = (color = "white"): TextRasterRequest => ({
  width: 10,
  height: 10,
  style: { fontSize: 10, color },
  layout: { text: "a", lines: ["a"], width: 10, height: 10 },
  metrics: { lineHeight: 10, width: (value) => value.length * 10 },
});

it("shares equivalent rasters, protects live leases, evicts released files, and retires native work", async () => {
  const transport: TextRasterTransport = {
    mask: vi.fn(async (spec) => new Uint8Array(spec.width * spec.height)),
    write: vi.fn(async (name) => `fixture:/${name}`),
    delete: vi.fn(async () => {}),
    dispose: vi.fn(),
  };
  const provider = new TextRasterCache(transport, 7000),
    first = await provider.acquire(request()),
    duplicate = await provider.acquire(request()),
    second = await provider.acquire(request("red"));
  expect(duplicate.image).toBe(first.image);
  expect(transport.mask).toHaveBeenCalledTimes(2);
  await expect(provider.acquire(request("blue"))).rejects.toThrow("budget");
  first.release();
  first.release();
  await expect(provider.acquire(request("blue"))).rejects.toThrow("budget");
  duplicate.release();
  const third = await provider.acquire(request("blue"));
  expect(transport.delete).toHaveBeenCalledExactlyOnceWith(first.image.uri);
  second.release();
  third.release();
  provider.dispose();
  provider.dispose();
  expect(transport.dispose).toHaveBeenCalledTimes(1);
  await expect(provider.acquire(request())).rejects.toThrow("retired");
});

it("keeps native font positions and alignment, admits whole non-Latin runs, and rejects unsafe tracked shaping", () => {
  const original = request();
  const tracked = textRasterSpec({
    ...original,
    width: 40,
    style: { fontSize: 10, letterSpacing: 1.25, textAlign: "center" },
    layout: { ...original.layout, text: "ab", lines: ["ab"] },
  });
  expect(tracked.commands.map((command) => command.x)).toEqual([22.75, 45.25]);
  expect(tracked.commands.map((command) => command.text)).toEqual(["a", "b"]);
  const rating = "2026 • Movie • ★ 8.4 ☆";
  const rated = textRasterSpec({
    ...original,
    width: 200,
    style: { fontSize: 10, letterSpacing: 0.25 },
    layout: { ...original.layout, lines: [rating] },
  });
  expect(rated.commands.map((command) => command.text).join("")).toBe(rating);
  expect(
    textRasterSpec({
      ...original,
      layout: { ...original.layout, lines: ["مرحبا"] },
    }).commands[0].text,
  ).toBe("مرحبا");
  expect(() =>
    textRasterSpec({
      ...original,
      style: { fontSize: 10, letterSpacing: 1 },
      layout: { ...original.layout, lines: ["مرحبا"] },
    }),
  ).toThrow("shaping");
});

it("preserves fractional logical font sizes with an integral native bitmap font", () => {
  const original = request();
  const spec = textRasterSpec({
    ...original,
    style: { fontSize: 31.3, letterSpacing: -0.25 },
  });
  expect(Number.isInteger(spec.fontSize)).toBe(true);
  expect(spec.fontSize / spec.scale).toBeCloseTo(31.3);
  expect(Number.isInteger(spec.width) && Number.isInteger(spec.height)).toBe(true);
  // Native code checks the face at the Label's size and measured line height,
  // not at the scaled bitmap size, because fonts round metrics per size.
  expect(spec).toMatchObject({ layoutSize: 31, layoutLineHeight: 10 });
});

it("shares portable bitmap leases in the bounded native raster owner", async () => {
  const transport: TextRasterTransport = {
    mask: vi.fn(async () => new Uint8Array()),
    write: vi.fn(async (name) => `fixture:/${name}`),
    delete: vi.fn(async () => {}),
    dispose: vi.fn(),
  };
  const provider = new TextRasterCache(transport, 400);
  const draw = vi.fn(() => new Uint8Array(400));
  const bitmap = { key: "shape", width: 10, height: 10, pixels: draw };
  const first = await provider.acquirePixels(bitmap),
    same = await provider.acquirePixels(bitmap);
  expect(same.image).toBe(first.image);
  expect(transport.write).toHaveBeenCalledTimes(1);
  expect(draw).toHaveBeenCalledTimes(1);
  await expect(provider.acquirePixels({ ...bitmap, key: "different" })).rejects.toThrow(/budget/);
  first.release();
  same.release();
  await provider.acquirePixels({ ...bitmap, key: "different" });
  expect(transport.delete).toHaveBeenCalledExactlyOnceWith(first.image.uri);
  provider.dispose();
  await expect(provider.acquirePixels(bitmap)).rejects.toThrow(/retired/);
});

it("draws text natively, shadow included, and keeps the mask path for a transport without draw", async () => {
  const drawn: string[] = [];
  const transport: TextRasterTransport = {
    mask: vi.fn(async (spec) => new Uint8Array(spec.width * spec.height)),
    draw: vi.fn(async (runs: readonly TextRasterSpec[], name: string) => {
      drawn.push(...runs.map((run) => run.color));
      return `fixture:/${name}`;
    }),
    write: vi.fn(async (name) => `fixture:/${name}`),
    delete: vi.fn(async () => {}),
    dispose: vi.fn(),
  };
  const provider = new TextRasterCache(transport);
  const plain = await provider.acquire(request("red"));
  // No pixels come back to JavaScript and no PNG is encoded here.
  expect(transport.draw).toHaveBeenCalledTimes(1);
  expect(transport.mask).not.toHaveBeenCalled();
  expect(transport.write).not.toHaveBeenCalled();
  expect(drawn).toEqual([textRasterSpec(request("red")).color]);
  expect(plain.image).toMatchObject({ uri: expect.stringMatching(/^fixture:\/text-\d+\.png$/) });
  const shadowed = await provider.acquire({
    ...request("red"),
    style: { fontSize: 10, color: "red", textShadowColor: "black", textShadowRadius: 2 },
  });
  // The shadow is drawn natively too; the spec carries it to the transport.
  expect(transport.draw).toHaveBeenCalledTimes(2);
  const [[shadowSpec]] = vi.mocked(transport.draw!).mock.calls[1];
  expect(shadowSpec.shadowRadius).toBeGreaterThan(0);
  expect(Number(shadowSpec.shadowColor) & 255).toBe(255);
  expect(transport.mask).not.toHaveBeenCalled();
  expect(transport.write).not.toHaveBeenCalled();
  plain.release();
  shadowed.release();
  // The canvas preview has no draw: it paints masks and encodes PNGs here.
  const { draw: _draw, ...legacy } = transport;
  const fallback = new TextRasterCache(legacy as TextRasterTransport);
  await fallback.acquire({
    ...request("green"),
    style: { fontSize: 10, color: "green", textShadowColor: "black", textShadowRadius: 2 },
  });
  expect(transport.mask).toHaveBeenCalledTimes(1);
  expect(transport.write).toHaveBeenCalledTimes(1);
});

it("draws unshadowed mixed-style runs natively as one image", async () => {
  const transport: TextRasterTransport = {
    mask: vi.fn(async (spec) => new Uint8Array(spec.width * spec.height)),
    draw: vi.fn(async (_runs, name) => `fixture:/${name}`),
    write: vi.fn(async (name) => `fixture:/${name}`),
    delete: vi.fn(async () => {}),
    dispose: vi.fn(),
  };
  const metrics = { lineHeight: 10, width: (value: string) => value.length * 10 };
  const runs = [
    { text: "MY ", style: { fontSize: 10, color: "red", letterSpacing: 1 }, metrics },
    { text: "LIST", style: { fontSize: 10, color: "blue", letterSpacing: 1 }, metrics },
  ];
  const provider = new TextRasterCache(transport);
  const lease = await provider.acquireInline({ width: 100, height: 10, runs });
  expect(transport.draw).toHaveBeenCalledTimes(1);
  const [specs] = vi.mocked(transport.draw!).mock.calls[0];
  expect(specs).toHaveLength(2);
  expect(transport.mask).not.toHaveBeenCalled();
  expect(transport.write).not.toHaveBeenCalled();
  expect(lease.image.uri).toMatch(/^fixture:\/text-\d+\.png$/);
  lease.release();
});

it("places each word of an untracked line at its measured position, so a scaled bitmap font cannot overflow the line", () => {
  // Hinted advances do not scale exactly: drawing a whole line at the bitmap's
  // larger font size made it wider than its measured width, and the tail was cut.
  const widths: Record<string, number> = { a: 10, b: 12, " ": 4 };
  const metrics = {
    lineHeight: 10,
    width: (value: string) =>
      Array.from(value).reduce((sum, char) => sum + (widths[char] ?? 10), 0),
  };
  const spec = textRasterSpec({
    width: 100,
    height: 10,
    style: { fontSize: 10, color: "white" },
    layout: { text: "ab ba  a", lines: ["ab ba  a"], width: 100, height: 10 },
    metrics,
  });
  expect(
    spec.commands.map((command) => [command.text, command.x / spec.scale - spec.inset]),
  ).toEqual([
    ["ab", 0],
    ["ba", 26],
    ["a", 56],
  ]);
  // Right-to-left and single-word lines keep native shaping as one run.
  for (const line of ["שלום עולם", "abba"]) {
    const whole = textRasterSpec({
      width: 100,
      height: 10,
      style: { fontSize: 10, color: "white" },
      layout: { text: line, lines: [line], width: 100, height: 10 },
      metrics,
    });
    expect(whole.commands.map((command) => command.text)).toEqual([line]);
  }
});
