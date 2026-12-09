import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { resetDegradedForTests } from "../host/degrade";
import { identityAffine, sceneWorld, type Affine } from "../layout/affine";
import { FontResources } from "../layout/FontResources";
import type { LayoutStyle } from "../layout/flexLayout";
import type { SceneNodeRef } from "../scene/sceneGraph.types";
import { resolveUiResolution, type UiResolution } from "../scene/uiResolution";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Text, View } from "./primitives";

const direct = process.env.RNR_TEST_ENGINE === "direct";
const table = {
  units: 100,
  ascent: 90,
  descent: -30,
  gap: 0,
  missing: 50,
  ascii: "2".repeat(128),
  ranges: [],
};

const interLine = {
  // Inter 400's hhea values from the face used by TV Reference. Hold glyph
  // advances constant so this case isolates the line box.
  units: 2048,
  ascent: 1984,
  descent: -494,
  gap: 0,
  missing: 1024,
  ascii: String.fromCharCode(1024).repeat(128),
  ranges: [],
};

it("centers the text paint alongside a Material Symbol in a centered row", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height: 100 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 16, width: (text) => text.length * 6 }),
    },
  });
  const row = (id: string, fontFamily: string | undefined) =>
    createElement(
      View,
      { style: { flexDirection: "row", justifyContent: "center", alignItems: "center" } },
      createElement(Text, { nativeID: id, style: { lineHeight: 30 } }, "Documentation"),
      createElement(
        View,
        { style: { width: 12, height: 12 } },
        fontFamily && createElement(Text, { style: { fontFamily } }, "\ue157"),
      ),
    );
  try {
    const fields = (id: string) =>
      [...scene.nodes.values()].find((node) => node.fields.id === id)!.fields;
    const render = async (loaded: boolean) => {
      root.render(
        createElement(
          View,
          null,
          row("with-symbol", loaded ? "MaterialSymbols_400Regular" : undefined),
          row("plain", "OtherFont"),
        ),
      );
      await root.whenCommitted();
    };
    await render(false);
    expect(fields("with-symbol").translation).toEqual([expect.any(Number), 0]);
    await render(true);
    expect(fields("with-symbol").translation).toEqual([expect.any(Number), 7]);
    expect(fields("plain").translation).toEqual([expect.any(Number), 0]);
    await render(false);
    expect(fields("with-symbol").translation).toEqual([expect.any(Number), 0]);
  } finally {
    root.unmount();
  }
});

it.each([720, 1080])(
  "lands the pill label and turned chevron on device pixels at %sp",
  async (height) => {
    const size = { width: (height * 16) / 9, height };
    const uiResolution = resolveUiResolution({ width: 1920, height: 1080 }, size)!.resolution;
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 1920, height: 1080 },
      uiResolution,
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: height === 720 ? 12 : 19, width: (text) => text.length * 6 }),
      },
    });
    const world = (node: RecordedSceneNode): Affine =>
      sceneWorld(node.parent ? world(node.parent) : identityAffine, node.fields);
    const pixelOrigin = (id: string) => {
      const node = [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
      const matrix = world(node);
      return uiResolution.pixelScale.map((scale, axis) => matrix[4 + axis] * scale);
    };
    try {
      root.render(
        createElement(
          View,
          { style: { marginLeft: 27, marginTop: 15, width: 219 } },
          createElement(
            View,
            { style: { flexDirection: "row", justifyContent: "center", alignItems: "center" } },
            createElement(
              Text,
              { nativeID: "documentation", style: { lineHeight: 30 } },
              "Expo documentation",
            ),
            createElement(
              View,
              {
                style: {
                  width: 15,
                  height: 15,
                  transformOrigin: [6.75, 7.5],
                  transform: [{ rotate: "90deg" }],
                },
              },
              createElement(
                Text,
                {
                  nativeID: "chevron",
                  style: { fontFamily: "MaterialSymbols_400Regular", lineHeight: 15 },
                },
                "\ue5cc",
              ),
            ),
          ),
        ),
      );
      await root.whenCommitted();
      const label = pixelOrigin("documentation");
      expect(label[1]).toBeGreaterThan(15 * uiResolution.scale);
      for (const pixel of [...label, ...pixelOrigin("chevron")])
        expect(pixel).toBeCloseTo(Math.round(pixel), 5);
    } finally {
      root.unmount();
    }
  },
);

it.each([
  { caption: "Play", size: 28, nativeLineHeight: 36 },
  { caption: "Mira Kest", size: 26, nativeLineHeight: 34 },
  { caption: "Alex", size: 36, nativeLineHeight: 45 },
])(
  "fits the TV Reference $caption caption in its native Label",
  async ({ caption, size, nativeLineHeight }) => {
    const scene = new RecordingSceneGraph();
    // The drawing face needs the line box observed in the planned device
    // control. The host port records Label fields without clipping glyphs.
    const text = new FontResources(
      scene,
      {
        async ready() {},
        metrics: () => ({
          lineHeight: nativeLineHeight,
          width: (line) => line.length * size * 0.5,
        }),
      },
      { defaultFamily: "Inter", assets: { Inter: "pkg:/fonts/Inter.ttf" } },
    );
    const root = createNativeRoot(scene, {
      viewport: { width: 1920, height: 1080 },
      text,
      packagedFontMetrics: { Inter: interLine },
    });
    try {
      root.render(
        createElement(
          View,
          { style: { width: 300, alignItems: "center" } },
          createElement(Text, { nativeID: "caption", style: { fontSize: size } }, caption),
        ),
      );
      await root.whenCommitted();
      const label = [...scene.nodes.values()].find((node) => node.fields.id === "caption");
      expect(label?.type).toBe("label");
      expect(label?.fields).toMatchObject({ text: caption });
      expect(label?.fields.visible).not.toBe(false);
      expect(Number(label?.fields.height)).toBeGreaterThanOrEqual(nativeLineHeight);
    } finally {
      root.unmount();
      text.dispose();
    }
  },
);
it.each([
  { uiWidth: 1920, uiHeight: 1080, authoredSize: 44, paintWidth: 401, lineHeight: 55 },
  { uiWidth: 1920, uiHeight: 1080, authoredSize: 33, paintWidth: 298, lineHeight: 41 },
  // A 33 pt authored size gives the same fractional edge at 22 physical pt.
  { uiWidth: 1280, uiHeight: 720, authoredSize: 33, paintWidth: 200, lineHeight: 29 },
])(
  "keeps the $authoredSize pt heading clear of the native Label edge at $uiHeight",
  async ({ uiWidth, uiHeight, authoredSize, paintWidth, lineHeight }) => {
    const caption = "Exact width caption";
    // Regular Inter advances from the reference ZIP. The final "n" rounds up
    // at 44 and 22 pt. Both occurrences of "i" round up at 33 pt.
    const advances = {
      E: 1231,
      x: 1118,
      a: 1150,
      c: 1170,
      t: 670,
      " ": 576,
      w: 1676,
      i: 496,
      d: 1254,
      h: 1211,
      p: 1254,
      o: 1228,
      n: 1210,
    };
    const packagedFace = {
      ...interLine,
      ascii: Array.from(interLine.ascii, (fallback, code) =>
        String.fromCharCode(
          advances[String.fromCharCode(code) as keyof typeof advances] ?? fallback.charCodeAt(0),
        ),
      ).join(""),
    };
    const { resolution } = resolveUiResolution(undefined, { width: uiWidth, height: uiHeight })!;
    const scene = new RecordingSceneGraph();
    const font = new FontResources(
      scene,
      {
        async ready() {},
        metrics: () => ({
          lineHeight,
          width: (line) => (line === caption ? paintWidth : line.length * 10),
        }),
      },
      { defaultFamily: "Inter", assets: { Inter: "pkg:/fonts/Inter.ttf" } },
    );
    const root = createNativeRoot(scene, {
      viewport: { width: 1920, height: 1080 },
      uiResolution: resolution,
      text: font,
      packagedFontMetrics: { Inter: packagedFace },
    });
    const label = (id: string) =>
      [...scene.nodes.values()].find((node) => node.type === "label" && node.fields.id === id)!;
    const limit = paintWidth - 1;
    try {
      root.render(
        createElement(
          View,
          { style: { alignItems: "flex-start" } },
          createElement(
            Text,
            { nativeID: "intrinsic", style: { fontSize: authoredSize } },
            caption,
          ),
          createElement(
            Text,
            {
              nativeID: "fixed",
              style: { fontSize: authoredSize, width: limit / resolution.scale },
            },
            caption,
          ),
        ),
      );
      await root.whenCommitted();
      expect(label("intrinsic").fields.text).toBe(caption);
      expect(label("intrinsic").fields.width).toBeCloseTo(paintWidth);
      expect(label("fixed").fields.width).toBeCloseTo(limit);
    } finally {
      root.unmount();
      font.dispose();
    }
  },
);

function fixture(
  displayScale: number,
  {
    width = 300,
    uiResolution = undefined as UiResolution | undefined,
    failFont = (_size: number): boolean => false,
    packagedFace = table,
    measureWidth = (value: string, size: number) => value.length * size * 0.5,
  } = {},
) {
  const scene = new RecordingSceneGraph();
  const onError = vi.fn();
  const raster = vi.fn();
  const fontSize = (node: SceneNodeRef) => Number(scene.nodes.get(node.id)?.fields.size);
  class Fonts extends FontResources {
    readonly displayScale = displayScale;
    preparedFieldFont(style: LayoutStyle) {
      return this.readyFont(style);
    }
    readRetainedFontLineHeight(font: SceneNodeRef) {
      return this.retainedLineHeight(font);
    }
    paintFont(style: LayoutStyle) {
      return this.preparePaintFont(style);
    }
  }
  const text = new Fonts(
    scene,
    {
      async ready(font) {
        if (failFont(fontSize(font))) throw new Error("paint font unavailable");
      },
      metrics: (font) => ({
        lineHeight: fontSize(font) * 1.2,
        width: (value) => measureWidth(value, fontSize(font)),
      }),
    },
    { defaultFamily: "Inter", assets: { Inter: "pkg:/fonts/Inter.ttf" }, maximumFonts: 1 },
  );
  const root = createNativeRoot(scene, {
    viewport: { width: 1920, height: 1080 },
    uiResolution,
    text,
    packagedFontMetrics: { Inter: packagedFace },
    textRaster: { acquire: raster, dispose() {} },
    onError,
  });
  let host: NativeHostContextValue;
  const subtitle = createElement(
    Text,
    {
      nativeID: "subtitle",
      numberOfLines: 1,
      style: { width, height: 13, fontSize: 10, lineHeight: 13, marginTop: 5.25 },
    },
    "S3 E3 · The Book of Demi",
  );
  function Content({ scale, left }: { scale: number; left: number }) {
    host = useNativeHost();
    return createElement(
      View,
      { style: { width: 960, height: 540, left, transform: [{ scale }], transformOrigin: [0, 0] } },
      subtitle,
    );
  }
  function world(node: RecordedSceneNode): Affine {
    return sceneWorld(node.parent ? world(node.parent) : identityAffine, node.fields);
  }
  async function render(scale: number, left = 20.25) {
    root.render(createElement(Content, { scale, left }));
    await root.whenCommitted();
    const labels = [...scene.nodes.values()].filter((node) => node.type === "label");
    expect(labels).toHaveLength(1);
    expect(onError).not.toHaveBeenCalled();
    expect(raster).not.toHaveBeenCalled();
    const [label] = labels;
    return {
      label,
      size: fontSize(label.fields.font as SceneNodeRef),
      paint: world(label).map((value) => value * displayScale),
      layout: host!.placement("subtitle")?.local,
    };
  }
  return { scene, render, unmount: () => root.unmount() };
}

it.each([
  [1, 20],
  [2 / 3, 16],
])("paints a single native Label at the display density %s", async (displayScale, densitySize) => {
  const f = fixture(displayScale);
  try {
    const first = await f.render(2);
    // The fractional mock has no SDK UI resolution to identify the physical display.
    const paintsAtRootDensity = direct && displayScale !== 1;
    expect(first.size).toBe(paintsAtRootDensity ? Math.round(10 * displayScale) : densitySize);
    expect(first.paint[0]).toBeCloseTo(paintsAtRootDensity ? 2 : 1);
    expect(first.paint[3]).toBeCloseTo(paintsAtRootDensity ? 2 : 1);
    expect(first.paint[4]).toBeCloseTo(Math.round(first.paint[4]));
    expect(first.paint[5]).toBeCloseTo(Math.round(first.paint[5]));
    expect(first.layout).toMatchObject({
      width: 300,
      height: direct
        ? (Math.round((5.25 + 13) * displayScale) - Math.round(5.25 * displayScale)) / displayScale
        : 13,
    });

    // A retained subtree must snap to the new origin without replacing the label.
    const moved = await f.render(2, 22.125);
    expect(moved.label).toBe(first.label);
    expect(moved.paint[4]).toBeCloseTo(Math.round(moved.paint[4]));
    expect(moved.paint[4]).not.toBe(first.paint[4]);
    expect(moved.layout).toEqual(first.layout);

    const unmagnified = await f.render(1);
    expect(unmagnified.label).toBe(first.label);
    expect(unmagnified.size).toBe(Math.round(10 * displayScale));
    expect(unmagnified.paint[0]).toBeCloseTo(1);
    expect(unmagnified.layout).toEqual(first.layout);
  } finally {
    f.unmount();
  }
  expect(f.scene.nodes.size).toBe(1);
});

it("keeps the logical Label when an enlarged face is unavailable, warning only if it was requested", async () => {
  resetDegradedForTests();
  vi.stubGlobal("__DEV__", true);
  const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
  const failFont = vi.fn((size: number) => size !== 10);
  const f = fixture(1, { failFont });
  try {
    const fallback = await f.render(2);
    // This fixture rejects a prepared paint resource. The direct write failure
    // and retry use the native SDK readiness path in SdkTextMetrics.test.ts.
    if (direct) expect(failFont).not.toHaveBeenCalled();
    else expect(failFont).toHaveBeenCalledWith(20);
    expect(fallback.size).toBe(direct ? 20 : 10);
    expect(fallback.paint[0]).toBe(direct ? 1 : 2);
    expect(fallback.label.fields.text).toBe("S3 E3 · The Book of Demi");
    await f.render(2, 21);
    expect(warnings.mock.calls.filter(([code]) => code === "C04_DISPLAY_FONT")).toHaveLength(
      direct ? 0 : 1,
    );
  } finally {
    f.unmount();
    warnings.mockRestore();
    vi.unstubAllGlobals();
  }
  expect(f.scene.nodes.size).toBe(1);
});

it("paints a 13 pt caption on native HD when the larger size would exceed the line box", async () => {
  const { resolution } = resolveUiResolution(undefined, { width: 1280, height: 720 })!;
  const f = fixture(resolution.scale, { uiResolution: resolution });
  try {
    const result = await f.render(2);
    expect(result.size).toBe(13);
    expect(result.paint[0]).toBeCloseTo(1);
    expect(result.label.fields.text).toBe("S3 E3 · The Book of Demi");
    expect(result.label.fields.width).toBe(400);
    expect(Number(result.label.fields.height)).toBeGreaterThanOrEqual(13 * 1.2);
    // Direct publishes the pixel-snapped placement.
    expect(result.layout).toMatchObject({ width: 300, height: direct ? 12 : 13 });
  } finally {
    f.unmount();
  }
});

it("uses the natural display-size font when the HD minimum would clip", async () => {
  const f = fixture(2 / 3, { width: 132 });
  try {
    const result = await f.render(2);
    expect(result.size).toBe(direct ? 7 : 13);
    expect(result.paint[0]).toBeCloseTo(direct ? 2 : 1);
    expect(result.label.fields.text).toBe("S3 E3 · The Book of Demi");
  } finally {
    f.unmount();
  }
});

it("uses the natural display-size font when the HD minimum cannot be loaded", async () => {
  const f = fixture(2 / 3, { failFont: (size) => size === 16 });
  try {
    const result = await f.render(2);
    expect(result.size).toBe(direct ? 7 : 13);
    expect(result.paint[0]).toBeCloseTo(direct ? 2 : 1);
  } finally {
    f.unmount();
  }
  expect(f.scene.nodes.size).toBe(1);
});

it("keeps the measured caption sharp when the larger font has wider advances", async () => {
  const value = "S3 E3 · The Book of Demi";
  const width = value.length * 5;
  const f = fixture(1, {
    width,
    // Planned probes the native width. Direct observes the same four-pixel
    // overrun from the face installed in the fixture.
    packagedFace: {
      ...table,
      ascii: Array.from(table.ascii, (advance, code) =>
        "Sek".includes(String.fromCharCode(code)) ? String.fromCharCode(55) : advance,
      ).join(""),
    },
    measureWidth: (line, size) => line.length * size * 0.5 + (size === 20 ? 4 : 0),
  });
  try {
    const result = await f.render(2);
    expect(result.paint.slice(0, 4)).toEqual([1, 0, 0, 1]);
    expect(result.size).toBe(19);
    expect(result.label.fields.text).toBe(value);
    expect(result.label.fields.width).toBe(width * 2);
    expect(result.layout).toMatchObject({ width, height: 13 });
  } finally {
    f.unmount();
  }
});

it("retains the existing face if the fitted native point size cannot be loaded", async () => {
  const value = "S3 E3 · The Book of Demi";
  const failFont = vi.fn((size: number) => size === 19);
  const f = fixture(1, {
    width: value.length * 5,
    measureWidth: (line, size) => line.length * size * 0.5 + (size === 20 ? 4 : 0),
    failFont,
  });
  try {
    const result = await f.render(2);
    if (direct) {
      // The packaged advances fit at 20 pt, so there is no 19 pt request to reject.
      expect(failFont).not.toHaveBeenCalled();
      expect(result.size).toBe(20);
      expect(result.paint[0]).toBe(1);
    } else {
      expect(failFont).toHaveBeenCalledWith(19);
      expect(result.size).toBe(10);
      expect(result.paint[0]).toBe(2);
    }
    expect(result.label.fields.text).toBe(value);
  } finally {
    f.unmount();
  }
});
