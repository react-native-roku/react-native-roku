import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { flexLayoutStatistics } from "../layout/flexLayout";
import { View } from "../react-native/primitives";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { resolveUiResolution } from "../scene/uiResolution";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import {
  Defs,
  FeColorMatrix,
  FeGaussianBlur,
  Filter,
  G,
  Path,
  Rect,
  shapes,
  type SvgProps,
  DynamicSvg,
} from "./drawing";
import { useElement } from "../react-native/primitives";
function Raster(props: SvgProps) {
  const element = useElement(
    { ...props, style: { width: props.width, height: props.height } },
    null,
  );
  return createElement(DynamicSvg, {
    props,
    element,
    children: shapes(props.children),
    box: props.viewBox!.split(" ").map(Number),
  });
}

function runs(styled: boolean, width: number, height: number, boxes: number[][]) {
  return createElement(
    "group",
    { layout: { style: { width, height } } },
    boxes.map(([x, y, w, h, color], key) =>
      createElement("rectangle", {
        key,
        fields: { color: color ? "0xFFFFFFFF" : "0x000000FF" },
        layout: styled
          ? { style: { position: "absolute", left: x, top: y, width: w, height: h } }
          : {
              decoration: "vector",
              vectorRect: {
                x: Math.fround(x),
                y: Math.fround(y),
                width: Math.fround(w),
                height: Math.fround(h),
              },
            },
      }),
    ),
  );
}
import { svgShapeKey } from "./svgKey.mjs";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: () => 10 }),
};
const warnings = developmentWarnings();
describe("platform drawing", () => {
  it("ignores filters when reading vector shapes and warns once", () => {
    const props = { width: 6, height: 6, fill: "red", filter: "url(#blur)" };
    const artwork = [
      createElement(Filter, null, createElement(FeGaussianBlur), createElement(FeColorMatrix)),
      createElement(Rect, props),
    ];
    expect(shapes(artwork).map(([tag]) => tag)).toEqual(["rect"]);
    expect(warnings.count("C09_SVG_FILTER")).toBe(1);
  });
  it("renders a QR-shaped matrix as exact native rectangles", () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 600 },
      });
    root.render(
      runs(false, 200, 200, [
        [0, 0, 200, 200, 1],
        [20, 40, 60, 20],
        [100, 100, 20, 20],
      ]),
    );
    const nodes = scene.root.children[0].children;
    expect(nodes).toHaveLength(3);
    expect(nodes[0].fields).toMatchObject({
      width: 200,
      height: 200,
      color: "0xFFFFFFFF",
    });
    expect(nodes[1].fields).toMatchObject({
      translation: [20, 40],
      width: 60,
      height: 20,
      color: "0x000000FF",
    });
    expect(nodes[2].fields).toMatchObject({
      translation: [100, 100],
      width: 20,
      height: 20,
    });
    root.unmount();
    expect(scene.nodes.size).toBe(1);
  });
  it("keeps the exact QR paint fields while one Yoga box lays out the entire graphic", () => {
    const draw = (rows: number, boxSize: number, styled: boolean, hidden: boolean) => {
      const scene = new RecordingSceneGraph();
      const root = createNativeRoot(scene, { text, viewport: { width: 300, height: 200 } });
      const before = flexLayoutStatistics.nodes;
      const step = 120 / boxSize;
      root.render(
        createElement(
          View,
          { style: { display: hidden ? "none" : "flex" } },
          runs(styled, 120, 120, [
            [step, 2 * step, 120, 120, 1],
            ...Array.from({ length: rows }, (_, i) => [
              ((i % 7) + 1) * step,
              (i + 2) * step,
              3 * step,
              step,
            ]),
          ]),
        ),
      );
      const nodes = flexLayoutStatistics.nodes - before;
      const fields = [...scene.nodes.values()]
        .filter((node) => node.type === "rectangle")
        .map((node) => ({ ...node.fields }));
      root.unmount();
      expect(scene.nodes.size).toBe(1);
      return { nodes, fields };
    };
    const small = draw(1, 37, false, false);
    for (const hidden of planned ? [false, true] : [false]) {
      const large = draw(31, 37, false, hidden);
      const yoga = draw(31, 37, true, hidden);
      expect(large.fields).toHaveLength(32);
      expect(large.fields).toEqual(yoga.fields);
      if (planned) expect(large.nodes).toBe(small.nodes);
      if (!hidden) {
        const [background, ...runs] = large.fields;
        expect(background).toMatchObject({ color: "0xFFFFFFFF", width: 120, height: 120 });
        for (const [index, run] of runs.entries()) {
          const [x, y] = run.translation as number[];
          const step = 120 / 37;
          expect(x).toBeCloseTo(((index % 7) + 1) * step, 4);
          expect(y).toBeCloseTo((index + 2) * step, 4);
          expect(Number(run.width)).toBeCloseTo(3 * step, 4);
          expect(Number(run.height)).toBeCloseTo(step, 4);
          expect(run.color).toBe("0x000000FF");
        }
      }
    }
  });
  it("updates the local vector paint across resize, hide, reveal and edits", async () => {
    const renderFrames = async (styled: boolean) => {
      const scene = new RecordingSceneGraph();
      const root = createNativeRoot(scene, { text, viewport: { width: 300, height: 200 } });
      const frames = [];
      for (const [width, hidden, count] of [
        [125, false, 2],
        [92, true, 1],
        [92, false, 1],
        [121, false, 2],
      ] as const) {
        root.render(
          createElement(
            View,
            { style: { display: hidden ? "none" : "flex" } },
            runs(
              styled,
              width,
              73,
              Array.from({ length: count }, (_, i) => [(i * width) / 5, 10, 12, 5]),
            ),
          ),
        );
        await root.whenCommitted();
        frames.push(
          [...scene.nodes.values()]
            .filter((node) => node.type === "rectangle")
            .map((node) => ({ ...node.fields })),
        );
      }
      root.unmount();
      return frames;
    };
    expect(await renderFrames(false)).toEqual(await renderFrames(true));
  });
  it("matches a packaged raster by canonical vector geometry", () => {
    const d = "M1 1L5 5",
      key = svgShapeKey("0 0 24 24", [["path", { d }]]);
    expect(svgShapeKey("0 0 24 24", shapes(createElement(Path, { d })))).toBe(key);
  });
  it("draws an open path with the SVG root's currentColor stroke", async () => {
    const scene = new RecordingSceneGraph();
    const acquirePixels = vi.fn(async (request) => ({
      image: {
        uri: "fixture:/outline.png",
        width: request.width,
        height: request.height,
        inset: 0,
      },
      release() {},
    }));
    const root = createNativeRoot(scene, {
      text,
      viewport: { width: 800, height: 600 },
      textRaster: {
        acquire: async () => {
          throw Error("Unexpected text raster");
        },
        acquirePixels,
        dispose() {},
      },
    });
    try {
      root.render(
        createElement(
          Raster,
          {
            width: 24,
            height: 24,
            viewBox: "0 0 24 24",
            color: "#1943c2",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 2,
          },
          createElement(Path, { d: "M5 12H19M12 19V5" }),
        ),
      );
      await root.whenCommitted();
      await vi.waitFor(() => expect(acquirePixels).toHaveBeenCalledTimes(1));
      const rgba = acquirePixels.mock.calls[0][0].pixels();
      const pixel = (x: number, y: number) => [
        ...rgba.subarray((y * 24 + x) * 4, (y * 24 + x) * 4 + 4),
      ];
      expect(pixel(12, 12)).toEqual([25, 67, 194, 255]);
      expect(pixel(8, 8)).toEqual([0, 0, 0, 0]);
    } finally {
      root.unmount();
    }
  });
  it("keeps white QR modules between adjacent butt-capped runs", async () => {
    const scene = new RecordingSceneGraph();
    const acquirePixels = vi.fn(async (request) => ({
      image: { uri: "fixture:/qr.png", width: request.width, height: request.height, inset: 0 },
      release() {},
    }));
    const root = createNativeRoot(scene, {
      text,
      viewport: { width: 800, height: 600 },
      textRaster: {
        acquire: async () => {
          throw Error("Unexpected text raster");
        },
        acquirePixels,
        dispose() {},
      },
    });
    try {
      root.render(
        createElement(
          Raster,
          { width: 18, height: 9, viewBox: "0 0 18 9" },
          createElement(Defs, null, createElement(Rect, { width: 18, height: 9, fill: "red" })),
          createElement(Rect, { width: 18, height: 9, fill: "white" }),
          createElement(
            G,
            null,
            createElement(Path, {
              d: "M0 4.5 L6 4.5 M12 4.5 L18 4.5",
              stroke: "black",
              strokeWidth: 6,
              strokeLinecap: "butt",
            }),
          ),
        ),
      );
      await root.whenCommitted();
      await vi.waitFor(() => expect(acquirePixels).toHaveBeenCalledTimes(1));
      const rgba = acquirePixels.mock.calls[0][0].pixels();
      const pixel = (x: number) => [...rgba.subarray((4 * 18 + x) * 4, (4 * 18 + x) * 4 + 4)];
      expect(pixel(2)).toEqual([0, 0, 0, 255]);
      for (let x = 6; x < 12; x++) expect(pixel(x)).toEqual([255, 255, 255, 255]);
      expect(pixel(15)).toEqual([0, 0, 0, 255]);
      expect(warnings.count("C09_SVG_SHAPE")).toBe(0);
    } finally {
      root.unmount();
    }
  });
  it.each([
    { surface: { width: 1920, height: 1080 }, pixels: 24 },
    { surface: { width: 1280, height: 720 }, pixels: 16 },
  ])(
    "draws a large curved viewBox at its measured physical size $pixels",
    async ({ surface, pixels }) => {
      const scene = new RecordingSceneGraph(),
        release = vi.fn();
      const acquirePixels = vi.fn(async (request) => {
        expect(request.width).toBe(pixels);
        expect(request.height).toBe(pixels);
        const rgba = request.pixels();
        expect(rgba.byteLength).toBe(pixels * pixels * 4);
        const center = (Math.floor(pixels / 2) * pixels + Math.floor(pixels / 2)) * 4;
        expect([...rgba.subarray(center, center + 4)]).toEqual([255, 0, 0, 255]);
        return {
          image: {
            uri: "fixture:/curved.png",
            width: request.width,
            height: request.height,
            inset: 0,
          },
          release,
        };
      });
      const root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 600 },
        uiResolution: resolveUiResolution(surface, surface)!.resolution,
        textRaster: {
          acquire: async () => {
            throw Error("Unexpected text raster");
          },
          acquirePixels,
          dispose() {},
        },
      });
      try {
        root.render(
          createElement(
            Raster,
            { width: 24, height: 24, viewBox: "0 0 1024 1024", fill: "red" },
            createElement(Path, { d: "M0 0Q1024 0 1024 1024L0 1024Z" }),
          ),
        );
        await root.whenCommitted();
        await vi.waitFor(() =>
          expect(
            [...scene.nodes.values()].some((node) => node.fields.uri === "fixture:/curved.png"),
          ).toBe(true),
        );
        expect(acquirePixels).toHaveBeenCalledTimes(1);
      } finally {
        root.unmount();
      }
      expect(release).toHaveBeenCalledTimes(1);
      expect(scene.nodes.size).toBe(1);
    },
  );
});
