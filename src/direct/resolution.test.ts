import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import type { LayoutStyle } from "../layout/flexLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { SceneNodeRef } from "../scene/sceneGraph.types";
import { createDirectReconciler } from "./reconciler";
import { DirectPlacements } from "./placements";
import type { TextRasterRequest } from "../graphics/textRaster.types";
import { DirectScene } from "./scene";

const viewport = { width: 1920, height: 1080 };
const density = 2 / 3;
const uiResolution = {
  width: 1280,
  height: 720,
  scale: density,
  pixelScale: [density, density] as const,
  offset: [0, 0] as const,
};
it.each([
  { scale: 1, lineHeights: [24, 34, 36, 45] },
  { scale: density, lineHeights: [16, 23, 25, 31] },
])("fits the native Inter line boxes at display scale $scale", ({ scale, lineHeights }) => {
  const port = new RecordingSceneGraph();
  const measureNative = vi.fn(() => {
    throw Error("SDK measurement");
  });
  const scene = new DirectScene(port, {
    viewport,
    uiResolution:
      scale === 1
        ? { width: 1920, height: 1080, scale, pixelScale: [1, 1], offset: [0, 0] }
        : uiResolution,
    text: {
      prepare: measureNative,
      metrics: measureNative,
      fontAsset: () => "pkg:/inter.ttf",
      fontFamily: () => "Inter",
    },
    packagedFontMetrics: {
      Inter: {
        units: 2048,
        ascent: 1984,
        descent: -494,
        gap: 0,
        missing: 1344,
        ascii: String.fromCharCode(1100).repeat(128),
        ranges: [],
      },
    },
  });
  const root = createDirectReconciler(scene);
  try {
    const labels = ["Home", "Mira Kest", "Play", "Alex"];
    root.render(
      h(
        "group",
        null,
        ...[18, 26, 28, 36].map((fontSize, index) =>
          h("label", {
            key: labels[index],
            layout: { scalarText: labels[index], style: { fontSize, alignSelf: "flex-start" } },
          }),
        ),
      ),
    );
    const children = port.root.children.find((node) => node.type === "group")!.children;
    expect(children.map((node) => node.fields.text)).toEqual(labels);
    for (const [index, child] of children.entries()) {
      expect(child.fields.height).toBeCloseTo(lineHeights[index], 6);
    }
    expect(measureNative).not.toHaveBeenCalled();
  } finally {
    root.unmount();
  }
});

it("reserves the missing physical pixel for the intrinsic 1080p Library label", () => {
  const port = new RecordingSceneGraph();
  const advances = new Uint16Array(128);
  for (const [letter, advance] of Object.entries({
    L: 1158,
    i: 496,
    b: 1254,
    r: 771,
    a: 1150,
    y: 1151,
  }))
    advances[letter.charCodeAt(0)] = advance;
  const root = createDirectReconciler(
    new DirectScene(port, {
      viewport,
      text: {
        displayScale: 1,
        prepare() {},
        metrics: () => {
          throw Error("SDK measurement");
        },
        fontAsset: () => "pkg:/inter.ttf",
        fontFamily: () => "Inter",
      },
      packagedFontMetrics: {
        Inter: {
          units: 2048,
          ascent: 1984,
          descent: -494,
          gap: 0,
          missing: 1344,
          ascii: String.fromCharCode(...advances),
          ranges: [],
        },
      },
    }),
  );
  try {
    const style = { fontSize: 18, alignSelf: "flex-start" as const };
    root.render(
      h(
        "group",
        null,
        h("label", { layout: { scalarText: "Library", style } }),
        h("label", { layout: { scalarText: "Library", style: { ...style, maxWidth: 57 } } }),
      ),
    );
    const [intrinsic, constrained] = port.root.children.find(
      (node) => node.type === "group",
    )!.children;
    expect(intrinsic.fields.width).toBe(58);
    expect(intrinsic.fields.text).toBe("Library");
    expect(constrained.fields.width).toBe(57);
  } finally {
    root.unmount();
  }
});

it("gives intrinsic picker labels enough width for the native line", () => {
  const port = new RecordingSceneGraph();
  // The picker this came from uses Inter Medium at 15 px. Its nominal space advance
  // is 3.999 px, and the native Label uses a full 4 px.
  const advances = new Uint16Array(128);
  for (const [letter, advance] of Object.entries({
    " ": 546,
    ",": 621,
    "-": 947,
    ".": 621,
    P: 1314,
    S: 1323,
    W: 2054,
    Y: 1426,
    a: 1163,
    c: 1182,
    d: 1266,
    e: 1203,
    f: 777,
    g: 1269,
    h: 1232,
    i: 516,
    l: 516,
    n: 1232,
    o: 1237,
    p: 1266,
    r: 792,
    s: 1103,
    t: 697,
    u: 1232,
    v: 1177,
    x: 1141,
    y: 1178,
  }))
    advances[letter.charCodeAt(0)] = advance;
  const measureNative = vi.fn(() => {
    throw Error("SDK measurement");
  });
  const root = createDirectReconciler(
    new DirectScene(port, {
      viewport,
      text: {
        displayScale: 1,
        prepare: measureNative,
        metrics: measureNative,
        fontAsset: () => "pkg:/inter-medium.ttf",
        fontFamily: () => "Inter Medium",
      },
      packagedFontMetrics: {
        "Inter Medium": {
          units: 2048,
          ascent: 1984,
          descent: -494,
          gap: 0,
          missing: 1344,
          ascii: String.fromCharCode(...advances),
          ranges: [[0xb7, String.fromCharCode(621)]],
        },
      },
    }),
  );
  const labels = [
    { text: "Sign out of this device", nativeWidth: 152 },
    { text: "Profiles on this device", nativeWidth: 149 },
    {
      text: "Watch-only access · Your history, your list, your next episode.",
      nativeWidth: 422,
    },
  ];
  try {
    const style = { fontSize: 15, lineHeight: 21, alignSelf: "flex-start" as const };
    root.render(
      h(
        "group",
        null,
        ...labels.map(({ text }) => h("label", { key: text, layout: { scalarText: text, style } })),
      ),
    );
    const children = port.root.children.find((node) => node.type === "group")!.children;
    expect(children.map((node) => node.fields.text)).toEqual(labels.map(({ text }) => text));
    for (const [index, label] of labels.entries())
      expect(children[index].fields.width).toBeGreaterThanOrEqual(label.nativeWidth);
    expect(measureNative).not.toHaveBeenCalled();
  } finally {
    root.unmount();
  }
});

it("fits an intrinsic HD label without widening an authored clip", () => {
  const port = new RecordingSceneGraph();
  const advances = new Uint16Array(128);
  advances["G".charCodeAt(0)] = 1528;
  advances["u".charCodeAt(0)] = 1211;
  advances["e".charCodeAt(0)] = 1194;
  advances["s".charCodeAt(0)] = 1081;
  advances["t".charCodeAt(0)] = 670;
  const scene = new DirectScene(port, {
    viewport,
    uiResolution,
    text: {
      prepare() {},
      metrics: () => {
        throw Error("SDK measurement");
      },
      fontAsset: () => "pkg:/inter.ttf",
      fontFamily: () => "Inter",
    },
    packagedFontMetrics: {
      Inter: {
        units: 2048,
        ascent: 1984,
        descent: -494,
        gap: 0,
        missing: 1344,
        ascii: String.fromCharCode(...advances),
        ranges: [],
      },
    },
  });
  const root = createDirectReconciler(scene);
  try {
    const layout = { scalarText: "Guest", style: { fontSize: 36, alignSelf: "flex-start" } };
    root.render(
      h(
        "group",
        null,
        h("label", { layout }),
        h("label", {
          layout: { ...layout, style: { ...layout.style, maxWidth: 94.5, overflow: "hidden" } },
        }),
      ),
    );
    const [natural, constrained] = port.root.children.find(
      (node) => node.type === "group",
    )!.children;
    // The Stick measured Guest at 64 physical pixels. Its packaged advances
    // add up to 63, which the device marks as ellipsized.
    expect(natural.fields.width).toBeCloseTo(64, 6);
    expect(natural.fields.text).toBe("Guest");
    expect(constrained.fields.width).toBeCloseTo(63, 6);
  } finally {
    root.unmount();
  }
});

it("uses Yoga’s physical pixel grid and paints a device-sized Label below a scaled card", () => {
  const port = new RecordingSceneGraph();
  const probe = vi.fn(() => {
    throw Error("SDK measurement");
  });
  const text = {
    prepare: probe,
    metrics: probe,
    fontAsset: () => "pkg:/body.ttf",
    fontFamily: () => "Body",
  };
  const scene = new DirectScene(port, {
      viewport,
      uiResolution,
      text,
      packagedFontMetrics: {
        Body: {
          units: 100,
          ascent: 75,
          descent: -25,
          gap: 0,
          missing: 50,
          ascii: "2".repeat(128),
          ranges: [],
        },
      },
    }),
    root = createDirectReconciler(scene);
  const placements = new DirectPlacements();
  scene.beforeFields = (dirty, retired) => placements.reserve(dirty, retired);
  scene.published = (dirty, retired) => {
    placements.publish(dirty, retired);
  };
  const style: LayoutStyle = { width: 71.4, height: 30, fontSize: 19, overflow: "hidden" };
  const render = (scale: number) =>
    root.render(
      h(
        "group",
        {
          layout: {
            style: { left: 11.4, top: 5.25, flexDirection: "row", transform: [{ scale }] },
          },
        },
        h("label", { layout: { id: "caption", scalarText: "Play", numberOfLines: 1, style } }),
        h("rectangle", { layout: { style: { width: 35.25, height: 30 } } }),
      ),
    );
  try {
    render(1);
    const parent = port.root.children.find((n) => n.type === "group")!,
      [label, next] = parent.children;
    const font = label.fields.font as SceneNodeRef;
    expect(port.nodes.get(font.id)?.fields.size).toBe(13);
    expect(label.fields.scale).toEqual([1.5, 1.5]);
    const paintWidth = Number(label.fields.width);
    expect(paintWidth).toBeCloseTo(Math.round(paintWidth), 6);
    // At this fractional owner offset Yoga 2 rounds the Label width from its
    // absolute edges and its sibling position from its local edge.
    expect(paintWidth).toBe(47);
    expect(Number((next.fields.translation as number[])[0]) * density).toBe(48);
    expect((label.fields.clippingRect as number[])[2]).toBeCloseTo(paintWidth, 6);
    port.operations.length = 0;
    render(1.25);
    expect(parent.children[0]).toBe(label);
    const magnifiedFont = label.fields.font as SceneNodeRef;
    expect(magnifiedFont).not.toBe(font);
    expect(port.nodes.get(magnifiedFont.id)?.fields.size).toBe(16);
    const reciprocal = 1 / (density * 1.25);
    expect(label.fields.scale).toEqual([reciprocal, reciprocal]);
    expect(
      port.operations.filter((op) => op.node === label.id && op.field === "font"),
    ).toHaveLength(1);
    const location = placements.get("caption")!;
    expect(location.world?.[0]).toBe(1.25);
    expect(location.global.width).toBeCloseTo(location.local.width * 1.25);
    expect(placements.pending("caption")?.global).toEqual(location.global);
    expect(probe).not.toHaveBeenCalled();
  } finally {
    root.unmount();
  }
});

it.each(["multiStyleLabel", "inlineText"])(
  "samples %s at the effective device density under an enlarged group",
  (type) => {
    const port = new RecordingSceneGraph();
    const measureNative = vi.fn(() => {
      throw Error("SDK measurement");
    });
    const face = {
      units: 2048,
      ascent: 1984,
      descent: -494,
      gap: 0,
      missing: 1344,
      ascii: String.fromCharCode(1100).repeat(128),
      ranges: [],
    };
    const root = createDirectReconciler(
      new DirectScene(port, {
        viewport,
        uiResolution,
        text: {
          prepare: measureNative,
          metrics: measureNative,
          fontAsset: (style) => (style.fontWeight === "700" ? "pkg:/bold.ttf" : "pkg:/medium.ttf"),
          fontFamily: (style) => (style.fontWeight === "700" ? "Bold" : "Medium"),
        },
        packagedFontMetrics: { Bold: face, Medium: face },
      }),
    );
    const credit = (scale?: number) =>
      h(
        type,
        {
          layout: {
            numberOfLines: 1,
            style: {
              fontSize: 13,
              lineHeight: 18,
              width: 300,
              ...(scale && { transform: [{ scale }] }),
            },
          },
        },
        h("label", { layout: { scalarText: "Director  ", style: { fontWeight: "700" } } }),
        "Denis Villeneuve",
      );
    const render = (scale: number, x = 0, textScale?: number) =>
      root.render(
        h(
          "group",
          { layout: { style: { transform: [{ scale }, { translateX: x }] } } },
          credit(textScale),
        ),
      );
    try {
      render(2);
      const owner = port.root.children[0].children[0];
      const text = type === "inlineText" ? owner.children[0] : owner;
      expect(text.fields.text).toBe("<s0>Director  </s0><s1>Denis Villeneuve</s1>");
      expect(text.fields.drawingStyles).toMatchObject({
        s0: { fontSize: 17, fontUri: "pkg:/bold.ttf" },
        s1: { fontSize: 17, fontUri: "pkg:/medium.ttf" },
        default: { fontSize: 17 },
      });
      expect(text.fields.height).toBeCloseTo(24);
      expect(text.fields.scale).toEqual([0.75, 0.75]);

      port.operations.length = 0;
      render(2, 10);
      expect(port.operations.filter((operation) => operation.node === text.id)).toHaveLength(0);

      render(1.5);
      expect(text.fields.drawingStyles).toMatchObject({
        s0: { fontSize: 13 },
        s1: { fontSize: 13 },
      });
      expect(text.fields.height).toBeCloseTo(18);
      expect(text.fields.scale ?? [1, 1]).toEqual([1, 1]);

      render(1.5, 0, 2);
      expect(text.fields.drawingStyles).toMatchObject({
        s0: { fontSize: 26 },
        s1: { fontSize: 26 },
      });
      expect(text.fields.height).toBeCloseTo(36);
      expect(text.fields.scale).toEqual(type === "inlineText" ? [0.5, 0.5] : [1, 1]);
      expect(measureNative).not.toHaveBeenCalled();
    } finally {
      root.unmount();
    }
  },
);

it("draws a tracked title at the root density and preserves the bitmap's logical offset and extent", async () => {
  const port = new RecordingSceneGraph(),
    release = vi.fn();
  const acquire = vi.fn(async (_request: TextRasterRequest) => ({
    image: { uri: "ready", width: 33, height: 18, inset: 3, offsetX: 6 },
    release,
  }));
  const scene = new DirectScene(port, {
    viewport,
    uiResolution,
    text: {
      prepare() {},
      metrics: (style) => ({
        lineHeight: Number(style.fontSize),
        width: (s) => (s.length * Number(style.fontSize)) / 2,
      }),
    },
    textRaster: { acquire, dispose() {} },
  });
  const root = createDirectReconciler(scene);
  try {
    root.render(
      h(
        "poster",
        {
          layout: {
            textRaster: true,
            style: { width: 96, height: 36, fontSize: 18, letterSpacing: 1 },
          },
        },
        "Play",
      ),
    );
    const label = port.root.children[0];
    expect(label.fields.text).toBe("Play");
    expect(label.fields.scale).toEqual([1.5, 1.5]);
    const request = acquire.mock.calls[0][0];
    expect(request.display).toMatchObject({ width: 1280, height: 720, scale: density });
    expect(request.metrics.lineHeight).toBe(18);
    await vi.waitFor(() =>
      expect(label.fields.rnrBitmap).toEqual({ uri: "ready", width: 22, height: 12, x: 2, y: -2 }),
    );
  } finally {
    root.unmount();
  }
  expect(release).toHaveBeenCalledTimes(1);
});
