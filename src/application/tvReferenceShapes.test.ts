import { createElement as h } from "react";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import TextParityEntry from "../../examples/tv-reference/text-parity/Entry";
import textParityJourneys from "../../examples/tv-reference/text-parity/journeys.json";
import {
  RendererShapes,
  actionLabels,
  earlyRowMs,
  greeting,
  intendedRowMs,
  scaledClip,
  scaledLabel,
  subtitle,
  synopsis,
  trackedMeta,
  wrapBoundary,
  wrappedCredits,
} from "../../examples/tv-reference/text-parity/RendererShapes";
import appConfig from "../../examples/tv-reference/roku.config.json";
import Entry from "../../examples/tv-reference/src/Entry";
import { FontResources } from "../layout/FontResources";
import type { LayoutStyle } from "../layout/flexLayout";
import { measurePackagedFace, type PackagedFontFace } from "../layout/packagedFontMetrics";
import { TextRasterCache } from "../graphics/TextRasterCache";
import type { TextRasterSpec } from "../graphics/textRaster.types";
import { resolveUiResolution } from "../scene/uiResolution";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { recordedBitmapUri } from "../testing/recordedBitmap.fixture";
import { mountApplication } from "./mountApplication";

const require = createRequire(import.meta.url);
const { packagedFontMetrics } = require("../../build/packagedFontMetrics.mjs") as {
  packagedFontMetrics(paths: Record<string, string>): Record<string, PackagedFontFace>;
};
const { assets, ...fonts } = appConfig.fonts;
const faces = packagedFontMetrics(
  Object.fromEntries(Object.entries(assets).map(([name, file]) => [name, require.resolve(file)])),
);
const viewport = { width: 1920, height: 1080 };

class ShapeFontResources extends FontResources {
  paintFont(style: LayoutStyle) {
    return this.preparePaintFont(style);
  }
}

function mount(scale: number, fullApp = false, sdkDisplay = false, includeLayout = false) {
  const keys = new RokuKeySession();
  const scene = new RoutedSceneGraph(
    (event) => keys.handle(String(event.key), event.press === true, app.remote, routeOf(event)),
    { cacheNativeNodes: fullApp },
  );
  const screen = { width: viewport.width * scale, height: viewport.height * scale };
  const uiResolution = resolveUiResolution(screen, screen)!.resolution;
  const text = new ShapeFontResources(
    scene,
    {
      async ready() {},
      metrics(ref) {
        const { uri, size } = scene.nodes.get(ref.id)!.fields;
        const face = faces[String(uri).slice(5)];
        if (!face) throw Error(`Missing test font: ${uri}`);
        return measurePackagedFace(face, Number(size));
      },
    },
    {
      ...fonts,
      assets: Object.fromEntries(Object.keys(assets).map((name) => [name, `pkg:/${name}`])),
    },
  );
  const rasters = new Map<string, readonly TextRasterSpec[]>();
  const app = mountApplication(
    {
      scene,
      viewport,
      ...((!sdkDisplay || scale !== 1) && { uiResolution }),
      text: sdkDisplay ? Object.assign(text, { displayScale: scale }) : text,
      packagedFontMetrics: faces,
      textRaster: new TextRasterCache({
        async draw(specs, name) {
          const uri = `tmp:/${name}.png`;
          rasters.set(uri, specs);
          return uri;
        },
        async mask() {
          throw Error("Expected a native draw");
        },
        async write() {
          throw Error("Expected a native draw");
        },
        async delete() {},
        dispose() {},
      }),
    },
    {
      webRuntime: "host",
      errorScreen: false,
      createContent: () => ({
        element: fullApp
          ? h(Entry)
          : includeLayout
            ? h(TextParityEntry)
            : h(RendererShapes, { onExit() {} }),
      }),
    },
  );
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  const focusRequests = () =>
    scene.operations
      .filter((op) => op.field === "gainFocus" && op.value === true)
      .map((op) => scene.nodes.get(op.node)?.fields.id);
  const acknowledge = (id: string) => {
    expect(focusRequests()).toContain(id);
    expect(scene.router.physical?.fields.id).toBe(id);
    scene.router.flush();
    expect(app.inputSnapshot().focusedID).toBe(id);
  };
  const advance = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await app.whenCommitted();
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    app,
    scene,
    node,
    rasters,
    focusRequests,
    acknowledge,
    advance,
    async open() {
      await advance(intendedRowMs + 30);
      acknowledge("shape:intended");
      app.select();
      await advance(30);
    },
  };
}

it("moves Right and Left on the new picker after leaving the renderer shapes", async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const f = mount(1, true);
  const press = async (key: string, id: string, ms = 30) => {
    f.scene.router.press(key);
    f.scene.router.press(key, false);
    f.scene.router.flush();
    await f.advance(ms);
    f.scene.router.flush();
    expect(f.scene.router.physical).toBe(f.node(id));
    expect(f.app.inputSnapshot().focusedID).toBe(id);
  };
  try {
    await f.advance(30);
    f.acknowledge("profile:0");
    const oldSecondProfile = f.node("profile:1");
    await press("right", "profile:1");
    await press("right", "profile:2");
    await press("right", "profile:3");
    await press("OK", "shape:intended", intendedRowMs + 40);
    await press("OK", "shape:play");
    await press("back", "shape:intended");
    await press("back", "profile:0");
    expect(f.node("profile:1")).not.toBe(oldSecondProfile);
    await press("right", "profile:1");
    await press("left", "profile:0");
  } finally {
    await f.app.dispose();
    log.mockRestore();
    vi.useRealTimers();
  }
});

it("reaches the fractional layout step after the settled text captures on one install", async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const fixture = mount(2 / 3, false, false, true);
  const route = textParityJourneys.journeys["text-and-layout-parity"];
  const captions = [
    "Step 1 · Observed 1 · 360 × 108",
    "Step 2 · Observed 2 · 462 × 108",
    "Step 3 · Observed 3 · 462 × 36",
    "Step 4 · Observed 4 · 462 × 90",
    "Step 5 · Observed 4 · 462 × 90",
    "Step 6 · Observed 6 · 462.125 × 90",
  ];
  try {
    await fixture.advance(intendedRowMs + 30);
    fixture.acknowledge(route.start);
    let caption = 0;
    for (const step of route.steps) {
      if ("key" in step) {
        const key = step.key === "Back" ? "back" : "OK";
        fixture.scene.router.press(key);
        fixture.scene.router.press(key, false);
        fixture.scene.router.flush();
      }
      await fixture.advance(step.wait ?? 30);
      fixture.scene.router.flush();
      expect(fixture.scene.router.physical).toBe(fixture.node(step.expect));
      expect(fixture.app.inputSnapshot().focusedID).toBe(step.expect);
      if (step.expect === "layout:next" && step.screenshot) {
        const labels = [...fixture.scene.nodes.values()].map((node) => node.fields.text);
        expect(labels).toContain(captions[caption++]);
      }
    }
    expect(caption).toBe(captions.length);
  } finally {
    await fixture.app.dispose();
    log.mockRestore();
    vi.useRealTimers();
  }
});

async function withShapes(
  scale: number,
  test: (fixture: ReturnType<typeof mount>) => Promise<void>,
  sdkDisplay = false,
) {
  vi.useFakeTimers();
  const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
  const fixture = mount(scale, false, sdkDisplay);
  try {
    await test(fixture);
  } finally {
    await fixture.app.dispose();
    vi.useRealTimers();
    consoleLog.mockRestore();
  }
}

it.each([1, 2 / 3])(
  "hands initial Home row focus to the later preferred card at scale %s",
  (scale) =>
    withShapes(scale, async (f) => {
      await f.advance(30);
      f.acknowledge("shape:loading");
      await f.advance(earlyRowMs - 30 + 30);
      expect(f.node("shape:early")?.fields.focusable).toBe(true);
      expect(f.node("shape:intended")).toBeUndefined();
      expect(f.app.inputSnapshot().focusedID).toBe("shape:loading");
      expect(f.focusRequests()).not.toContain("shape:early");
      await f.advance(intendedRowMs - earlyRowMs + 30);
      f.acknowledge("shape:intended");
      expect(f.focusRequests()).not.toContain("shape:early");
    }),
);

it.each([1, 2 / 3])("paints the synopsis with the authored italic face at scale %s", (scale) =>
  withShapes(scale, async (f) => {
    await f.open();
    const [draw] = f.rasters.get(recordedBitmapUri(f.node("shape:synopsis")) ?? "") ?? [];
    expect(draw?.commands.map((line) => line.text).join("")).toBe(synopsis);
    expect(draw?.fontFamily).toBe("InterItalic");
    const [upright] =
      f.rasters.get(recordedBitmapUri(f.node("shape:synopsis-upright")) ?? "") ?? [];
    expect(upright?.commands.map((line) => line.text).join("")).toBe(synopsis);
    expect(upright?.fontFamily).toBe("InterRegular");
  }),
);

it.each([1, 2 / 3])("draws a bitmap containing the complete colour glyph at scale %s", (scale) =>
  withShapes(scale, async (f) => {
    await f.open();
    const [draw] = f.rasters.get(recordedBitmapUri(f.node(greeting.id)) ?? "") ?? [];
    expect(draw?.commands.map(({ text }) => text).join("")).toBe(greeting.text);
    expect(draw?.color).toBe("0x7AA2FFFF");
  }),
);

it("preserves the authored tracking on the 720p date and runtime", () =>
  withShapes(2 / 3, async (f) => {
    await f.open();
    const [draw] = f.rasters.get(recordedBitmapUri(f.node(trackedMeta.id)) ?? "") ?? [];
    expect(draw).toBeDefined();
    const value = [...trackedMeta.text];
    expect(draw.commands.map(({ text }) => text)).toEqual(value);
    expect(draw.scale).toBeCloseTo(2 / 3);
    const { width } = measurePackagedFace(faces[draw.fontFamily], draw.layoutSize);
    for (const [position, command] of draw.commands.entries()) {
      const prefix = value.slice(0, position + 1).join("");
      const natural = width(prefix) - width(command.text);
      expect(command.x - draw.commands[0].x - natural).toBeCloseTo(
        position * trackedMeta.spacing * draw.scale,
      );
    }
  }));

it.each([1, 2 / 3])(
  "fits the bold and regular credits into the displayed line at scale %s",
  (scale) =>
    withShapes(scale, async (f) => {
      await f.open();
      for (const [id, label, names] of [
        ["shape:director", "Director ", "Lina Reyes"],
        ["shape:starring", "Starring ", "Maya Chen, Omar Vale"],
      ]) {
        const node = f.node(id)!;
        expect(node.type).toBe("multiStyleLabel");
        expect(node.fields.text).toBe(`<s0>${label}</s0><s1>${names}</s1>`);
        const expectedSize = Math.round(13 * 2 * scale);
        expect(node.fields.drawingStyles).toMatchObject({
          s0: { fontUri: "pkg:/InterBold", fontSize: expectedSize },
          s1: { fontUri: "pkg:/InterRegular", fontSize: expectedSize },
        });
        expect(Number(node.fields.height)).toBeGreaterThanOrEqual(18 * 2 * scale);
      }
    }),
);

it("wraps the 720p synopsis and card before the shared pixel edge is rounded", () =>
  withShapes(2 / 3, async (f) => {
    await f.open();
    expect(f.node(wrapBoundary.synopsis.id)?.fields.text).toBe(
      "The last ferry from North\nPier crosses the bay.",
    );
    expect(f.node(wrapBoundary.card.id)?.fields.text).toBe("The final ferry\nleaves before dawn.");
  }));

it.each([
  [1, [152, 149, 425]],
  [2 / 3, [96, 94, 269]],
] as const)(
  "keeps the entire action row and subtitle inside tight boxes at scale %s",
  (scale, widths) =>
    withShapes(scale, async (f) => {
      await f.advance(30);
      for (const [i, label] of [...actionLabels, subtitle].entries()) {
        const node = f.node(label.id)!;
        expect(node.fields.text).toBe(label.text);
        expect(Number(node.fields.width)).toBeGreaterThanOrEqual(widths[i]);
        expect(Number(node.fields.width)).toBeLessThanOrEqual(widths[i] + 3);
        expect(Number(node.fields.width)).toBeLessThanOrEqual(Math.ceil(label.width * scale));
      }
    }),
);

it.each([1, 2 / 3, 2])("uses the scaled Label's actual output font at density %s", (scale) =>
  withShapes(
    scale,
    async (f) => {
      await f.open();
      const label = f.node(scaledLabel.id)!;
      const font = label.fields.font as import("../scene/sceneGraph.types").SceneNodeRef;
      const physical = 2 * scale;
      expect(label.fields.text).toBe(scaledLabel.text);
      expect(label.parent?.fields.scale).toEqual([2, 2]);
      expect(f.scene.nodes.get(font.id)?.fields.size).toBe(Math.round(19 * physical));
      expect(label.fields.scale).toEqual([1 / physical, 1 / physical]);
      expect(Math.abs(Number(label.fields.height) - 28 * physical)).toBeLessThanOrEqual(1);
    },
    true,
  ),
);

it.each([
  [1, 71, 71],
  [2 / 3, 47, 48],
  [2, 141, 142],
] as const)("keeps the scaled Label's clip and wrap box at density %s", (scale, clip, wrap) =>
  withShapes(
    scale,
    async (f) => {
      await f.open();
      const label = f.node(scaledClip.id)!;
      const [, , clipWidth] = label.fields.clippingRect as number[];
      const [paintScale] = label.fields.scale as number[];
      const labelPixelScale = 2 * scale * paintScale;
      expect(label.fields.text).toBe("Play");
      expect(Math.round(clipWidth * labelPixelScale)).toBe(clip);
      expect(Number(label.fields.width) * labelPixelScale).toBeCloseTo(wrap);
    },
    true,
  ),
);

it.each([1, 2 / 3])("fits every styled word in the scaled wrapped paragraph at scale %s", (scale) =>
  withShapes(scale, async (f) => {
    await f.open();
    const paragraph = f.node(wrappedCredits.id)!;
    expect(paragraph.type).toBe("group");
    const lines = paragraph.children;
    const outside = [...f.scene.nodes.values()].find((node) => node.children.includes(paragraph));
    expect(outside?.fields.scale).toEqual([2, 2]);
    expect(lines).toHaveLength(3);
    const words = lines
      .map((line) =>
        String(line.fields.text)
          .replace(/<\/?s\d+>/g, "")
          .trim(),
      )
      .join(" ");
    const { lead, plain, italic, tail } = wrappedCredits;
    expect(words).toBe([lead, plain, italic, tail].join(" "));
    const usedFaces = new Set<string>();
    for (const [index, line] of lines.entries()) {
      expect(line.type).toBe("multiStyleLabel");
      expect(line.fields.translation).toEqual([0, index * 24]);
      expect(line.fields.scale).toEqual([1 / (2 * scale), 1 / (2 * scale)]);
      expect(Number(line.fields.height)).toBeGreaterThanOrEqual(24 * 2 * scale);
      const styles = line.fields.drawingStyles as Record<
        string,
        { fontUri: string; fontSize: number }
      >;
      const runs = String(line.fields.text).matchAll(/<(s\d+)>([^<]+)<\/\1>/g);
      let width = 0;
      for (const [, key, run] of runs) {
        const { fontUri, fontSize } = styles[key];
        usedFaces.add(fontUri);
        expect(fontSize).toBe(Math.round(18 * 2 * scale));
        const metrics = measurePackagedFace(faces[fontUri.slice(5)], fontSize);
        width += metrics.width(run);
        expect(Number(line.fields.height)).toBeGreaterThanOrEqual(metrics.lineHeight);
      }
      expect(Number(line.fields.width)).toBeGreaterThanOrEqual(Math.ceil(width));
    }
    expect(usedFaces).toEqual(new Set(["pkg:/InterBold", "pkg:/InterRegular", "pkg:/InterItalic"]));
  }),
);
