import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { createDirectRoot } from "../direct/root";
import { developmentWarnings } from "../host/degrade.fixture";
import { NativeInput } from "../react-native/NativeInput";
import { Pressable, Text, View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { SdkSceneGraph } from "./SdkSceneGraph";
import { SdkTextMetrics } from "./SdkTextMetrics";
import type { SceneNodeRef } from "./sceneGraph.types";

const probes = vi.hoisted(() =>
  vi.fn(() => {
    throw Error("No native measurements during a direct commit");
  }),
);
vi.mock("@roku-sdk/runtime/font", () => ({ getFontMeasure: probes, whenFontReady: probes }));
const warnings = developmentWarnings();
const face = {
  units: 100,
  ascent: 80,
  descent: -20,
  gap: 0,
  missing: 50,
  ascii: String.fromCharCode(50).repeat(128),
  ranges: [],
};

it.each([
  { when: "first draw", scale: 1 },
  { when: "resume", scale: 1 },
  { when: "first draw", scale: 2 / 3 },
  { when: "resume", scale: 2 / 3 },
])(
  "keeps readable text and observed focus after a firmware drawing Font failure at $when, root density $scale",
  async ({ when, scale }) => {
    probes.mockClear();
    const port = Object.assign(new RecordingSceneGraph(), {
      native: (node: SceneNodeRef) => ({ r: node }),
    });
    const fonts = new SdkTextMetrics(port as unknown as SdkSceneGraph, {
      defaultFamily: "Body",
      assets: { Body: "pkg:/font.ttf" },
    });
    const errors = vi.fn(),
      activate = vi.fn(),
      input = new NativeInput();
    const root = createDirectRoot(port, {
      viewport: { width: 1920, height: 1080 },
      uiResolution: {
        width: 1920 * scale,
        height: 1080 * scale,
        scale,
        pixelScale: [scale, scale],
        offset: [0, 0],
      },
      text: fonts,
      input,
      packagedFontMetrics: { Body: face },
      onError: errors,
    });
    let fail = when === "first draw";
    const set = port.set.bind(port);
    port.set = (ref, key, value) => {
      if (fail && key === "font" && ref.type === "label" && typeof value === "object" && value)
        throw new Error("Invalid Font host object");
      set(ref, key, value);
    };
    const render = (title: string) =>
      root.render(
        h(
          Pressable,
          { nativeID: "play", onPress: activate },
          h(Text, { nativeID: "caption", style: { fontSize: 18 } }, title),
          h(Text, { nativeID: "badge", style: { fontSize: 18 } }, "HD"),
        ),
      );
    const fields = (id: string) => [...port.nodes.values()].find((n) => n.fields.id === id)!.fields;
    try {
      render("Play");
      input.observeFocus("play", true);
      if (when === "resume") {
        expect(fields("caption").font).toBe(fields("badge").font);
        fail = true;
        fonts.invalidatePreparedFonts();
      }
      await root.whenCommitted();
      await vi.waitFor(() => expect(fields("badge").font).toBe("font:SmallestSystemFont"));
      expect(fields("caption")).toMatchObject({ font: "font:SmallestSystemFont", text: "Play" });
      render("Play episode");
      expect(fields("caption").text).toBe("Play episode");
      expect(input.focusedID).toBe("play");
      expect(input.isTargetEnabled("play")).toBe(true);
      expect(input.dispatch({ key: "select", phase: "down" })).toBe(true);
      input.dispatch({ key: "select", phase: "up" });
      expect(activate).toHaveBeenCalledOnce();
      expect(probes).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      expect(warnings.all()).toEqual([expect.stringContaining("C04_FONT_NOT_READY")]);
    } finally {
      root.unmount();
      input.dispose();
      fonts.dispose();
    }
    expect(port.nodes.size).toBe(1);
  },
);

// Inter Regular hmtx values for the caption and ellipsis in the Ultra capture.
const captionAdvances: Readonly<Record<string, number>> = {
  " ": 576,
  "3": 1265,
  S: 1314,
  E: 1231,
  T: 1322,
  h: 1211,
  e: 1194,
  B: 1340,
  o: 1228,
  k: 1124,
  f: 758,
  D: 1478,
  m: 1794,
  i: 496,
};
const interCaption = {
  units: 2048,
  ascent: 1984,
  descent: -494,
  gap: 0,
  missing: 1344,
  ascii: Array.from({ length: 128 }, (_, code) =>
    String.fromCharCode(captionAdvances[String.fromCharCode(code)] ?? 1344),
  ).join(""),
  ranges: [
    [0xb7, String.fromCharCode(590)],
    [0x2026, String.fromCharCode(1770)],
  ] as const,
};

it.each([
  { density: 1, reject: false, hinted: false },
  { density: 1, reject: true, hinted: false },
  { density: 2 / 3, reject: false, hinted: false },
  { density: 2 / 3, reject: true, hinted: false },
  { density: 1, reject: false, hinted: true },
  { density: 1, reject: true, hinted: true },
  { density: 2 / 3, reject: false, hinted: true },
  { density: 2 / 3, reject: true, hinted: true },
])(
  "fits a scaled caption at 19 pt and retains a legible fallback on rejection at density $density, reject=$reject, hinted=$hinted",
  async ({ density, reject, hinted }) => {
    probes.mockClear();
    const port = Object.assign(new RecordingSceneGraph(), {
      native: (node: SceneNodeRef) => ({ r: node }),
    });
    const fonts = new SdkTextMetrics(
      port as unknown as SdkSceneGraph,
      {
        defaultFamily: "Body",
        assets: { Body: "pkg:/font.ttf" },
      },
      Infinity,
      density,
    );
    const caption = "S3 E3 · The Book of Demi";
    // Four wider glyphs add 4 px at 20 pt. The full caption fits at 19 pt
    // and the authored 10 pt. No SDK width stub takes part in selection.
    const widerFace = {
      ...face,
      ascii: Array.from(face.ascii, (advance, code) =>
        "Sek".includes(String.fromCharCode(code)) ? String.fromCharCode(55) : advance,
      ).join(""),
    };
    const scale = 2 / density;
    const width = hinted ? (density === 1 ? 113 : 114) : 120;
    const errors = vi.fn();
    const root = createDirectRoot(port, {
      viewport: { width: 1920, height: 1080 },
      uiResolution: {
        width: 1920 * density,
        height: 1080 * density,
        scale: density,
        pixelScale: [density, density],
        offset: [0, 0],
      },
      text: fonts,
      packagedFontMetrics: { Body: hinted ? interCaption : widerFace },
      onError: errors,
    });
    const pointAttempts: number[] = [];
    const writeBatches = new Set<number>();
    const set = port.set.bind(port);
    port.set = (ref, field, value) => {
      if ((ref.type === "font" && field === "size") || (ref.type === "label" && field === "text"))
        writeBatches.add(port.hostCommits);
      if (ref.type === "font" && field === "size") {
        pointAttempts.push(Number(value));
        if (value === 19 && reject)
          throw new TypeError("Font is not loaded; check its loadStatus (loading or failed)");
      }
      set(ref, field, value);
    };
    try {
      root.render(
        h(
          View,
          { style: { transform: [{ scale }], transformOrigin: [0, 0] } },
          h(
            Text,
            {
              nativeID: "fitted",
              numberOfLines: 1,
              style: { width, height: 13, fontSize: 10, lineHeight: 13 },
            },
            caption,
          ),
        ),
      );
      await root.whenCommitted();
      expect(pointAttempts).toEqual(reject ? [19, 20] : [19]);
      expect(writeBatches.size).toBe(1);
      const label = [...port.nodes.values()].find(({ fields }) => fields.id === "fitted")!;
      expect(label.fields.width).toBe(width * 2);
      const selected = label.fields.font as SceneNodeRef;
      expect(port.nodes.get(selected.id)?.fields.size).toBe(reject ? 20 : 19);
      if (reject) expect(label.fields.text).toMatch(/^S3 E3 .*…$/);
      else expect(label.fields.text).toBe(caption);
      expect(label.fields.visible).toBe(true);
      expect(fonts.usesSystemFont()).toBe(false);
      expect(probes).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
    } finally {
      root.unmount();
      fonts.dispose();
    }
    expect(port.nodes.size).toBe(1);
  },
);
