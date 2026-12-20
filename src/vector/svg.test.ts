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
  rectilinearPath,
  Svg,
} from "./svg";
import { svgShapeKey } from "./svgKey.mjs";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: () => 10 }),
};
const warnings = developmentWarnings();
describe("vector adapters", () => {
  it("draws artwork without SVG filters and warns once", () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { text, viewport: { width: 80, height: 60 } });
    const artwork = (filtered: boolean) =>
      createElement(
        Svg,
        { width: 20, height: 20, viewBox: "0 0 10 10" },
        filtered &&
          createElement(
            Defs,
            null,
            createElement(
              Filter,
              { id: "blur" },
              createElement(FeGaussianBlur, { stdDeviation: 2 }),
              createElement(FeColorMatrix, { values: "0" }),
            ),
          ),
        createElement(Rect, {
          width: 6,
          height: 6,
          fill: "red",
          ...(filtered ? { filter: "url(#blur)" } : {}),
        }),
      );
    const paint = () =>
      [...scene.nodes.values()]
        .filter((node) => node.type === "rectangle")
        .map((node) => ({ ...node.fields }));
    root.render(artwork(false));
    const plain = paint();
    expect(plain).toHaveLength(1);
    root.render(artwork(true));
    expect(paint()).toEqual(plain);
    root.render(artwork(true));
    expect(warnings.warn.mock.calls).toEqual([
      [
        "C09_SVG_FILTER",
        "SVG filters are unsupported on Roku; artwork is drawn without the filter.",
      ],
    ]);
    root.unmount();
  });

  it("renders a QR-shaped matrix as exact native rectangles", () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 600 },
      });
    root.render(
      createElement(
        Svg,
        { width: 200, height: 200, viewBox: "0 0 10 10" },
        createElement(Rect, { width: 10, height: 10, fill: "white" }),
        createElement(Path, { d: "M1 2h3v1h-3zM5 5h1v1h-1z", fill: "black" }),
      ),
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
      const d = Array.from({ length: rows }, (_, i) => `M${i % 7} ${i}h3v1h-3z`).join("");
      root.render(
        createElement(
          View,
          { style: { display: hidden ? "none" : "flex" } },
          createElement(
            Svg,
            {
              width: 120,
              height: 120,
              viewBox: `-1 -2 ${boxSize} ${boxSize}`,
              ...(styled ? { style: { padding: 0 } } : {}),
              accessibilityLabel: "Scan the code",
            },
            createElement(Rect, { width: boxSize, height: boxSize, fill: "white" }),
            createElement(Path, { d, fill: "black" }),
          ),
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
  it("updates the local SVG paint after a viewBox change, hide, reveal and path edit", async () => {
    const renderFrames = async (styled: boolean) => {
      const scene = new RecordingSceneGraph();
      const root = createNativeRoot(scene, { text, viewport: { width: 300, height: 200 } });
      const frames = [];
      for (const [width, hidden, path] of [
        [125, false, "M0 0h2v2h-2zM4 2h3v1h-3z"],
        [92, true, "M0 0h2v2h-2z"],
        [92, false, "M0 0h2v2h-2z"],
        [121, false, "M0 0h2v2h-2zM1 1h2v1h-2z"],
      ] as const) {
        root.render(
          createElement(
            View,
            { style: { display: hidden ? "none" : "flex" } },
            createElement(
              Svg,
              {
                width,
                height: 73,
                viewBox: `-1 2 ${width / 4} 11`,
                ...(styled ? { style: { padding: 0 } } : {}),
              },
              createElement(Path, { d: path, fill: width === 92 ? "blue" : "red" }),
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
  it("selects an actual packaged raster by canonical vector geometry, stroke and fill", () => {
    const scene = new RecordingSceneGraph(),
      d = "M1 1L5 5",
      key = svgShapeKey("0 0 24 24", [["path", { d }]]);
    const root = createNativeRoot(scene, {
      text,
      viewport: { width: 800, height: 600 },
      svgAtlas: {
        [key]: { variants: { "1.8:outline": "pkg:/icons/proof.png" } },
      },
    });
    root.render(
      createElement(
        Svg,
        {
          width: 32,
          height: 32,
          viewBox: "0 0 24 24",
          stroke: "#7dd3fc",
          strokeWidth: 1.8,
          fill: "none",
          className: "lucide lucide-proof",
        },
        createElement(Path, { d }),
      ),
    );
    expect(scene.root.children[0].children[0].fields).toMatchObject({
      uri: "pkg:/icons/proof.png",
      width: 32,
      height: 32,
      blendColor: "0x7DD3FCFF",
    });
    root.unmount();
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
          Svg,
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
          Svg,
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
  it("rejects curved and nonrectangular dynamic paths rather than silently omitting geometry", () => {
    expect(() => rectilinearPath("M0 0C1 2 3 4 5 6z")).toThrow(/C09_SVG_PATH/);
    expect(() => rectilinearPath("M0 0h4v2h-2v2h-2z")).toThrow(/rectangular/);
    expect(() => rectilinearPath("M0 0h4v2")).toThrow(/closed/);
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
            Svg,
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
