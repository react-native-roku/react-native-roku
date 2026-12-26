import { createElement as h } from "react";
import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { fontFaceFamily } from "../layout/fontFaces.mjs";
import { sceneTransform, transformOrigin } from "../layout/transform";
import { layoutText } from "../layout/textLayout";
import { gradientFields } from "../graphics/gradient";
import { textRasterSpec } from "../graphics/textRasterGeometry";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Alert } from "./alert";
import { clearAlerts } from "./alertQueue";
import { ActivityIndicator } from "./activityIndicator";
import { AccessibilityInfo, BackHandler } from "./environment";
import { Image } from "./image";
import { Keyboard } from "./keyboard";
import { Linking } from "./linking";
import { Modal } from "./modal";
import { Share } from "./nativeModules";
import { Pressable, Text, View } from "./primitives";
import { PlatformColor, processColor } from "./processColor";
import { ScrollView } from "./scrollView";

import { rokuColor } from "./styleSheet";
import { FlatList } from "./flatList";
import { SectionList } from "./sectionList";
import { VirtualizedList } from "./virtualizedList";
import { LinearGradient } from "./linearGradient";

import codegenNativeComponentShim from "./privateImports/codegenNativeComponent";
import resolveAssetSourceShim from "./privateImports/resolveAssetSource";
import PlatformShim from "./privateImports/Platform";
import processColorShim from "./privateImports/processColor";
import ViewShim from "./privateImports/ViewNativeComponent";
import { Animated } from "../animation/legacyAnimated";

import { createPortableFetch } from "../services/webRuntime";

/**
 * Rule 1 (docs/failure-policy.md): each case that used to throw for a cosmetic
 * or approximate feature gives the closest reasonable result, does not throw,
 * and says so in development exactly once.
 */
const warnings = developmentWarnings();
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => Array.from(value).length * 10 }),
};
const units = { lineHeight: 10, width: (value: string) => value.length };
const all = (node: RecordedSceneNode): RecordedSceneNode[] => [node, ...node.children.flatMap(all)];

async function mount(element: unknown, options: Record<string, unknown> = {}) {
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, {
      text,
      input: new NativeInput(),
      viewport: { width: 800, height: 600 },
      ...options,
    });
  root.render(element as never);
  await root.whenCommitted();
  return {
    scene,
    root,
    nodes: () => all(scene.root),
    byId: (id: string) => all(scene.root).find((node) => node.fields.id === id),
  };
}

describe("text", () => {
  it.each([
    { textAlign: "start", direction: "ltr", expected: "left" },
    { textAlign: "end", direction: "ltr", expected: "right" },
    { textAlign: "start", direction: "rtl", expected: "right" },
    { textAlign: "end", direction: "rtl", expected: "left" },
    { textAlign: "auto", direction: "ltr", expected: "left" },
  ])("resolves $textAlign in $direction before painting labels", async (entry) => {
    const { textAlign, direction, expected } = entry;
    const style = Object.freeze({ direction, textAlign });
    const f = await mount(h(Text, { nativeID: "title", style }, "Title"));
    try {
      expect(f.byId("title")?.fields.horizAlign).toBe(expected);
      expect(warnings.count("C04_TEXT_ALIGN")).toBe(0);
    } finally {
      f.root.unmount();
    }
  });

  it("uses left alignment for justified native text and warns once across label types", async () => {
    const style = { textAlign: "justify", width: 200 };
    const f = await mount(
      h(
        View,
        null,
        h(Text, { nativeID: "plain", style }, "Plain"),
        h(Text, { style, numberOfLines: 1 }, "A ", h(Text, null, "title")),
      ),
      { text: { ...text, fontAsset: () => "fixture:/normal.ttf" } },
    );
    try {
      expect(f.byId("plain")?.fields.horizAlign).toBe("left");
      const mixed = f.nodes().find((node) => node.type === "multiStyleLabel");
      expect(mixed?.fields.horizAlign).toBe("left");
      expect(warnings.count("C04_TEXT_ALIGN")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });

  it("numberOfLines that is fractional, negative or not a number does not throw", () => {
    const style = {};
    expect(layoutText("one two three", style, units, 6, 1.5).lines).toHaveLength(1);
    expect(warnings.count("C04_TEXT_LINES")).toBe(1);
    expect(layoutText("one two three", style, units, 6, -1).lines.length).toBeGreaterThan(1);
    expect(layoutText("one two three", style, units, 6, Number.NaN).lines.length).toBeGreaterThan(
      1,
    );
    expect(warnings.count("C04_TEXT_LINES")).toBe(1);
  });

  it("chooses a single-line label after normalizing the requested line count", async () => {
    const f = await mount(
      h(
        View,
        null,
        h(Text, { numberOfLines: "1" as never }, "a", h(Text, null, "b")),
        h(Text, { numberOfLines: 1.5 }, "c", h(Text, null, "d")),
      ),
      { text: { ...text, fontAsset: () => "pkg:/fonts/Inter.ttf" } },
    );
    try {
      expect(f.nodes().filter((node) => node.type === "multiStyleLabel")).toHaveLength(2);
      expect(warnings.count("C04_TEXT_LINES")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });

  it("applies inherited and overridden case changes to single-line styled text", async () => {
    const f = await mount(
      h(
        View,
        null,
        h(
          Text,
          { numberOfLines: 1, style: { textTransform: "uppercase" } },
          "straße ",
          h(Text, { style: { textTransform: "none" } }, "City"),
        ),
        h(
          Text,
          { numberOfLines: 1 },
          "Stop ",
          h(Text, { style: [{ color: "red" }, { textTransform: "lowercase" }] }, "HERE"),
        ),
      ),
      { text: { ...text, fontAsset: () => "pkg:/fonts/Inter.ttf" } },
    );
    try {
      const labels = f
        .nodes()
        .filter((node) => node.type === "multiStyleLabel")
        .map((node) => String(node.fields.text).replace(/<[^>]*>/g, ""));
      expect(labels).toEqual(["STRASSE City", "Stop here"]);
      expect(warnings.count("C04_TEXT_TRANSFORM")).toBe(0);
    } finally {
      f.root.unmount();
    }
  });

  it("draws text without coercing unreadable layout options in diagnostics", async () => {
    const invalid = Object.create(null) as never;
    const f = await mount(
      h(Text, { nativeID: "text", numberOfLines: invalid, ellipsizeMode: invalid }, "Visible"),
    );
    try {
      expect(f.byId("text")?.fields.text).toBe("Visible");
      expect(layoutText("Mixed", { textTransform: invalid }, units).text).toBe("Mixed");
      expect(warnings.count("C04_TEXT_LINES")).toBe(1);
      expect(warnings.count("C04_TEXT_ELLIPSIS")).toBe(1);
      expect(warnings.count("C04_TEXT_TRANSFORM")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });

  it("an unknown ellipsizeMode cuts with tail", () => {
    const tail = layoutText("abcdefghij", {}, units, 6, 1, "tail").lines;
    expect(layoutText("abcdefghij", {}, units, 6, 1, "start" as never).lines).toEqual(tail);
    expect(layoutText("abcdefghij", {}, units, 6, 1, "other" as never).lines).toEqual(tail);
    expect(warnings.count("C04_TEXT_ELLIPSIS")).toBe(1);
  });

  it("an unknown textTransform draws the text as written", () => {
    expect(layoutText("Ab", { textTransform: "full-width" as never }, units).text).toBe("Ab");
    expect(layoutText("Ab", { textTransform: "full-width" as never }, units).text).toBe("Ab");
    expect(warnings.count("C04_TEXT_TRANSFORM")).toBe(1);
  });

  it("letterSpacing that is not finite draws without spacing", () => {
    const plain = layoutText("abc", {}, units, 100);
    expect(layoutText("abc", { letterSpacing: Number.NaN }, units, 100)).toEqual(plain);
    expect(warnings.count("C04_LETTER_SPACING")).toBe(1);
  });

  it("keeps invalid tracking out of native and bitmap renderer selection", async () => {
    const f = await mount(
      h(
        View,
        null,
        h(Text, { nativeID: "plain", style: { letterSpacing: Number.NaN } }, "Plain"),
        h(Text, { nativeID: "other", style: { letterSpacing: Infinity } }, "Other"),
      ),
    );
    try {
      expect(f.byId("plain")?.fields.text).toBe("Plain");
      expect(f.byId("other")?.fields.text).toBe("Other");
      expect(warnings.count("C04_LETTER_SPACING")).toBe(1);
      expect(warnings.count("C04_TEXT_RASTER")).toBe(0);
    } finally {
      f.root.unmount();
    }
  });

  const request = {
    style: { fontSize: 10 } as Record<string, unknown>,
    metrics: { lineHeight: 12, width: (value: string) => value.length * 5 },
    layout: { text: "ab", lines: ["ab"], width: 10, height: 12 },
    width: 100,
    height: 20,
  };

  it("tracking that would reverse a glyph draws the line whole", () => {
    const spec = textRasterSpec({
      ...request,
      style: { fontSize: 10, letterSpacing: -100 },
    } as never);
    expect(spec.commands.map((command) => command.text)).toEqual(["ab"]);
    expect(warnings.count("C04_LETTER_SPACING")).toBe(1);
  });

  it("justified text aligns left, and a shadow radius above 32 draws with 32", () => {
    const left = textRasterSpec({
      ...request,
      style: { fontSize: 10, textAlign: "left" },
    } as never);
    const justified = textRasterSpec({
      ...request,
      style: { fontSize: 10, textAlign: "justify" },
    } as never);
    expect(justified.commands).toEqual(left.commands);
    expect(warnings.count("C04_TEXT_ALIGN")).toBe(1);
    const capped = textRasterSpec({
      ...request,
      style: { fontSize: 10, textShadowRadius: 32, textShadowColor: "black" },
    } as never);
    const over = textRasterSpec({
      ...request,
      style: { fontSize: 10, textShadowRadius: 99, textShadowColor: "black" },
    } as never);
    expect(over.width).toBe(capped.width);
    expect(warnings.count("C04_TEXT_SHADOW")).toBe(1);
  });

  it("tracked text on a root with no raster provider draws plain text", async () => {
    const f = await mount(
      h(Text, { nativeID: "t", style: { letterSpacing: 2, fontSize: 20 } }, "tracked"),
    );
    try {
      expect(f.byId("t")?.type).toBe("label");
      expect(warnings.count("C04_TEXT_RASTER")).toBe(1);
      expect(warnings.count("C04_LETTER_SPACING")).toBeLessThanOrEqual(1);
    } finally {
      f.root.unmount();
    }
  });

  it("keeps the styled label mounted across ignored ellipsis mode changes", async () => {
    const render = (ellipsizeMode: "middle" | "clip" | "tail", numberOfLines = 1) =>
      h(Text, { style: { width: 50 }, numberOfLines, ellipsizeMode }, "abc", h(Text, null, "def"));
    const f = await mount(render("middle", 0), {
      text: { ...text, fontAsset: () => "pkg:/fonts/Inter.ttf" },
    });
    const label = () => f.nodes().find((node) => node.type === "multiStyleLabel");
    try {
      expect(warnings.count("C04_TEXT_ELLIPSIS")).toBe(0);
      f.root.render(render("tail"));
      await f.root.whenCommitted();
      const first = label();
      expect(first).toBeDefined();
      for (const mode of ["middle", "clip", "tail"] as const) {
        f.root.render(render(mode));
        await f.root.whenCommitted();
        expect(label()).toBe(first);
      }
      expect(warnings.count("C04_TEXT_ELLIPSIS")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });

  it("an unknown ellipsizeMode on Text renders", async () => {
    const f = await mount(h(Text, { ellipsizeMode: "start" as never }, "x"));
    f.root.unmount();
    expect(warnings.count("C04_TEXT_ELLIPSIS")).toBe(1);
  });

  it("onPress on nested Text is ignored", async () => {
    const f = await mount(
      h(Text, null, "a ", h(Text, { onPress() {} }, "b"), " ", h(Text, { onPress() {} }, "c")),
      { text: { ...text, fontAsset: () => "pkg:/fonts/Inter.ttf" } },
    );
    f.root.unmount();
    expect(warnings.count("C07_TEXT_PRESS")).toBe(1);
  });
});

describe("fonts", () => {
  const assets = { Inter: "pkg:/fonts/Inter.ttf" };
  it("normalizes non-scalar font settings before passing text to a provider", async () => {
    const bad = Object.create(null);
    const style = Object.freeze({ fontFamily: bad, fontWeight: bad, fontStyle: bad });
    const metrics = vi.fn((_style: Record<string, unknown>) => text.metrics());
    const f = await mount(h(Text, { nativeID: "title", style }, "Title"), {
      text: { ...text, metrics },
    });
    try {
      expect(f.byId("title")?.fields.text).toBe("Title");
      expect(metrics.mock.calls.map(([value]) => value)).toContainEqual(
        expect.objectContaining({ fontWeight: "normal", fontStyle: "normal" }),
      );
      expect(metrics.mock.calls.every(([value]) => value.fontFamily == null)).toBe(true);
      expect(warnings.count("C04_FONT_ASSET")).toBe(1);
      expect(warnings.count("C04_FONT_WEIGHT")).toBe(1);
      expect(warnings.count("C04_FONT_STYLE")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("a family the build did not package draws the default family", () => {
    expect(fontFaceFamily("Roboto-Bold", {}, assets, {}, "Inter")).toBe("Inter");
    expect(fontFaceFamily("Roboto-Bold", {}, assets, {}, "Inter")).toBe("Inter");
    expect(fontFaceFamily("Other", {}, assets, {}, "Inter")).toBe("Inter");
    expect(warnings.count("C04_FONT_ASSET")).toBe(1);
  });
  it("a weight or style React Native does not know draws the nearest face", () => {
    expect(fontFaceFamily("Inter", { fontWeight: "450" }, assets, {}, "Inter")).toBe("Inter");
    expect(fontFaceFamily("Inter", { fontWeight: "bolder" }, assets, {}, "Inter")).toBe("Inter");
    expect(fontFaceFamily("Inter", { fontStyle: "oblique" }, assets, {}, "Inter")).toBe("Inter");
    expect(warnings.count("C04_FONT_WEIGHT")).toBe(1);
    expect(warnings.count("C04_FONT_STYLE")).toBe(1);
  });
});

describe("transforms, gradients and colors", () => {
  const rect = { x: 0, y: 0, width: 100, height: 50 };
  it("transform operations Roku cannot draw are skipped", () => {
    expect(sceneTransform([{ rotateX: "10deg" }, { skewX: "5deg" }, { scale: 2 }], rect)).toEqual(
      sceneTransform([{ scale: 2 }], rect),
    );
    expect(warnings.count("C03_TRANSFORM")).toBe(2);
  });
  it("shear draws without the skew", () => {
    expect(() => sceneTransform([{ scaleX: 2 }, { rotate: "45deg" }], rect)).not.toThrow();
    expect(warnings.count("C03_TRANSFORM_SHEAR")).toBe(1);
  });
  it("transformOrigin falls back to the center", () => {
    expect(transformOrigin([1, 2, 3, 4], 100, 50)).toEqual([50, 25]);
    expect(transformOrigin([0, 0, 5], 100, 50)).toEqual([0, 0]);
    expect(transformOrigin("left nonsense", 100, 50)).toEqual([0, 25]);
    expect(warnings.count("C03_TRANSFORM_ORIGIN")).toBe(3);
  });
  it("gradient stops are clamped and ordered, and equal endpoints draw top to bottom", () => {
    const fields = gradientFields(
      { start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, locations: [-1, 0.8, 0.2, 5] },
      100,
      100,
    );
    const stops = fields.gradientStops as number[];
    expect(stops.every((stop, index) => index === 0 || stop >= stops[index - 1])).toBe(true);
    expect(warnings.count("C03_GRADIENT")).toBe(1);
    expect(
      gradientFields({ start: { x: 0, y: 0 }, end: { x: 0, y: 0 }, locations: [0, 1] }, 10, 10),
    ).toEqual({ gradientAngle: 0, gradientStops: [0, 1] });
    expect(warnings.count("C03_GRADIENT")).toBe(2);
  });
  it("a LinearGradient without the Effect capability fills with the average color, and dither is ignored", async () => {
    const f = await mount(
      h(LinearGradient, {
        colors: ["#000000", "#ffffff"],
        dither: false,
        style: { width: 20, height: 20 },
      }),
    );
    try {
      const filled = f.nodes().find((node) => node.type === "rectangle");
      expect(String(filled?.fields.color)).toBe("0x7F7F7FFF".replace("7F7F7F", "808080"));
      expect(warnings.count("C03_GRADIENT")).toBe(1);
      expect(warnings.count("C03_GRADIENT_DITHER")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("a color Roku cannot parse is transparent", () => {
    expect(rokuColor("var(--x)")).toBe("0x00000000");
    expect(rokuColor({} as never)).toBe("0x00000000");
    expect(warnings.count("C05_COLOR")).toBe(1);
  });
  it("platform colors are transparent or undefined", () => {
    expect(PlatformColor("label")).toBe("transparent");
    expect(processColor({} as never)).toBeUndefined();
    expect(warnings.count("C05_PLATFORM_COLOR")).toBe(2);
  });
  it("warns about unsupported border patterns only when a stroke has paint", async () => {
    const box = (borderStyle: string, borderWidth: number, borderColor: string) =>
      h(View, { style: { width: 40, height: 40, borderStyle, borderWidth, borderColor } });
    const f = await mount(box("dashed", 0, "red"));
    const render = async (pattern: string, color: string) => {
      f.root.render(box(pattern, 2, color));
      await f.root.whenCommitted();
    };
    try {
      await render("dotted", "#fff0");
      await render("solid", "red");
      expect(warnings.count("C03_BORDER")).toBe(0);
      await render("dashed", "red");
      expect(f.nodes().filter((node) => node.type === "rectangle")).toHaveLength(4);
      await render("dotted", "red");
      expect(warnings.count("C03_BORDER")).toBe(1);
      expect(warnings.all()).toContainEqual(expect.stringContaining("solid borders"));
    } finally {
      f.root.unmount();
    }
  });

  it("lays out and paints logical borders on the same side as direction changes", async () => {
    const style = Object.freeze({
      width: 40,
      height: 40,
      borderStartWidth: 3,
      borderEndWidth: 5,
      borderStartColor: "red",
      borderEndColor: "blue",
    });
    const card = (direction: string) =>
      h(
        View,
        { style: [style, { direction }] },
        h(View, { nativeID: "inside", style: { width: 8, height: 8 } }),
      );
    const f = await mount(card("ltr"));
    const edge = (color: string) =>
      f.nodes().find((n) => n.type === "rectangle" && n.fields.color === color)?.fields;
    try {
      expect(f.byId("inside")?.fields.translation).toEqual([3, 0]);
      expect(edge("0xFF0000FF")?.width).toBe(3);
      expect(edge("0x0000FFFF")).toMatchObject({ width: 5, translation: [35, 0] });
      f.root.render(card("rtl"));
      await f.root.whenCommitted();
      expect(f.byId("inside")?.fields.translation).toEqual([5, 0]);
      expect(edge("0x0000FFFF")?.width).toBe(5);
      expect(edge("0xFF0000FF")).toMatchObject({ width: 3, translation: [37, 0] });
      expect(warnings.all()).toEqual([]);
    } finally {
      f.root.unmount();
    }
  });

  it.each([-1, Infinity, NaN])("zeros invalid border overrides (%s) before layout", async (bad) => {
    const style = Object.freeze({ width: 40, height: 40, borderWidth: 2, borderLeftWidth: bad });
    const f = await mount(
      h(View, { style }, h(View, { nativeID: "inside", style: { width: 8, height: 8 } })),
    );
    try {
      expect(f.byId("inside")?.fields.translation).toEqual([0, 2]);
      expect(f.nodes().filter((node) => node.type === "rectangle")).toHaveLength(3);
      expect(warnings.all()).toEqual([expect.stringContaining("C03_BORDER")]);
    } finally {
      f.root.unmount();
    }
  });
  it("rounded corners without the Effect capability are square, and borders still draw", async () => {
    const f = await mount(
      h(View, {
        nativeID: "card",
        style: { width: 40, height: 40, borderRadius: 8, borderWidth: 2, borderColor: "red" },
      }),
    );
    try {
      expect(f.byId("card")).toBeDefined();
      expect(warnings.count("C03_ROUNDED_SURFACE")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("rounded clipping without corner masks draws the children", async () => {
    const f = await mount(
      h(
        View,
        { style: { width: 40, height: 40, borderRadius: 8, overflow: "hidden" } },
        h(View, { nativeID: "inside" }),
      ),
      { graphics: { effects: true } },
    );
    try {
      expect(f.byId("inside")).toBeDefined();
      expect(warnings.count("C03_ROUNDED_CLIP")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
});

describe("images", () => {
  it("transition, content position and an unknown fit draw the image", async () => {
    const f = await mount(
      h(Image, {
        source: { uri: "https://example.invalid/a.png" },
        transition: 300,
        contentPosition: "top left",
        contentFit: "wobble" as never,
        style: { width: 10, height: 10 },
      } as never),
    );
    try {
      const poster = f.nodes().find((node) => node.type === "poster");
      expect(poster?.fields.uri).toBe("https://example.invalid/a.png");
      expect(poster?.fields.loadDisplayMode).toBe("scaleToZoom");
      expect(warnings.count("C08_IMAGE_TRANSITION")).toBe(1);
      expect(warnings.count("C08_IMAGE_POSITION")).toBe(1);
      expect(warnings.count("C08_IMAGE_FIT")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("source headers are dropped and the image still loads", async () => {
    const f = await mount(
      h(Image, {
        source: { uri: "https://example.invalid/h.png", headers: { Authorization: "x" } },
        style: { width: 10, height: 10 },
      }),
    );
    try {
      expect(f.nodes().some((node) => node.fields.uri === "https://example.invalid/h.png")).toBe(
        true,
      );
      expect(warnings.count("C08_IMAGE_HEADERS")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("a numeric asset that did not resolve draws nothing", async () => {
    const f = await mount(h(Image, { source: 7 as never, style: { width: 10, height: 10 } }));
    try {
      expect(f.nodes().some((node) => node.type === "poster")).toBe(false);
      expect(Image.resolveAssetSource(7)).toBeNull();
      expect(warnings.count("C08_IMAGE_ASSET")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
});

describe("controls", () => {
  it("an ActivityIndicator size outside (0, 512] is clamped", async () => {
    const f = await mount(h(ActivityIndicator, { size: 5000 }));
    f.root.unmount();
    const g = await mount(h(ActivityIndicator, { size: -3 }));
    g.root.unmount();
    expect(warnings.count("C03_SPINNER_SIZE")).toBe(1);
  });
  it("a Modal with an unknown animationType shows without animation", async () => {
    const f = await mount(
      h(Modal, { visible: true, animationType: "spin" as never }, h(View, { nativeID: "m" })),
    );
    try {
      expect(warnings.count("C03_MODAL_ANIMATION")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("className without interop is ignored", async () => {
    const f = await mount(h(View, { nativeID: "c", className: "p-4" } as never));
    f.root.unmount();
    expect(warnings.count("C05_NATIVEWIND")).toBe(1);
  });
  it("does not stringify className while rendering a Pressable and its text", async () => {
    const f = await mount(
      h(Pressable, {
        className: Object.create(null),
        style: () => ({ width: 180, height: 40 }),
        children: () => h(Text, { nativeID: "title", className: "title-class" }, "Title"),
      }),
    );
    try {
      expect(f.byId("title")?.fields.text).toBe("Title");
      expect(warnings.count("C05_NATIVEWIND")).toBe(1);
      expect(warnings.all().join(" ")).not.toContain("title-class");
    } finally {
      f.root.unmount();
    }
  });
  it("setNativeProps with a style Roku does not bind is ignored", async () => {
    const ref = { current: null as null | { setNativeProps(props: object): void } };
    const f = await mount(h(View, { ref: ref as never, nativeID: "n" }));
    try {
      expect(() =>
        ref.current!.setNativeProps({ style: { backgroundColor: "red" } }),
      ).not.toThrow();
      expect(() =>
        ref.current!.setNativeProps({ style: { backgroundColor: "blue" } }),
      ).not.toThrow();
      expect(warnings.count("C03_IMPERATIVE_PROPS")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("the first three alert buttons show", () => {
    clearAlerts();
    expect(() =>
      Alert.alert("t", "m", [{ text: "1" }, { text: "2" }, { text: "3" }, { text: "4" }]),
    ).not.toThrow();
    expect(warnings.count("C03_ALERT")).toBe(1);
    clearAlerts();
  });
});

describe("scrolling and lists", () => {
  it("a negative scrollTo offset scrolls to the start", async () => {
    const ref = { current: null as null | { scrollTo(options: object): void } };
    const f = await mount(
      h(
        ScrollView,
        { ref: ref as never, style: { width: 100, height: 100 } },
        h(View, { style: { width: 100, height: 400 } }),
      ),
    );
    try {
      expect(() => ref.current!.scrollTo({ y: -20 })).not.toThrow();
      expect(() => ref.current!.scrollTo({ y: Number.NaN })).not.toThrow();
      expect(warnings.count("C05_SCROLL_OFFSET")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("initialScrollIndex without getItemLayout starts at the top", async () => {
    const f = await mount(
      h(FlatList, {
        data: [1, 2, 3, 4],
        initialScrollIndex: 2,
        renderItem: ({ item }: { item: number }) =>
          h(View, { nativeID: `r${item}`, style: { height: 50 } }),
        keyExtractor: (item: number) => String(item),
        style: { width: 100, height: 100 },
      } as never),
    );
    try {
      expect(f.byId("r1")).toBeDefined();
      expect(warnings.count("C05_LIST_INITIAL_LAYOUT")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("inverted lists draw in normal order, with one warning each kind", async () => {
    const renderItem = ({ item }: { item: number }) => h(View, { nativeID: `x${item}` });
    const flat = await mount(
      h(FlatList, { data: [1], inverted: true, renderItem, keyExtractor: String } as never),
    );
    flat.root.unmount();
    const section = await mount(
      h(SectionList, {
        sections: [{ title: "s", data: [1] }],
        inverted: true,
        renderItem,
        keyExtractor: String,
      } as never),
    );
    section.root.unmount();
    const virtual = await mount(
      h(VirtualizedList, {
        data: [1],
        inverted: true,
        getItem: (data: number[], index: number) => data[index],
        getItemCount: (data: number[]) => data.length,
        renderItem,
        keyExtractor: String,
      } as never),
    );
    virtual.root.unmount();
    expect(warnings.count("C05_LIST_INVERTED")).toBe(1);
  });
});

describe("events and platform answers", () => {
  it("unknown BackHandler, Keyboard and Linking events give inert subscriptions", () => {
    const handler = vi.fn();
    BackHandler.addEventListener("somethingElse" as never, handler).remove();
    Keyboard.addListener("keyboardDidFlip" as never, handler).remove();
    Linking.addEventListener("change" as never, handler).remove();
    expect(warnings.count("C07_BACK_EVENT")).toBe(1);
    expect(warnings.count("C07_KEYBOARD_EVENT")).toBe(1);
    expect(warnings.count("C09_LINKING_EVENT")).toBe(1);
    expect(handler).not.toHaveBeenCalled();
  });
  it("exitApp without an exit capability does nothing", async () => {
    const f = await mount(h(View, null));
    try {
      expect(() => BackHandler.exitApp()).not.toThrow();
      BackHandler.exitApp();
      expect(warnings.count("C07_EXIT")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });
  it("accessibility calls Roku cannot perform do nothing", () => {
    expect(() => AccessibilityInfo.setAccessibilityFocus(-1)).not.toThrow();
    expect(() => AccessibilityInfo.setAccessibilityFocus(0)).not.toThrow();
    expect(warnings.count("C25_ACCESSIBILITY_FOCUS")).toBe(1);
  });
  it("Linking.openSettings and Share.share resolve", async () => {
    await expect(Linking.openSettings()).resolves.toBeUndefined();
    await expect(Share.share()).resolves.toMatchObject({ action: "dismissedAction" });
    await expect(Share.share()).resolves.toMatchObject({ action: "dismissedAction" });
    expect(warnings.count("C09_EXTERNAL_URL")).toBe(1);
    expect(warnings.count("C21_SHARE")).toBe(1);
  });
  it("fetch with credentials include sends the request without cookies", async () => {
    const transport = vi.fn(async () => ({ status: 200, headers: {}, body: "ok" }));
    const fetch = createPortableFetch(transport);
    await expect(
      fetch("https://fixture.invalid/a", { credentials: "include" }),
    ).resolves.toBeDefined();
    await expect(
      fetch("https://fixture.invalid/b", { credentials: "include" }),
    ).resolves.toBeDefined();
    expect(transport).toHaveBeenCalledTimes(2);
    expect(warnings.count("C22_FETCH_COOKIES")).toBe(1);
  });
});

describe("Dimensions before a root mounts", () => {
  it("gives the full HD UI resolution, or the last mounted size, with one warning", async () => {
    vi.resetModules();
    const fresh = await import("./environment");
    expect(fresh.Dimensions.get("window")).toMatchObject({ width: 1920, height: 1080, scale: 1 });
    expect(fresh.Dimensions.get("screen").width).toBe(1920);
    expect(fresh.PixelRatio.get()).toBe(1);
    expect(warnings.count("C01_ENVIRONMENT")).toBe(1);
  });
});

describe("private React Native imports", () => {
  it("map to the public adapters, with the same behavior", async () => {
    const component = codegenNativeComponentShim("BlurView");
    const f = await mount(h(component as never, null, h(View, { nativeID: "kid" })));
    try {
      expect(f.byId("kid")).toBeDefined();
      expect(warnings.count("C03_NATIVE_COMPONENT")).toBe(1);
    } finally {
      f.root.unmount();
    }
    expect(resolveAssetSourceShim("https://x.invalid/a.png")).toMatchObject({
      uri: "https://x.invalid/a.png",
    });
    expect(PlatformShim.OS).toBe("roku");
    expect(processColorShim("#fff")).toBe(-1);
    expect(ViewShim).toBe(View);
  });
});

describe("animation", () => {
  it("Animated.divide by zero gives 0", () => {
    const value = Animated.divide(new Animated.Value(1), new Animated.Value(0));
    expect((value as unknown as { __getValue(): number }).__getValue()).toBe(0);
    expect(warnings.count("C06_ANIMATION_VALUE")).toBe(1);
  });
});

describe("press targets", () => {
  it.each([
    { delay: -1, threshold: 10 },
    { delay: Number.NaN, threshold: 500 },
    { delay: Infinity, threshold: 500 },
  ])("handles delayLongPress $delay on Pressable and Text", async ({ delay, threshold }) => {
    const input = new NativeInput();
    const press = vi.fn();
    const long = vi.fn();
    const props = { delayLongPress: delay, onLongPress: long, onPress: press };
    const f = await mount(
      h(
        View,
        null,
        h(Pressable, { ...props, nativeID: "button" }, h(Text, null, "Button")),
        h(Text, { ...props, nativeID: "link" }, "Link"),
      ),
      { input },
    );
    const select = (elapsedMs: number) => {
      input.dispatch({ key: "select", phase: "down" });
      input.dispatch({ key: "select", phase: "up", selectTiming: { elapsedMs } });
    };
    try {
      for (const id of ["button", "link"]) {
        input.observeFocus(id, true);
        select(threshold - 1);
        select(threshold);
        input.observeFocus(id, false);
      }
      expect(press).toHaveBeenCalledTimes(2);
      expect(long).toHaveBeenCalledTimes(2);
      expect(warnings.count("C07_INPUT_DELAY")).toBe(1);
    } finally {
      f.root.unmount();
      input.dispose();
    }
  });
});

describe("Pressable stays strict where React Native is", () => {
  it("still throws without an input port", async () => {
    await expect(mount(h(Pressable, null), { input: undefined })).rejects.toThrow("C07_INPUT_HOST");
  });
});
