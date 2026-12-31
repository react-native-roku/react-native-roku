import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { View } from "../react-native/primitives";
import { miteredBorderPixels, roundedBorderPixels } from "./RoundedBorder";
import {
  hasRoundedCorners,
  normalizeBorders,
  roundedBorder,
  roundedMask,
  surfaceRadii,
} from "./surfaces";

const warnings = developmentWarnings();
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: () => 10 }),
};
describe("rounded native surfaces and clipping", () => {
  it("checks explicit sides and corners even when the default is uniform", () => {
    expect(
      hasRoundedCorners({
        borderRadius: 8,
        borderTopLeftRadius: 0,
        borderTopRightRadius: 0,
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0,
      }),
    ).toBe(false);
    expect(hasRoundedCorners({ borderRadius: 8, borderBottomLeftRadius: -1 })).toBe(true);
    expect(warnings.count("C03_ROUNDED_SURFACE")).toBe(1);
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      const base = { borderWidth: 2, borderColor: "red" };
      expect(
        roundedBorder({ ...base, [`border${side}Width`]: 2, [`border${side}Color`]: "red" }),
      ).toEqual({ width: 2, asymmetric: false });
      expect(roundedBorder({ ...base, [`border${side}Color`]: "blue" }).asymmetric).toBe(true);
      expect(roundedBorder({ ...base, [`border${side}Width`]: -1 }).asymmetric).toBe(true);
    }
    expect(warnings.count("C03_BORDER")).toBe(1);
  });

  it("resolves block and inline colors and clears invalid logical widths before paint", () => {
    const style = Object.freeze({
      borderWidth: 2,
      borderStartWidth: -1,
      borderLeftColor: "white",
      borderStartColor: "red",
      borderBlockColor: "blue",
      borderBlockEndColor: "green",
    });
    const physical = normalizeBorders(style);
    expect(physical).toMatchObject({
      borderLeftWidth: 0,
      borderLeftColor: "white",
      borderTopColor: "blue",
      borderBottomColor: "green",
    });
    expect(physical.borderStartWidth).toBeUndefined();
    expect(roundedBorder(physical)).toEqual({ width: 2, asymmetric: true });
    expect(warnings.count("C03_BORDER")).toBe(1);
  });

  it("normalizes overlapping corners", () => {
    expect(surfaceRadii({ borderRadius: 999 }, 100, 60)).toEqual([30, 30, 30, 30]);
    expect(surfaceRadii({ borderTopLeftRadius: 80, borderTopRightRadius: 40 }, 60, 200)).toEqual([
      40, 20, 0, 0,
    ]);
  });

  it("resolves corner aliases before measuring a mask or attaching an effect", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      text,
      viewport: { width: 800, height: 600 },
      graphics: { effects: true },
    });
    const logical = Object.freeze({
      width: 40,
      height: 40,
      backgroundColor: "blue",
      borderStartStartRadius: 2,
      borderTopEndRadius: 4,
      borderEndStartRadius: 6,
      borderBottomEndRadius: 8,
    });
    const render = async (direction: string) => {
      root.render(createElement(View, { style: [logical, { direction }] }));
      await root.whenCommitted();
      const effect = [...scene.nodes.values()].find((node) => node.type === "effect");
      return effect?.fields.borderRadius;
    };
    try {
      expect(await render("ltr")).toEqual([2, 4, 8, 6]);
      expect(await render("rtl")).toEqual([4, 2, 6, 8]);
      const style = normalizeBorders({
        ...logical,
        borderTopStartRadius: 1,
        borderBottomLeftRadius: 0,
      });
      expect(surfaceRadii(style, 40, 40)).toEqual([1, 4, 8, 0]);
      const corners = {
        borderTopLeftRadius: 1,
        borderTopRightRadius: 4,
        borderBottomRightRadius: 8,
      };
      expect(roundedMask(style, 40, 40).key).toBe(roundedMask(corners, 40, 40).key);
      expect(warnings.all()).toEqual([]);
    } finally {
      root.unmount();
    }
  });

  it.each([-1, NaN, Infinity, "50%"])("squares only invalid corners for %s", (borderRadius) => {
    const style = { borderRadius, borderTopLeftRadius: 4 };
    expect(hasRoundedCorners({ borderRadius })).toBe(false);
    expect(hasRoundedCorners(style)).toBe(true);
    expect(surfaceRadii(style, 16, 12)).toEqual([4, 0, 0, 0]);
    const square = roundedMask({ borderTopLeftRadius: 4 }, 16, 12);
    expect(roundedMask(style, 16, 12).key).toBe(square.key);
    expect(warnings.count("C03_ROUNDED_SURFACE")).toBe(1);
  });

  it("removes values beyond native float range before fitting adjacent corners", () => {
    const style = {
      borderRadius: 4,
      borderTopLeftRadius: Number.MAX_VALUE,
      borderWidth: 2,
      borderRightWidth: Number.MAX_VALUE,
    };
    const normalized = normalizeBorders(style);
    expect(normalized).toEqual({ ...style, borderTopLeftRadius: 0, borderRightWidth: 0 });
    expect(surfaceRadii(style, 16, 12)).toEqual([0, 4, 4, 4]);
    expect(roundedBorder({ borderWidth: Number.MAX_VALUE }).width).toBe(0);
    expect(warnings.count("C03_ROUNDED_SURFACE")).toBe(1);
    expect(warnings.count("C03_BORDER")).toBe(1);
  });

  it("explains percentage radii separately from invalid points and stays quiet for zero", () => {
    const square = normalizeBorders({ borderRadius: "0%", borderEndStartRadius: "0.0%" });
    expect(hasRoundedCorners(square)).toBe(false);
    expect(warnings.all()).toEqual([]);
    expect(hasRoundedCorners({ borderRadius: -1 })).toBe(false);
    for (const value of ["50%", "25%"]) {
      const style = normalizeBorders({ borderRadius: 5, borderTopEndRadius: value });
      expect(surfaceRadii(style, 32, 16)).toEqual([5, 0, 5, 5]);
    }
    expect(warnings.count("C03_ROUNDED_SURFACE")).toBe(2);
    expect(warnings.all()).toContainEqual(expect.stringContaining("half its width in points"));
  });

  it.each([-1, NaN, Infinity])("treats %s as zero on each border path", (borderWidth) => {
    expect(roundedBorder({ borderWidth })).toEqual({ width: 0, asymmetric: false });
    const style = { borderWidth: 2, borderLeftWidth: borderWidth, borderRadius: 4 };
    const expected = { ...style, borderLeftWidth: 0 };
    for (const draw of [miteredBorderPixels, roundedBorderPixels])
      expect(draw(style, 16, 12)).toEqual(draw(expected, 16, 12));
    expect(warnings.count("C03_BORDER")).toBe(1);
  });

  it("keeps each visible edge without a bitmap provider", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      text,
      viewport: { width: 100, height: 100 },
      graphics: { effects: true },
    });
    try {
      const style = {
        width: 40,
        height: 30,
        borderWidth: 2,
        borderLeftWidth: 0,
        borderBottomColor: "transparent",
        borderColor: "red",
        borderRightColor: "blue",
      };
      for (const borderRadius of [0, 8]) {
        root.render(createElement(View, { style: { ...style, borderRadius } }));
        await root.whenCommitted();
        const sides = [...scene.nodes.values()]
          .filter((node) => node.type === "rectangle" && node.fields.visible !== false)
          .map((node) => node.fields);
        expect(sides).toHaveLength(2);
        expect(sides).toContainEqual(
          expect.objectContaining({ width: 40, height: 2, color: "0xFF0000FF" }),
        );
        expect(sides).toContainEqual(
          expect.objectContaining({ width: 2, height: 30, color: "0x0000FFFF" }),
        );
      }
      expect(warnings.count("C09_RASTER_PORT")).toBe(1);
    } finally {
      root.unmount();
    }
  });

  it("keeps numeric colors on both border bitmap paths", () => {
    const style = { borderWidth: 3, borderRightWidth: 1, borderRadius: 4 };
    for (const draw of [miteredBorderPixels, roundedBorderPixels]) {
      const pixels = draw({ ...style, borderColor: 0xff0000ff }, 16, 12);
      expect(pixels).toEqual(draw({ ...style, borderColor: "red" }, 16, 12));
      expect(Array.from(pixels.slice(8 * 4, 9 * 4))).toEqual([255, 0, 0, 255]);
    }
    expect(warnings.all()).toEqual([]);
  });

  it("keys the border bitmap without converting or serializing an invalid color", async () => {
    const received: Uint8Array[] = [];
    const root = createNativeRoot(new RecordingSceneGraph(), {
      text,
      viewport: { width: 100, height: 100 },
      textRaster: {
        acquire: vi.fn(),
        acquirePixels: async ({ width, height, pixels }) => {
          received.push(typeof pixels === "function" ? pixels() : pixels);
          return { image: { uri: "fixture:/border.png", width, height, inset: 0 }, release() {} };
        },
        dispose() {},
      },
    });
    const bad = Object.create(null);
    bad.toJSON = () => {
      throw Error("unexpected serialization");
    };
    const style = {
      width: 20,
      height: 20,
      borderWidth: 3,
      borderColor: 0xff0000ff,
      borderLeftColor: bad,
    };
    try {
      root.render(createElement(View, { style }));
      await root.whenCommitted();
      await vi.waitFor(() => expect(received.length).toBeGreaterThan(0));
      expect(received[0]).toEqual(
        miteredBorderPixels({ ...style, borderLeftColor: "transparent" }, 20, 20),
      );
      expect(warnings.count("C05_COLOR")).toBe(1);
    } finally {
      root.unmount();
    }
  });

  it("composes radii in the same alpha bitmap and preserves the interior and square corners", () => {
    const style = { borderRadius: 18, borderBottomLeftRadius: 0 };
    const mask = roundedMask(style, 64, 40);
    const rgba = mask.pixels();
    const alpha = (x: number, y: number) => rgba[(y * mask.width + x) * 4 + 3];
    expect([alpha(1, 1), alpha(62, 1), alpha(62, 38), alpha(1, 38)]).toEqual([0, 0, 0, 255]);
    expect([alpha(31, 0), alpha(0, 19), alpha(31, 19), alpha(31, 39)]).toEqual([
      255, 255, 255, 255,
    ]);
    expect(roundedMask(style, 64, 40).key).toBe(mask.key);
    expect(roundedMask(style, 65, 40).key).not.toBe(mask.key);
  });

  it("keeps the composed mask and child mounted on a radius update and retires their leases", async () => {
    const scene = new RecordingSceneGraph();
    const release = vi.fn();
    const acquirePixels = vi.fn(async (mask: ReturnType<typeof roundedMask>) => ({
      image: { uri: "fixture:/" + mask.key, width: mask.width, height: mask.height, inset: 0 },
      release,
    }));
    const root = createNativeRoot(scene, {
      text,
      viewport: { width: 800, height: 600 },
      graphics: { effects: true, composedMasks: true },
      textRaster: { acquire: vi.fn(), acquirePixels, dispose() {} },
    });
    const render = (radius: number) =>
      root.render(
        createElement(
          View,
          { style: { width: 64, height: 40, borderRadius: radius, overflow: "hidden" } },
          createElement(View, { nativeID: "clipped", style: { width: 64, height: 40 } }),
        ),
      );
    try {
      render(18);
      await root.whenCommitted();
      const masks = [...scene.nodes.values()].filter((node) => node.type === "maskGroup");
      expect(masks).toHaveLength(1);
      const mask = masks[0],
        gate = mask.children[0],
        child = gate;
      expect(child.fields.id).toBe("clipped");
      const previousURI = mask.fields.maskUri;
      expect(mask.fields.maskSize).toEqual([64, 40]);
      expect(gate.fields.visible).toBe(false);
      root.runSync(() => scene.emit(mask, "maskBitmapWidth", 64));
      await root.whenCommitted();
      expect(gate.fields.visible).toBe(false);
      root.runSync(() => scene.emit(mask, "maskBitmapHeight", Object.create(null)));
      await root.whenCommitted();
      expect(gate.fields.visible).toBe(false);
      expect(warnings.count("C03_ROUNDED_CLIP")).toBe(1);
      root.runSync(() => scene.emit(mask, "maskBitmapHeight", 40));
      await root.whenCommitted();
      expect(gate.fields.visible).toBe(true);
      render(10);
      await root.whenCommitted();
      expect(scene.nodes.get(mask.id)).toBe(mask);
      expect(scene.nodes.get(child.id)).toBe(child);
      expect(mask.fields.maskUri).not.toBe(previousURI);
      expect(release).toHaveBeenCalledTimes(acquirePixels.mock.calls.length - 1);
    } finally {
      root.unmount();
    }
    expect(release).toHaveBeenCalledTimes(acquirePixels.mock.calls.length);
    expect(scene.nodes.size).toBe(1);
    expect(scene.listenerCount).toBe(0);
  });
  it.each([
    { borderLeftWidth: 0, stroke: 0 },
    { borderLeftWidth: -1, stroke: 0 },
    { borderLeftWidth: 3, stroke: 3 },
  ])("keeps the fill under a rounded border with left width $borderLeftWidth", async (entry) => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      text,
      viewport: { width: 800, height: 600 },
      graphics: { effects: true },
      textRaster: {
        acquire: vi.fn(),
        acquirePixels: async ({ width, height }) => ({
          image: { uri: "fixture:/border.png", width, height, inset: 0 },
          release() {},
        }),
        dispose() {},
      },
    });
    try {
      const style = {
        width: 40,
        height: 40,
        borderRadius: 8,
        borderWidth: 3,
        borderLeftWidth: entry.borderLeftWidth,
        borderColor: "red",
        backgroundColor: "blue",
      };
      root.render(createElement(View, { style }, createElement(View, { nativeID: "inner" })));
      await root.whenCommitted();
      const nodes = [...scene.nodes.values()];
      const effect = nodes.find((node) => node.type === "effect")!;
      const fill = nodes.find((node) => node.fields.effect === effect)!;
      expect(effect.fields.borderWidth).toBe(entry.stroke);
      expect(fill.fields.color).toBe("0x0000FFFF");
      expect(fill.fields.width).toBe(40 - 2 * entry.stroke);
      expect(warnings.count("C03_BORDER")).toBe(entry.borderLeftWidth < 0 ? 1 : 0);
    } finally {
      root.unmount();
    }
  });
  it("references a live Effect and paints an inside border without changing Yoga geometry", () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 600 },
        graphics: { effects: true },
      });
    root.render(
      createElement(
        View,
        {
          style: {
            width: 200,
            height: 100,
            borderRadius: 20,
            borderWidth: 2,
            borderColor: "red",
            backgroundColor: "blue",
            padding: 10,
          },
        },
        createElement(View, { style: { width: 30, height: 20 } }),
      ),
    );
    const surface = scene.root.children[0].children[0];
    const effect = [...scene.nodes.values()].find((node) => node.type === "effect")!;
    expect(surface.fields).toMatchObject({
      width: 196,
      height: 96,
      translation: [2, 2],
      effect,
    });
    expect(effect.fields).toMatchObject({
      borderRadius: [18, 18, 18, 18],
      borderWidth: 2,
      borderColor: "0xFF0000FF",
    });
    expect(effect.fields.visible).toBeUndefined();
    expect(effect.fields.translation).toBeUndefined();
    expect(scene.root.children[0].children[1].fields.translation).toEqual([12, 12]);
    root.unmount();
    expect(scene.nodes.size).toBe(1);
  });
  it("gates rounded child clipping on four actual mask observations and preserves child identity", () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 600 },
        graphics: {
          effects: true,
          cornerMasks: [
            "pkg:/corner-0.png",
            "pkg:/corner-1.png",
            "pkg:/corner-2.png",
            "pkg:/corner-3.png",
          ],
        },
      });
    const render = (radius: number) =>
      root.render(
        createElement(
          View,
          {
            style: {
              width: 200,
              height: 100,
              borderRadius: radius,
              overflow: "hidden",
              padding: 10,
            },
          },
          createElement(View, {
            nativeID: "child",
            style: { width: 30, height: 20 },
          }),
        ),
      );
    render(20);
    const masks = [...scene.nodes.values()].filter((node) => node.type === "maskGroup"),
      child = [...scene.nodes.values()].find((node) => node.fields.id === "child")!;
    expect(masks).toHaveLength(4);
    expect(masks.every((node) => node.fields.visible === true)).toBe(true);
    const gate = masks[3].children[0];
    expect(gate.fields.visible).toBe(false);
    expect(masks[1].fields.maskOffset).toEqual([180, 0]);
    expect(masks[1].fields.maskSize).toEqual([(257 * 20) / 256, (257 * 20) / 256]);
    expect(child.fields.translation).toEqual([10, 10]);
    root.runSync(() => {
      for (const node of masks) {
        scene.emit(node, "maskBitmapWidth", "257");
        for (const bad of [true, Infinity, 1.5, Object.create(null)]) {
          scene.emit(node, "maskBitmapHeight", bad);
        }
      }
    });
    expect(gate.fields.visible).toBe(false);
    expect(warnings.count("C03_ROUNDED_CLIP")).toBe(1);
    root.runSync(() => {
      masks.forEach((node) => {
        scene.emit(node, "maskBitmapWidth", 257);
        scene.emit(node, "maskBitmapHeight", 257);
      });
    });
    expect(gate.fields.visible).toBe(true);
    render(12);
    expect(scene.nodes.get(child.id)).toBe(child);
    expect(masks[1].fields.maskOffset).toEqual([188, 0]);
    root.unmount();
    expect(scene.listenerCount).toBe(0);
    expect(scene.nodes.size).toBe(1);
  });
});

it("fits oversized radii to the outer box before insetting the rounded border", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    text,
    viewport: { width: 200, height: 100 },
    graphics: { effects: true },
  });
  try {
    root.render(
      createElement(View, {
        style: { width: 80, height: 40, borderWidth: 2, borderRadius: 24, backgroundColor: "red" },
      }),
    );
    await root.whenCommitted();
    const effect = [...scene.nodes.values()].find((node) => node.type === "effect");
    expect(effect?.fields.borderRadius).toEqual([18, 18, 18, 18]);
  } finally {
    root.unmount();
  }
});
