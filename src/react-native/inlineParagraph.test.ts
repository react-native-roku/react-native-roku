import { createElement } from "react";
import { expect, it } from "vitest";
import { Text, View } from "./primitives";
import { createNativeRoot } from "./createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const text = {
  prepare() {},
  metrics: (style: Record<string, unknown>) => ({
    lineHeight: style.fontFamily === "bold" ? 24 : 20,
    width: (value: string) => Array.from(value).length * (style.fontFamily === "bold" ? 12 : 10),
  }),
  fontAsset: (style: Record<string, unknown>) => `fixture:/${String(style.fontFamily)}.ttf`,
};

// The synthetic provider and the direct engine's packaged face describe the same advances.
const face = {
  units: 1000,
  ascent: 800,
  descent: -200,
  gap: 0,
  missing: 500,
  ascii: String.fromCharCode(500).repeat(128),
  ranges: [],
};

it("wraps across style boundaries with exact fonts, colors and authored line heights", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 300, height: 300 },
    text,
    packagedFontMetrics: { normal: face, bold: face },
  });
  const paragraph = (width: number) =>
    createElement(
      Text,
      {
        nativeID: "paragraph",
        style: { width, fontFamily: "normal", fontSize: 20, lineHeight: 20, color: "white" },
      },
      "aa",
      createElement(
        Text,
        {
          style: { fontFamily: "bold", fontSize: 24, lineHeight: 30, color: "red" },
        },
        "bb",
      ),
      " cc",
    );
  try {
    root.render(paragraph(50));
    await root.whenCommitted();
    const group = scene.root.children[0];
    expect(group.type).toBe("group");
    expect(group.children).toHaveLength(2);
    const [first, second] = group.children;
    expect(first.type).toBe("multiStyleLabel");
    // One spare pixel per run: Roku lays runs out at the screen's scale.
    expect(first.fields).toMatchObject({
      translation: [0, 0],
      width: 50 + 2,
      height: 30,
      wrap: false,
    });
    expect(first.fields.text).toBe("<s0>aa</s0><s1>bb</s1>");
    // `default` is the line's tallest style; without one Roku takes the
    // line's ascent from its system font and draws below the box.
    expect(first.fields.drawingStyles).toEqual({
      s0: { fontUri: "fixture:/normal.ttf", fontSize: 20, color: "0xFFFFFFFF" },
      s1: { fontUri: "fixture:/bold.ttf", fontSize: 24, color: "0xFF0000FF" },
      default: { fontUri: "fixture:/bold.ttf", fontSize: 24, color: "0xFF0000FF" },
    });
    expect(second.fields).toMatchObject({
      translation: [0, 30],
      text: "<s0>cc</s0>",
      height: 20,
      width: 50 + 1,
    });
    // A line declares only its own styles, so a taller style elsewhere in the
    // paragraph cannot lower it.
    expect(second.fields.drawingStyles).toEqual({
      s0: { fontUri: "fixture:/normal.ttf", fontSize: 20, color: "0xFFFFFFFF" },
      default: { fontUri: "fixture:/normal.ttf", fontSize: 20, color: "0xFFFFFFFF" },
    });
    root.render(
      createElement(
        Text,
        {
          nativeID: "paragraph",
          style: { width: 50, fontFamily: "normal", fontSize: 20, lineHeight: 20, color: "blue" },
        },
        "aa",
        createElement(
          Text,
          { style: { fontFamily: "bold", fontSize: 24, lineHeight: 30, color: "red" } },
          "bb",
        ),
        " cc",
      ),
    );
    await root.whenCommitted();
    expect(group.children[0]).toBe(first);
    expect(first.fields.drawingStyles).toMatchObject({ s0: { color: "0x0000FFFF" } });
    root.render(paragraph(150));
    await root.whenCommitted();
    expect(scene.root.children[0]).toBe(group);
    expect(group.children).toHaveLength(1);
    expect(group.children[0]).toBe(first);
    expect(scene.nodes.has(second.id)).toBe(false);
    expect(String(first.fields.text).replace(/<[^>]*>/g, "")).toBe("aabb cc");
    for (let index = 0; index < 20; index++) {
      root.render(paragraph(index % 2 ? 150 : 50));
      await root.whenCommitted();
      expect(scene.nodes.size).toBe(index % 2 ? 3 : 4);
    }
  } finally {
    root.unmount();
  }
  expect(scene.nodes.size).toBe(1);
  expect(scene.listenerCount).toBe(0);
});

it("reserves physical space on both sides of an inline packaged monospace run", async () => {
  const scene = new RecordingSceneGraph();
  const normal = {
    ...face,
    ascii: face.ascii.slice(0, 32) + String.fromCharCode(125) + face.ascii.slice(33),
  };
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height: 100 },
    text: {
      ...text,
      hasFont: (family) => family === "monospace",
      metrics: (style) => ({
        lineHeight: Number(style.fontSize),
        width: (value) =>
          Array.from(value).reduce(
            (width, char) =>
              width +
              (style.fontFamily === "normal" && char === " " ? 2 : Number(style.fontSize) / 2),
            0,
          ),
      }),
    },
    packagedFontMetrics: { normal, monospace: face },
  });
  try {
    root.render(
      createElement(
        Text,
        { style: { fontFamily: "normal", fontSize: 16 } },
        "uses ",
        createElement(
          Text,
          { style: { fontFamily: "monospace", fontSize: 12 } },
          "react-native-reanimated",
        ),
        " library",
      ),
    );
    await root.whenCommitted();
    const runs = scene.root.children[0].children.map((part) => part.fields);
    expect(runs).toMatchObject([
      { text: "<s0>uses</s0>", translation: [0, 0] },
      { text: "<s1>react-native-reanimated</s1>", translation: [4 * 8 + 7, 0] },
      {
        text: "<s0>library</s0>",
        translation: [4 * 8 + 7 + "react-native-reanimated".length * 6 + 7, 0],
      },
    ]);
    const defaults = runs.map((run) => (run.drawingStyles as Record<string, unknown>).default);
    expect(defaults).toEqual([defaults[0], defaults[0], defaults[0]]);
  } finally {
    root.unmount();
  }
});

it("splits extra line height around one nested styled run without moving its layout box", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 300, height: 300 },
    text,
    packagedFontMetrics: { normal: face },
  });
  try {
    for (const [lineHeight, offset] of [
      [28, 4],
      [20, 0],
      [16, 0],
    ]) {
      root.render(
        createElement(
          Text,
          { style: { width: 140, fontFamily: "normal", fontSize: 20, lineHeight } },
          createElement(Text, { style: { color: "red" } }, "src/app.tsx"),
        ),
      );
      await root.whenCommitted();
      const line = scene.root.children[0].children[0];
      expect(line.fields).toMatchObject({
        translation: [0, offset],
        height: Math.max(20, lineHeight),
        text: "<s0>src/app.tsx</s0>",
      });
    }
  } finally {
    root.unmount();
  }
});

it("retains styled ellipsis, explicit blank lines and cleans derived lines with an ancestor", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 300, height: 300 }, text });
  try {
    root.render(
      createElement(
        View,
        null,
        createElement(
          Text,
          {
            numberOfLines: 2,
            style: { width: 25, fontFamily: "normal", fontSize: 20 },
          },
          "aa ",
          createElement(Text, { style: { color: "red" } }, "bb"),
          " cc dd",
        ),
      ),
    );
    await root.whenCommitted();
    const lines = scene.root.children[0].children[0].children;
    expect(lines.map((line) => String(line.fields.text).replace(/<[^>]*>/g, ""))).toEqual([
      "aa",
      "b…",
    ]);
    expect(lines[1].fields.drawingStyles).toMatchObject({ s1: { color: "0xFF0000FF" } });
    root.render(
      createElement(
        Text,
        { style: { width: 100, fontFamily: "normal", fontSize: 20 } },
        "A\n\n",
        createElement(Text, { style: { color: "red" } }, "<B> & C"),
      ),
    );
    await root.whenCommitted();
    const current = scene.root.children[0].children;
    expect(current).toHaveLength(3);
    expect(current[0].fields.text).toBe("<s0>A</s0>");
    expect(current[1].fields.text).toBe("");
    expect(current[2].fields.text).toBe("<s1>&lt;B&gt; &amp; C</s1>");
    expect(scene.nodes.size).toBe(5);
    root.render(null);
    await root.whenCommitted();
    expect(scene.nodes.size).toBe(1);
    root.render(createElement(Text, null, createElement(Text, null)));
    await root.whenCommitted();
    expect(scene.root.children[0].children).toHaveLength(0);
  } finally {
    root.unmount();
  }
});

it("keeps centered and right-aligned mixed lines in place despite the spare width", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 300, height: 300 }, text });
  const lineFor = async (textAlign: "left" | "center" | "right") => {
    root.render(
      createElement(
        Text,
        { style: { width: 100, fontFamily: "normal", fontSize: 20, textAlign } },
        "aa",
        createElement(Text, { style: { fontFamily: "bold", fontSize: 24 } }, "bb"),
      ),
    );
    await root.whenCommitted();
    const { translation, width, horizAlign } = scene.root.children[0].children[0].fields;
    return { translation, width, horizAlign };
  };
  try {
    expect(await lineFor("left")).toEqual({ translation: [0, 0], width: 102, horizAlign: "left" });
    expect(await lineFor("center")).toEqual({
      translation: [-1, 0],
      width: 102,
      horizAlign: "center",
    });
    expect(await lineFor("right")).toEqual({
      translation: [-2, 0],
      width: 102,
      horizAlign: "right",
    });
  } finally {
    root.unmount();
  }
});
