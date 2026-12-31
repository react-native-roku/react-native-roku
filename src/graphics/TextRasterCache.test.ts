import { createElement as h } from "react";
import { DirectScene } from "../direct/scene";
import { createDirectReconciler } from "../direct/reconciler";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { RokuHostError } from "../scene/sceneGraph.types";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { acquireForCommit, acquireRaster, joinRasterBatch } from "./acquireRaster";
import { TextRasterCache, type TextRasterTransport } from "./TextRasterCache";
import { textRasterSpec } from "./textRasterGeometry";
import type { RasterPriority, TextRasterRequest, TextRasterSpec } from "./textRaster.types";
const request = (color = "white"): TextRasterRequest => ({
  width: 10,
  height: 10,
  style: { fontSize: 10, color },
  layout: { text: "a", lines: ["a"], width: 10, height: 10 },
  metrics: { lineHeight: 10, width: (value) => value.length * 10 },
});

it.each([false, true])(
  "issues a single visible draw at batch close only for an opted-in transport (%s)",
  async (join) => {
    const draw = vi.fn(async (_runs: unknown, name: string) => "tmp:/" + name);
    const transport = {
      draw,
      mask: vi.fn(),
      write: vi.fn(),
      delete: vi.fn(async () => {}),
      dispose() {},
    };
    if (join) Object.assign(transport, { [joinRasterBatch]: true });
    const cache = new TextRasterCache(transport, undefined, undefined, true);
    try {
      const pending = cache[acquireForCommit]({ ...request(), priority: () => "visible" });
      expect(draw).not.toHaveBeenCalled();
      cache.resumeQueued!();
      expect(draw).toHaveBeenCalledTimes(join ? 1 : 0);
      (await pending).release();
      expect(draw).toHaveBeenCalledTimes(1);
    } finally {
      cache.dispose();
    }
  },
);

it.each(["shared", "caller", "obsolete", "covered", "mask", "closed"])(
  "leaves an ineligible restored title to the normal drain (%s)",
  async (reason) => {
    const draws: string[] = [];
    let commit: (() => void) | undefined;
    const transport = {
      [joinRasterBatch](submit: () => void) {
        commit = submit;
      },
      async draw() {
        draws.push("title");
        return "tmp:/title";
      },
      async write() {
        draws.push("mask");
        return "tmp:/mask";
      },
      mask: vi.fn(),
      delete: vi.fn(async () => {}),
      dispose() {},
    };
    const cache = new TextRasterCache(transport, undefined, undefined, true);
    const slots = Reflect.get(
      cache.resumeQueued!,
      Symbol.for("react-native-roku.pendingBitmapSlots"),
    );
    let state: ReturnType<RasterPriority> = "covered";
    const priority = vi.fn(() => state);
    if (reason !== "caller") slots.set(priority, { kind: "text" });
    const title = () => Promise.resolve(cache[acquireForCommit]({ ...request(), priority }));
    const pending = [title()];
    if (reason === "shared") pending.push(title());
    const done = Promise.allSettled(pending);
    try {
      await Promise.resolve();
      expect(draws).toEqual([]);
      state = "visible";
      cache.resumeQueued!();
      expect(commit).toBeDefined();
      let mask;
      if (reason === "mask")
        mask = cache.acquirePixels({
          kind: "mask",
          key: "new",
          width: 1,
          height: 1,
          pixels: new Uint8Array(4),
          priority: () => "visible",
        });
      if (reason === "obsolete" || reason === "covered") state = reason;
      if (reason === "closed") cache.dispose();
      priority.mockClear();
      commit!();
      expect(draws).toEqual([]);
      if (reason === "caller" || reason === "shared") expect(priority).not.toHaveBeenCalled();
      if (reason === "covered") {
        await Promise.resolve();
        expect(draws).toEqual([]);
        state = "visible";
        cache.resumeQueued!();
      }
      (await mask)?.release();
      for (const r of await done) {
        if (reason === "obsolete" || reason === "closed") expect(r.status).toBe("rejected");
        else {
          expect(r.status).toBe("fulfilled");
          if (r.status === "fulfilled") r.value.release();
        }
      }
      expect(draws).toEqual(
        reason === "obsolete" || reason === "closed"
          ? []
          : reason === "mask"
            ? ["mask", "title"]
            : ["title"],
      );
    } finally {
      cache.dispose();
    }
  },
);

it("lends only completed text immediately, with an independent lease and the usual eviction budget", async () => {
  const spec = textRasterSpec(request(), true);
  const draw = vi.fn(async (_runs: unknown, name: string) => "tmp:/" + name);
  const remove = vi.fn(async () => {});
  const cache = new TextRasterCache(
    { draw, mask: vi.fn(), write: vi.fn(), delete: remove, dispose() {} },
    spec.width * spec.height * 4,
  );
  try {
    const first = cache[acquireForCommit](request());
    const joined = cache[acquireForCommit](request());
    expect(draw).not.toHaveBeenCalled();
    expect(first).toBeInstanceOf(Promise);
    expect(joined).toBeInstanceOf(Promise);
    const leases = await Promise.all([first, joined]);
    expect(draw).toHaveBeenCalledTimes(1);
    const hit = cache[acquireForCommit](request());
    if ("then" in hit) throw Error("Expected a ready lease");
    expect(hit.image).toBe(leases[0].image);
    for (const lease of leases) lease.release();
    await expect(cache.acquire(request("red"))).rejects.toThrow("budget");
    const publicHit = cache.acquire(request());
    expect(publicHit).toBeInstanceOf(Promise);
    hit.release();
    hit.release();
    (await publicHit).release();
    expect(cache.diagnostics().leased).toBe(0);
    (await cache.acquire(request("red"))).release();
    expect(remove).toHaveBeenCalledExactlyOnceWith(hit.image.uri);
  } finally {
    cache.dispose();
  }
});

it("skips a reserved draw if the cache retires before the native batch ends", async () => {
  const draw = vi.fn();
  const cache = new TextRasterCache({
    draw,
    mask: vi.fn(),
    write: vi.fn(),
    delete: vi.fn(),
    dispose() {},
  });
  const pending = cache[acquireForCommit](request());
  cache.dispose();
  await expect(pending).rejects.toMatchObject({ code: "C04_RASTER_DISPOSED" });
  expect(draw).not.toHaveBeenCalled();
  expect(cache.diagnostics()).toMatchObject({ leased: 0, pending: 0 });
});

it("retries a refused draw but never re-acquires when applying a ready lease fails", async () => {
  const lease = {
    image: { uri: "tmp:/cached.png", width: 16, height: 16, inset: 0 },
    release: vi.fn(),
  };
  const acquire = vi
    .fn(() => lease)
    .mockImplementationOnce(() => {
      throw Error("Busy");
    });
  const fallback = vi.fn();
  await expect(
    acquireRaster(
      "text",
      acquire,
      () => true,
      (ready) => {
        ready.release();
        throw Error("Refused write");
      },
      fallback,
    ),
  ).rejects.toThrow("Refused write");
  expect(acquire).toHaveBeenCalledTimes(2);
  expect(lease.release).toHaveBeenCalledOnce();
  expect(fallback).not.toHaveBeenCalled();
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

it("keeps the cached image and byte budget when text bitmap dimensions are invalid", async () => {
  const base = request();
  const spec = textRasterSpec(base, true);
  const bytes = spec.width * spec.height * 4;
  const transport: TextRasterTransport = {
    draw: vi.fn(async (_runs, name) => `fixture:/${name}`),
    mask: vi.fn(),
    write: vi.fn(),
    delete: vi.fn(async () => {}),
    dispose() {},
  };
  const cache = new TextRasterCache(transport, bytes);
  const first = await cache.acquire(base);
  first.release();
  await expect(
    cache.acquire({ ...base, layout: { ...base.layout, width: NaN } }),
  ).rejects.toMatchObject({ code: "C04_RASTER_GEOMETRY" });
  // Each pair of invalid edges still produces a positive integer byte count.
  const runs = [{ text: "a", style: base.style, metrics: base.metrics }];
  for (const display of [
    { width: 10.5, height: 100, scale: 1 },
    { width: 100, height: 10.5, scale: 1 },
    { width: 100, height: 100, scale: -1 },
  ]) {
    const invalid = { ...base, display };
    await expect(cache.acquire(invalid)).rejects.toMatchObject({ code: "C04_RASTER_GEOMETRY" });
    await expect(cache.acquireInline({ ...invalid, runs })).rejects.toMatchObject({
      code: "C04_RASTER_GEOMETRY",
    });
  }
  expect(cache.diagnostics()).toEqual({ entries: 1, bytes, pending: 0, leased: 0 });
  expect(transport.delete).not.toHaveBeenCalled();
  const same = await cache.acquire(base);
  expect(same.image).toBe(first.image);
  await expect(cache.acquire(request("red"))).rejects.toMatchObject({ code: "C04_RASTER_BUDGET" });
  expect(transport.draw).toHaveBeenCalledTimes(1);
  same.release();
  cache.dispose();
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
  // Tracking that would reverse a glyph's advance draws the line whole instead.
  expect(
    textRasterSpec({
      ...original,
      style: { fontSize: 10, letterSpacing: -100 },
      layout: { ...original.layout, lines: ["ab"] },
    }).commands.map((command) => command.text),
  ).toEqual(["ab"]);
});

it.each([
  ["an emoji", "Behind the 🎬 scenes"],
  ["CJK", "映画の予告編"],
  ["Arabic", "مرحبا بالعالم"],
  ["a family emoji sequence", "👨‍👩‍👧 Home"],
])("draws a letter-spaced line with %s whole, at its measured width", (_name, line) => {
  const original = request();
  const metrics = { lineHeight: 10, width: (text: string) => Array.from(text).length * 5 };
  for (const textAlign of ["left", "center", "right"] as const) {
    const spec = textRasterSpec({
      ...original,
      width: 200,
      metrics,
      style: { fontSize: 10, letterSpacing: 2, textAlign },
      layout: { ...original.layout, text: line, lines: [line] },
    });
    // One command with the whole line, not a command for each character.
    expect(spec.commands).toHaveLength(1);
    expect(spec.commands[0].text).toBe(line);
    // The tracked layout measured the line with its spacing; the command keeps that width.
    const measured = metrics.width(line) + (Array.from(line).length - 1) * 2;
    expect(spec.commands[0].width).toBe(measured * spec.scale);
  }
  // A line that can be tracked is still drawn glyph by glyph.
  expect(
    textRasterSpec({
      ...original,
      metrics,
      style: { fontSize: 10, letterSpacing: 2 },
      layout: { ...original.layout, text: "ab", lines: ["ab"] },
    }).commands,
  ).toHaveLength(2);
});

it("tracks the lines of a paragraph that can be tracked and draws the others whole", () => {
  const original = request();
  const spec = textRasterSpec({
    ...original,
    style: { fontSize: 10, letterSpacing: 1 },
    layout: { ...original.layout, text: "ab 🎬", lines: ["ab", "🎬"] },
  });
  expect(spec.commands.map((command) => command.text)).toEqual(["a", "b", "🎬"]);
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
  const inline = { width: 100, height: 10, runs };
  const lease = await provider.acquireInline(inline);
  const hit = provider[acquireForCommit](inline);
  if ("then" in hit) throw Error("Expected a ready inline lease");
  expect(hit.image).toBe(lease.image);
  hit.release();
  expect(transport.draw).toHaveBeenCalledTimes(1);
  const [specs] = vi.mocked(transport.draw!).mock.calls[0];
  expect(specs).toHaveLength(2);
  expect(transport.mask).not.toHaveBeenCalled();
  expect(transport.write).not.toHaveBeenCalled();
  expect(lease.image.uri).toMatch(/^fixture:\/text-\d+\.png$/);
  lease.release();
});

it("sends an untracked line whole with its measured width, so the native raster can keep it inside", () => {
  // Hinted advances do not scale exactly: a line drawn at the bitmap's larger
  // font size can be wider than its measured width. Splitting it into words at
  // measured positions closed up the spaces; the native raster instead draws
  // the run smaller when a line would overflow its width.
  const widths: Record<string, number> = { a: 10, b: 12, " ": 4 };
  const metrics = {
    lineHeight: 10,
    width: (value: string) =>
      Array.from(value).reduce((sum, char) => sum + (widths[char] ?? 10), 0),
  };
  for (const line of ["ab ba  a", "שלום עולם"]) {
    const spec = textRasterSpec({
      width: 100,
      height: 10,
      style: { fontSize: 10, color: "white" },
      layout: { text: line, lines: [line], width: 100, height: 10 },
      metrics,
    });
    expect(spec.commands).toEqual([
      {
        text: line,
        x: spec.inset * spec.scale,
        y: spec.inset * spec.scale,
        width: metrics.width(line) * spec.scale,
      },
    ]);
  }
});

it("fits successive sets of wide focused labels inside the eight MiB limit", async () => {
  const transport: TextRasterTransport = {
    mask: vi.fn(),
    write: vi.fn(),
    delete: vi.fn(),
    dispose: vi.fn(),
    draw: vi.fn(async (_runs, name) => "fixture:/" + name),
  };
  const cache = new TextRasterCache(transport);
  const base = request();
  const leases = [];
  // Two simultaneously retained focus states with twenty full-width rail labels.
  for (let n = 0; n < 40; n++) {
    const text = "Rail " + n;
    const style = { fontSize: 18, letterSpacing: 1, textAlign: "right" as const };
    leases.push(
      await cache.acquire({
        ...base,
        style,
        width: 1280,
        height: 45,
        layout: { text, lines: [text], width: text.length * 10 + text.length - 1, height: 20 },
      }),
    );
  }
  expect(cache.diagnostics().bytes).toBeLessThan(8 * 1024 * 1024);
  expect(leases[0].image.width).toBeLessThan(130);
  expect(leases[0].image.offsetX! + leases[0].image.width - 2 * leases[0].image.inset).toBe(1280);
  for (const lease of leases) lease.release();
  cache.dispose();
});

it.each(["left", "center", "right"] as const)(
  "keeps mixed-font bitmap ink at its original %s alignment",
  async (align) => {
    const base = request();
    const calls: TextRasterSpec[][] = [];
    const transport: TextRasterTransport = {
      mask: vi.fn(),
      write: vi.fn(),
      delete: vi.fn(),
      dispose: vi.fn(),
      draw: async (runs, name) => {
        calls.push([...runs]);
        return "fixture:/" + name;
      },
    };
    const cache = new TextRasterCache(transport);
    const runs = [
      { text: "abc", style: { ...base.style, textAlign: align }, metrics: base.metrics },
      { text: "de", style: { ...base.style, color: "red" }, metrics: base.metrics },
    ];
    const lease = await cache.acquireInline({ width: 800, height: 20, runs });
    const specs = calls[0];
    expect(specs[0].width).toBe(specs[1].width);
    expect(lease.image.width).toBeLessThan(100);
    const origin = (spec: TextRasterSpec) =>
      spec.commands[0].x / spec.scale - spec.inset + (lease.image.offsetX ?? 0);
    const left = align === "left" ? 0 : align === "center" ? 375 : 750;
    expect(specs.map(origin)).toEqual([left, left + 30]);
    lease.release();
    cache.dispose();
  },
);

const textureWarnings = developmentWarnings();

it("downscales generated text and portable bitmaps inside 720p with one warning", async () => {
  const measured = (text: string) => text.length * 32;
  const draw = vi.fn(
    async (_spec: readonly import("./textRaster.types").TextRasterSpec[], name: string) =>
      "fixture:/" + name,
  );
  const write = vi.fn(async (name: string, _bytes: Uint8Array) => "fixture:/" + name);
  const cache = new TextRasterCache(
    { draw, mask: vi.fn(), write, delete: vi.fn(async () => {}), dispose: vi.fn() },
    undefined,
    { width: 1280, height: 720 },
  );
  try {
    const text = "A wide catalogue heading".repeat(4);
    const request = {
      width: 1600,
      height: 94,
      style: { fontSize: 32 },
      metrics: { lineHeight: 36, width: measured },
      layout: { width: 1600, height: 94, text, lines: [text] },
    };
    const title = await cache.acquire(request);
    const spec = draw.mock.calls[0][0][0];
    expect(spec.width).toBeLessThanOrEqual(1280);
    expect(spec.height).toBeLessThanOrEqual(720);
    expect(title.image.width).toBeGreaterThan(1600);
    const image = await cache.acquirePixels({
      key: "poster-sized",
      width: 1600,
      height: 800,
      pixels: () => new Uint8Array(1600 * 800 * 4),
    });
    const bytes = write.mock.calls[0][1];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([1280, 640]);
    expect(image.image).toMatchObject({ width: 1280, height: 640 });
    expect(textureWarnings.count("C03_TEXTURE_BOUNDS")).toBe(1);
    title.release();
    image.release();
  } finally {
    cache.dispose();
  }
});

function bitmapQueue(holdWrites?: Promise<void>, maximumBytes?: number) {
  const issued: string[] = [];
  const drawnMasks: string[] = [];
  const deleted: string[] = [];
  const cache = new TextRasterCache(
    {
      async draw(runs, name) {
        issued.push(runs[0].commands[0].text);
        return "tmp:/" + name;
      },
      async write(name) {
        issued.push("mask");
        if (holdWrites) await holdWrites;
        return "tmp:/" + name;
      },
      async mask() {
        throw Error("Expected native text drawing");
      },
      async delete(uri) {
        deleted.push(uri);
      },
      dispose() {},
    },
    maximumBytes,
    undefined,
    true,
  );
  const title = (text: string, priority?: RasterPriority) => {
    const base = request();
    return cache.acquire({ ...base, layout: { ...base.layout, text, lines: [text] }, priority });
  };
  const mask = (key: string, priority: RasterPriority = () => "visible") =>
    cache.acquirePixels({
      kind: "mask",
      key,
      priority,
      width: 1,
      height: 1,
      pixels() {
        drawnMasks.push(key);
        return new Uint8Array(4);
      },
    });
  return { cache, issued, drawnMasks, deleted, title, mask };
}

it("evicts the least recently used free mask across forty distinct keys", async () => {
  const { cache, mask, drawnMasks, deleted } = bitmapQueue(undefined, 3 * 4);
  try {
    const pinned = await mask("pinned");
    const common = await mask("common");
    common.release();
    const changed: string[] = [];
    for (let lap = 1; lap <= 40; lap++) {
      // Keep this image recent without keeping it leased during eviction.
      const hit = await mask("common");
      expect(hit.image).toBe(common.image);
      hit.release();
      const next = await mask(String(lap));
      changed.push(next.image.uri);
      next.release();
      expect(cache.diagnostics()).toEqual({ entries: 3, bytes: 12, pending: 0, leased: 1 });
    }
    expect(drawnMasks).toHaveLength(42);
    expect(deleted).toEqual(changed.slice(0, -1));
    pinned.release();
    expect(cache.diagnostics().leased).toBe(0);
  } finally {
    cache.dispose();
  }
});

it("warns once if evicted files remain despite a flat cache entry count", async () => {
  const files = new Set<string>();
  const cache = new TextRasterCache(
    {
      mask: vi.fn(),
      async write(name) {
        const uri = "fixture:/" + name;
        files.add(uri);
        return uri;
      },
      async delete(uri) {
        throw Error("Cannot delete " + uri);
      },
      dispose: () => files.clear(),
    },
    4,
    undefined,
    true,
  );
  try {
    for (let lap = 1; lap <= 40; lap++) {
      const lease = await cache.acquirePixels({
        kind: "mask",
        key: String(lap),
        width: 1,
        height: 1,
        pixels: new Uint8Array(4),
      });
      lease.release();
      expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 4, pending: 0, leased: 0 });
    }
    expect(files.size).toBe(40);
    expect(textureWarnings.count("C04_RASTER_FILE_CLEANUP")).toBe(1);
    expect(textureWarnings.all().join(" ")).not.toContain("fixture:/");
  } finally {
    cache.dispose();
  }
  expect(files.size).toBe(0);
});

it("stays quiet when task shutdown cancels an outstanding bitmap delete", async () => {
  let cancel!: (error: Error) => void;
  const deletion = new Promise<void>((_, reject) => {
    cancel = reject;
  });
  const remove = vi.fn(() => deletion);
  const cache = new TextRasterCache(
    {
      mask: vi.fn(),
      write: async (name) => "fixture:/" + name,
      delete: remove,
      dispose: () => cancel(new RokuHostError("C04_RASTER_DISPOSED", "Task closed")),
    },
    4,
  );
  try {
    const pixel = { width: 1, height: 1, pixels: new Uint8Array(4) };
    for (const key of ["first", "next"]) {
      const lease = await cache.acquirePixels({ key, ...pixel });
      lease.release();
    }
    expect(remove).toHaveBeenCalledOnce();
  } finally {
    cache.dispose();
  }
  await Promise.resolve();
  expect(textureWarnings.count("C04_RASTER_FILE_CLEANUP")).toBe(0);
});

it("issues a composed clip before ten queued titles and shares it across cards", async () => {
  const { cache, issued, title } = bitmapQueue();
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, {
    viewport: { width: 320, height: 240 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
    textRaster: cache,
  });
  const root = createDirectReconciler(scene);
  const layout = {
    style: { width: 80, height: 50 },
    radiusStyle: { borderRadius: 5 },
    composedMask: true,
  };
  try {
    const names = Array.from("abcdefghij");
    const waiting = names.map((name) => title(name));
    root.render(h("group", null, h("maskGroup", { layout }), h("maskGroup", { layout })));
    for (const lease of await Promise.all(waiting)) lease.release();
    expect(issued).toEqual(["mask", ...names]);
    const [first, second] = port.root.children[0].children;
    expect(first.fields.maskUri).toBeTruthy();
    expect(second.fields.maskUri).toBe(first.fields.maskUri);
    expect(cache.diagnostics().leased).toBe(1);
  } finally {
    root.unmount();
    cache.dispose();
  }
});

it("publishes ready masks before the SDK closes the following title transaction", async () => {
  const events: string[] = [];
  const cache = new TextRasterCache(
    {
      async draw() {
        events.push("draw");
        // The SDK commits on the first microtask after opening the transaction.
        queueMicrotask(() => events.push("commit"));
        return "tmp:/title.png";
      },
      async write(name) {
        return "tmp:/" + name;
      },
      mask: vi.fn(),
      async delete() {},
      dispose() {},
    },
    undefined,
    undefined,
    true,
  );
  try {
    const title = cache[acquireForCommit]({ ...request(), priority: () => "visible" });
    const mask = cache
      .acquirePixels({
        kind: "mask",
        key: "clip",
        priority: () => "visible",
        width: 1,
        height: 1,
        pixels: new Uint8Array(4),
      })
      .then((lease) => {
        events.push("mask");
        lease.release();
      });
    await mask;
    (await title).release();
    expect(events).toEqual(["draw", "mask", "commit"]);
    expect(cache.diagnostics().leased).toBe(0);
  } finally {
    cache.dispose();
  }
});

it("serves a title after two visible masks and preserves order within each kind", async () => {
  const { cache, issued, drawnMasks, title, mask } = bitmapQueue();
  try {
    const names = Array.from("abcde");
    const titles = names.map((key) => title(key));
    const masks = names.map((key) => mask(key));
    const leases = await Promise.all([...titles, ...masks]);
    expect(issued).toEqual(["mask", "mask", "a", "mask", "mask", "b", "mask", "c", "d", "e"]);
    expect(drawnMasks).toEqual(names);
    for (const lease of leases) lease.release();
  } finally {
    cache.dispose();
  }
});

it("promotes the remaining mask owner as a shelf retires during a run of titles", async () => {
  const { cache, issued, drawnMasks, title, mask } = bitmapQueue();
  try {
    const names = Array.from("abcdefghij");
    const titles = names.map((name) => title(name));
    const removed = Array.from({ length: 39 }, () => {
      const request = mask("shared", () => (issued.length < 5 ? "covered" : "obsolete"));
      return expect(request).rejects.toThrow("C04_RASTER_OBSOLETE");
    });
    // Visibility can change between completions without another acquisition.
    const survivor = mask("shared", () => (issued.length < 8 ? "covered" : "visible"));
    const [leases] = await Promise.all([Promise.all([...titles, survivor]), Promise.all(removed)]);
    expect(issued).toEqual([...names.slice(0, 8), "mask", ...names.slice(8)]);
    expect(drawnMasks).toEqual(["shared"]);
    for (const lease of leases) lease.release();
    expect(cache.diagnostics()).toMatchObject({ entries: 11, pending: 0, leased: 0 });
  } finally {
    cache.dispose();
  }
});

it("rechecks shared and removed masks when the busy transport becomes free", async () => {
  let finish!: () => void;
  const busy = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const { cache, issued, drawnMasks, title, mask } = bitmapQueue(busy);
  let removed = false;
  try {
    const first = mask("first");
    const waiting = title("a");
    const old = mask("old", () => (removed ? "obsolete" : "visible"));
    const stale = expect(old).rejects.toThrow("C04_RASTER_OBSOLETE");
    const hidden = mask("shared", () => "covered");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(issued).toEqual(["mask"]);

    removed = true;
    const shown = mask("shared");
    const last = mask("last");
    const second = title("b");
    finish();
    await stale;
    const leases = await Promise.all([first, waiting, hidden, shown, last, second]);
    expect(leases[2].image).toBe(leases[3].image);
    expect(issued).toEqual(["mask", "mask", "a", "mask", "b"]);
    expect(drawnMasks).toEqual(["first", "shared", "last"]);
    for (const lease of leases) lease.release();
    expect(cache.diagnostics()).toMatchObject({ entries: 5, pending: 0, leased: 0 });
  } finally {
    finish();
    cache.dispose();
  }
});

it.each(["other", "shared"])(
  "retires replaced owners of one shared clip while the %s write stalls",
  async (stalled) => {
    let finish!: () => void;
    const busy = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { cache, drawnMasks, mask } = bitmapQueue(busy);
    const retired = vi.fn();
    const covered = vi.fn(() => "covered" as const);
    let current = 0;
    const card = (index: number) =>
      mask("shared", () => (index === current ? "visible" : "obsolete"));
    try {
      const first = mask(stalled);
      await new Promise<void>((resolve) => setImmediate(resolve));
      const hidden = mask("shared", covered);
      let latest = card(0);
      while (current < 40) {
        void latest.then((lease) => lease.release(), retired);
        latest = card(++current);
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      const beforeFinish = retired.mock.calls.length;
      const checks = covered.mock.calls.length;
      const issued = drawnMasks.slice();
      finish();
      const leases = await Promise.all([first, hidden, latest]);
      for (const lease of leases) lease.release();
      expect(leases[1].image).toBe(leases[2].image);
      expect(beforeFinish).toBe(40);
      expect(checks).toBe(40);
      for (const [error] of retired.mock.calls)
        expect(error).toMatchObject({ code: "C04_RASTER_OBSOLETE" });
      expect(issued).toEqual([stalled]);
      const expected = stalled === "shared" ? ["shared"] : ["other", "shared"];
      expect(drawnMasks).toEqual(expected);
      const entries = expected.length;
      expect(cache.diagnostics()).toEqual({ entries, bytes: entries * 4, pending: 0, leased: 0 });
      const hit = await mask("shared");
      expect(hit.image).toBe(leases[2].image);
      hit.release();
    } finally {
      finish();
      cache.dispose();
    }
  },
);

it("makes room for a visible clip while another write blocks the queue", async () => {
  let finish!: () => void;
  const busy = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const { cache, drawnMasks, mask } = bitmapQueue(busy, 8);
  const fallback = vi.fn();
  const apply = vi.fn();
  let removed = false;
  try {
    const first = mask("first");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(drawnMasks).toEqual(["first"]);
    const old = mask("old", () => (removed ? "obsolete" : "covered"));
    const stale = expect(old).rejects.toThrow("C04_RASTER_OBSOLETE");
    await expect(mask("too early")).rejects.toThrow("C04_RASTER_BUDGET");
    removed = true;
    cache.resumeQueued!();
    const visible = acquireRaster(
      "mask",
      () => mask("visible"),
      () => true,
      (lease) => {
        apply(lease.image.uri);
        lease.release();
      },
      fallback,
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(fallback).not.toHaveBeenCalled();
    expect(drawnMasks).toEqual(["first"]);
    expect(cache.diagnostics()).toEqual({ entries: 2, bytes: 8, pending: 2, leased: 2 });
    finish();
    (await first).release();
    await Promise.all([visible, stale]);
    expect(drawnMasks).toEqual(["first", "visible"]);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();
    expect(cache.diagnostics()).toEqual({ entries: 2, bytes: 8, pending: 0, leased: 0 });
  } finally {
    finish();
    cache.dispose();
  }
});

it("gives a new screen its first mask after the previous queue finished on two masks", async () => {
  const { cache, issued, title, mask } = bitmapQueue();
  try {
    for (const lease of await Promise.all([mask("one"), mask("two")])) lease.release();
    for (const lease of await Promise.all([title("a"), mask("three")])) lease.release();
    expect(issued).toEqual(["mask", "mask", "mask", "a"]);
  } finally {
    cache.dispose();
  }
});

it("leaves covered masks behind visible text and in covered arrival order", async () => {
  vi.useFakeTimers();
  const { cache, issued, title, mask } = bitmapQueue();
  try {
    const hidden = title("a", () => "covered");
    const clip = mask("clip", () => "covered");
    (await title("b")).release();
    await vi.advanceTimersByTimeAsync(499);
    expect(issued).toEqual(["b"]);
    await vi.advanceTimersByTimeAsync(1);
    (await hidden).release();
    (await clip).release();
    expect(issued).toEqual(["b", "a", "mask"]);
  } finally {
    cache.dispose();
    vi.useRealTimers();
  }
});

it("keeps using idle transport when the next covered mask replaces a free image", async () => {
  vi.useFakeTimers();
  const { cache, mask, drawnMasks, deleted } = bitmapQueue(undefined, 4);
  try {
    const first = mask("first", () => "covered");
    await vi.advanceTimersByTimeAsync(499);
    expect(drawnMasks).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const lease = await first;
    lease.release();
    const next = mask("next", () => "covered");
    await vi.advanceTimersByTimeAsync(0);
    const immediate = drawnMasks.slice();
    await vi.advanceTimersByTimeAsync(500);
    (await next).release();
    expect(deleted).toEqual([lease.image.uri]);
    expect(immediate).toEqual(["first", "next"]);
  } finally {
    cache.dispose();
    vi.useRealTimers();
  }
});

it("releases covered reservations that become obsolete or are disposed before issuing", async () => {
  const write = vi.fn(async () => "tmp:/queued.png");
  const cache = new TextRasterCache(
    {
      async mask() {
        throw Error("Expected a pixel request");
      },
      write,
      async delete() {},
      dispose() {},
    },
    4,
    undefined,
    true,
  );
  let obsolete = false;
  const first = cache.acquirePixels({
    key: "first",
    width: 1,
    height: 1,
    pixels: new Uint8Array(4),
    priority: () => (obsolete ? "obsolete" : "covered"),
  });
  const retired = expect(first).rejects.toThrow("no longer has an owner");
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(cache.diagnostics()).toMatchObject({ bytes: 4, pending: 1 });
  expect(write).not.toHaveBeenCalled();

  obsolete = true;
  cache.resumeQueued?.();
  await retired;
  expect(cache.diagnostics()).toEqual({ bytes: 0, entries: 0, leased: 0, pending: 0 });
  const second = cache.acquirePixels({
    key: "second",
    width: 1,
    height: 1,
    pixels: new Uint8Array(4),
    priority: () => "covered",
  });
  const disposed = expect(second).rejects.toThrow("resources have retired");
  cache.dispose();
  await disposed;
  expect(write).not.toHaveBeenCalled();
  expect(cache.diagnostics().entries).toBe(0);
});

it("reuses keys under pressure without inheriting an obsolete mask's idle timer", async () => {
  vi.useFakeTimers();
  const { cache, mask, drawnMasks } = bitmapQueue(undefined, 4);
  let current = 0;
  const covered = (index: number) =>
    mask(String(index % 2), () => (index === current ? "covered" : "obsolete"));
  try {
    let waiting = covered(current);
    await vi.advanceTimersByTimeAsync(499);
    const stale = [];
    // Reuse the old key before its rejection handler has run. That handler
    // must not remove a newer reservation with the same name.
    while (current < 40) {
      stale.push(expect(waiting).rejects.toThrow("C04_RASTER_OBSOLETE"));
      waiting = covered(++current);
    }
    const shared = covered(current);
    await Promise.all(stale);
    expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 4, pending: 1, leased: 1 });
    await vi.advanceTimersByTimeAsync(499);
    expect(drawnMasks).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(drawnMasks).toEqual(["0"]);
    const [first, second] = await Promise.all([waiting, shared]);
    expect(first.image).toBe(second.image);
    first.release();
    second.release();
    expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 4, pending: 0, leased: 0 });
  } finally {
    cache.dispose();
    vi.useRealTimers();
  }
});

it("lets a new visible wave take the transport and restarts the covered delay", async () => {
  vi.useFakeTimers();
  const draws: number[] = [];
  const cache = new TextRasterCache(
    {
      async mask() {
        throw Error("Expected pixels");
      },
      async write(name) {
        return "tmp:/" + name;
      },
      async delete() {},
      dispose() {},
    },
    undefined,
    undefined,
    true,
  );
  const pixels = (value: number) => ({
    key: String(value),
    width: 1,
    height: 1,
    pixels: () => {
      draws.push(value);
      return new Uint8Array([value, 0, 0, 255]);
    },
  });
  try {
    const covered = cache.acquirePixels({ ...pixels(1), priority: () => "covered" });
    await vi.advanceTimersByTimeAsync(499);
    expect(draws).toEqual([]);

    (await cache.acquirePixels(pixels(2))).release();
    expect(draws).toEqual([2]);
    await vi.advanceTimersByTimeAsync(499);
    expect(draws).toEqual([2]);
    await vi.advanceTimersByTimeAsync(1);
    (await covered).release();
    expect(draws).toEqual([2, 1]);
  } finally {
    cache.dispose();
    vi.useRealTimers();
  }
});

it.each([
  { prioritizeVisible: false, dwell: false },
  { prioritizeVisible: true, dwell: false },
  { prioritizeVisible: true, dwell: true },
])(
  "gives Detail raster precedence and keeps Home ready when there is a quiet dwell ($prioritizeVisible, $dwell)",
  async ({ prioritizeVisible, dwell }) => {
    const port = new RecordingSceneGraph();
    const started: string[] = [];
    const drawMs = 160;
    let elapsed = 0;
    let finish: (() => void) | undefined;
    let tail = Promise.resolve();
    const raster = new TextRasterCache(
      {
        draw(specs, name) {
          const job = tail.then(
            () =>
              new Promise<string>((resolve) => {
                started.push(specs[0].commands[0].text);
                finish = () => resolve(`tmp:/${name}`);
              }),
          );
          tail = job.then(() => undefined);
          return job;
        },
        async mask() {
          throw Error("Expected native text drawing");
        },
        async write() {
          throw Error("Expected native text drawing");
        },
        async delete() {},
        dispose() {
          finish?.();
        },
      },
      undefined,
      undefined,
      prioritizeVisible,
    );
    const acquisitions = vi.spyOn(raster, acquireForCommit);
    const scene = new DirectScene(port, {
      viewport: { width: 400, height: 250 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 16, width: (value) => value.length * 8 }),
      },
      textRaster: raster,
    });
    const root = createDirectReconciler(scene);
    const label = (text: string, key = text) =>
      h("poster", { key, layout: { textRaster: true, style: { width: 320, height: 30 } } }, text);
    const render = (open: boolean) =>
      root.render(
        h(
          "group",
          null,
          h(
            "group",
            { key: "home", layout: { style: { display: open ? "none" : "flex" } } },
            label("In flight"),
            label("Home next"),
            label("Shared"),
          ),
          open && h("group", { key: "detail" }, label("Shared"), label("Detail")),
        ),
      );
    const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
    const reply = async () => {
      expect(finish).toBeTypeOf("function");
      const current = finish!;
      finish = undefined;
      elapsed += drawMs;
      current();
      await turn();
    };
    try {
      if (dwell) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      render(false);
      await turn();
      expect(started).toEqual(["In flight"]);
      render(true);
      await turn();
      expect(acquisitions).toHaveBeenCalledTimes(5);
      // Detail's shared label joins the already pending Home entry.
      expect(raster.diagnostics().entries).toBe(4);
      expect(raster.diagnostics().bytes).toBe(200_192);
      expect(started).toEqual(["In flight"]);
      await reply();
      if (!prioritizeVisible) await reply();
      expect(started.at(-1)).toBe("Shared");
      await reply();
      expect(started.at(-1)).toBe("Detail");
      await reply();
      expect(started).toEqual(
        prioritizeVisible
          ? ["In flight", "Shared", "Detail"]
          : ["In flight", "Home next", "Shared", "Detail"],
      );
      expect(raster.diagnostics().pending).toBe(prioritizeVisible ? 1 : 0);
      expect(elapsed).toBe((prioritizeVisible ? 3 : 4) * drawMs);
      if (dwell) {
        port.operations.length = 0;
        await vi.advanceTimersByTimeAsync(499);
        expect(started.at(-1)).toBe("Detail");
        await vi.advanceTimersByTimeAsync(1);
        expect(started.at(-1)).toBe("Home next");
        await reply();
        expect(port.operations).toEqual([]);
        expect(raster.diagnostics().pending).toBe(0);
      }
      const backAt = elapsed;
      render(false);
      await turn();
      if (prioritizeVisible && !dwell) {
        expect(started).toEqual(["In flight", "Shared", "Detail", "Home next"]);
        await reply();
      }
      expect(raster.diagnostics().pending).toBe(0);
      expect(elapsed - backAt).toBe(prioritizeVisible && !dwell ? drawMs : 0);
      expect(
        port.root.children[0].children[0].children.every((node) => node.fields.rnrBitmap),
      ).toBe(true);
    } finally {
      root.unmount();
      raster.dispose();
      if (dwell) vi.useRealTimers();
    }
  },
);
