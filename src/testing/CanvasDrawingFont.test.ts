import { expect, it, vi } from "vitest";
import { FontResources } from "../layout/FontResources";
import { CanvasSceneGraph, createCanvasTextRaster, type CanvasFactory } from "./CanvasSceneGraph";

it("registers direct Labels and first-paint raster text with a custom Canvas font engine", async () => {
  const context = {
    font: "",
    fillText: vi.fn(),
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
  stop();
  expect(ready.mock.calls[0]).toEqual([ref, expect.objectContaining({ aborted: true })]);
  lease.release();
  raster.dispose();
  text.dispose();
  scene.dispose();
});
