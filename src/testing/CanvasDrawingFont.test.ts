import { inflateSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { FontResources } from "../layout/FontResources";
import { RokuHostError } from "../scene/sceneGraph.types";
import { CanvasSceneGraph, createCanvasTextRaster, type CanvasFactory } from "./CanvasSceneGraph";

it("paints every character when a configured monospace face only differs by advance rounding", () => {
  const context = {
    save() {},
    restore() {},
    setTransform() {},
    transform() {},
    clearRect() {},
    beginPath() {},
    rect() {},
    clip() {},
    scale() {},
    fillText: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 7.2 }),
  };
  const scene = new CanvasSceneGraph(
    { getContext: () => context } as unknown as HTMLCanvasElement,
    {
      image() {
        throw Error("No image requested");
      },
      canvas() {
        throw Error("No bitmap requested");
      },
      uri: (uri) => uri,
      requestFrame: () => 1,
      cancelFrame() {},
    },
  );
  try {
    const line = scene.create("multiStyleLabel");
    scene.insert(scene.root, line);
    const text = "npm run reset-project";
    scene.set(line, "text", `<s0>${text}</s0>`);
    scene.set(line, "drawingStyles", {
      s0: { fontUri: "/font.ttf", fontSize: 12, color: "0xFFFFFFFF" },
    });
    scene.set(line, "height", 24);
    scene.set(line, "width", 148);
    scene.draw();
    expect(context.fillText.mock.lastCall?.[0]).toMatch(/…$/);
    const metrics = () => ({
      lineHeight: 24,
      width: (text: string) => context.measureText(text).width,
    });
    scene.bindDrawingFontEngine(
      { prepare() {}, hasFont: (family) => family === "monospace", metrics },
      { async ready() {}, metrics },
      { monospace: "/font.ttf" },
    );
    scene.draw();
    expect(context.fillText).toHaveBeenLastCalledWith(text, 0, 0);
    scene.set(line, "width", 108);
    scene.draw();
    expect(context.fillText.mock.lastCall?.[0]).toMatch(/…$/);
  } finally {
    scene.dispose();
  }
});

it("registers direct Labels and first-paint raster text with a custom Canvas font engine", async () => {
  const context = {
    font: "",
    fillText: vi.fn(),
    measureText(value: string) {
      const size = Number.parseFloat(this.font);
      return { width: size * value.length * 0.54, fontBoundingBoxAscent: size * 0.8 };
    },
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4).fill(255),
    }),
  };
  const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
  const factory: CanvasFactory = {
    image: () => {
      throw Error("Unexpected image load");
    },
    uri: (value) => value,
    canvas: () => canvas,
    requestFrame: () => 1,
    cancelFrame() {},
  };
  const scene = new CanvasSceneGraph(canvas, factory);
  const metrics = { lineHeight: 10, width: (s: string) => s.length * 5 };
  const ready = vi.fn(async () => {});
  const measure = vi.fn(() => metrics);
  const text = new FontResources(
    scene,
    { ready, metrics: measure },
    {
      defaultFamily: "Face",
      assets: { Face: "/own.ttf" },
    },
  );
  const raster = createCanvasTextRaster(scene, text);
  const ref = scene.create("font");
  scene.insert(scene.root, ref);
  scene.set(ref, "uri", "/own.ttf");
  scene.set(ref, "size", 10);
  const source: import("../layout/textLayout").TextMetricProvider = text;
  const stop = source.observeLabelFont!(ref, () => {});
  await Promise.resolve();
  expect(ready).toHaveBeenCalledWith(ref, expect.objectContaining({ aborted: false }));
  expect(measure).not.toHaveBeenCalled();

  const lease = await raster.acquire({
    width: 15,
    height: 10,
    style: { fontFamily: "Face", fontSize: 10, letterSpacing: 1 },
    layout: { text: "★", lines: ["★"], width: 15, height: 10 },
    metrics,
  });
  expect(context.font).toContain(scene.fontDescription(ref).family);
  expect(context.fillText).toHaveBeenCalledWith("★", expect.any(Number), expect.any(Number));
  expect(lease.image.uri).toMatch(/^data:image\/png/);
  const styled = scene.create("multiStyleLabel");
  scene.insert(scene.root, styled);
  scene.set(styled, "drawingStyles", {
    s0: { fontUri: "/own.ttf", fontSize: 10, color: "0xFFFFFFFF" },
    s1: { fontUri: "/own.ttf", fontSize: 16, color: "0xFFFF00FF" },
  });
  await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(2));
  const fitted = await raster.acquire({
    width: 30,
    height: 14,
    style: { fontFamily: "Face", fontSize: 10 },
    layout: { text: "abcdef", lines: ["abcdef"], width: 30, height: 10 },
    metrics,
  });
  // At 2x, the original 20px face measures 64.8px against 60px available.
  // At 18px the line fits, and its baseline remains at the original ascent.
  expect(context.font).toMatch(/^18px /);
  expect(context.fillText).toHaveBeenCalledWith("abcdef", 4, 4 + (20 - 18) * 0.8);
  fitted.release();
  scene.remove(scene.root, styled);
  stop();
  expect(ready.mock.calls[0]).toEqual([ref, expect.objectContaining({ aborted: true })]);
  lease.release();
  raster.dispose();
  text.dispose();
  scene.dispose();
});

it.each([false, true])(
  "preserves colour glyphs and authored monochrome ink in a 720p bitmap (direct=%s)",
  async (direct) => {
    const context = {
      font: "",
      fillStyle: "",
      fillText: vi.fn(),
      measureText: () => ({ width: 8, fontBoundingBoxAscent: 9 }),
      getImageData(_x: number, _y: number, width: number, height: number) {
        const data = new Uint8ClampedArray(width * height * 4);
        const ink = /^#([0-9a-f]{6})/i.exec(this.fillStyle);
        const rgb = ink ? Buffer.from(ink[1], "hex") : [255, 255, 255];
        data.set([238, 169, 24, 255, ...rgb, 255]);
        return { data };
      },
    };
    const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
    const scene = new CanvasSceneGraph(canvas, {
      image: () => {
        throw Error("Unexpected image load");
      },
      uri: (value) => value,
      canvas: () => canvas,
      requestFrame: () => 1,
      cancelFrame() {},
    });
    const face = scene.create("font");
    scene.set(face, "uri", "/own.ttf");
    scene.set(face, "size", 12);
    const metrics = { lineHeight: 12, width: () => 12 };
    const raster = createCanvasTextRaster(
      scene,
      { async prepare() {}, font: () => face, metrics: () => metrics },
      direct,
    );
    try {
      const glyph = "👋";
      const lease = await raster.acquire({
        width: 30,
        height: 18,
        style: { fontFamily: "Face", fontSize: 18, letterSpacing: 2, color: "#7aa2ff80" },
        layout: { text: glyph, lines: [glyph], width: 12, height: 18 },
        display: { scale: 2 / 3, width: 1280, height: 720 },
        metrics,
      });
      expect(context.fillText).toHaveBeenCalledWith(glyph, expect.any(Number), expect.any(Number));
      const png = Buffer.from(lease.image.uri.split(",")[1], "base64");
      const parts: Buffer[] = [];
      for (let offset = 8; offset < png.length;) {
        const size = png.readUInt32BE(offset);
        if (png.toString("ascii", offset + 4, offset + 8) === "IDAT")
          parts.push(png.subarray(offset + 8, offset + 8 + size));
        offset += size + 12;
      }
      const scanlines = inflateSync(Buffer.concat(parts));
      expect([...scanlines.subarray(1, 9)]).toEqual([238, 169, 24, 128, 122, 162, 255, 128]);
      lease.release();
    } finally {
      raster.dispose();
      scene.dispose();
    }
  },
);

it.each([false, true])(
  "retains physical tracking when the 720p raster face is still loading (direct=%s)",
  async (direct) => {
    const context = {
      font: "",
      fillText: vi.fn(),
      measureText: () => ({ width: 12 }),
      getImageData: (_x: number, _y: number, width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4),
      }),
    };
    const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
    const scene = new CanvasSceneGraph(canvas, {
      image: () => {
        throw Error("Unexpected image load");
      },
      uri: (value) => value,
      canvas: () => canvas,
      requestFrame: () => 1,
      cancelFrame() {},
    });
    const face = scene.create("font");
    scene.set(face, "uri", "/own.ttf");
    scene.set(face, "size", 22);
    const metrics = { lineHeight: 24, width: (value: string) => value.length * 12 };
    let ready = false;
    const raster = createCanvasTextRaster(
      scene,
      {
        async prepare() {
          await Promise.resolve();
          ready = true;
        },
        font() {
          if (!ready) throw new RokuHostError("C04_FONT_PENDING", "The raster face is loading");
          return face;
        },
        metrics: () => metrics,
      },
      direct,
    );
    try {
      const value = "2008 · 88 MIN";
      const lease = await raster.acquire({
        width: 250,
        height: 24,
        style: { fontFamily: "Face", fontSize: 22, letterSpacing: 4 },
        layout: { text: value, lines: [value], width: 250, height: 24 },
        display: { scale: 2 / 3, width: 1280, height: 720 },
        metrics,
      });
      const calls = context.fillText.mock.calls;
      expect(calls.map(([character]) => character)).toEqual([...value]);
      expect(calls[1][1] - calls[0][1]).toBeCloseTo((12 + 4) * (2 / 3));
      lease.release();
    } finally {
      raster.dispose();
      scene.dispose();
    }
  },
);
