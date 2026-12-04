import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { createDirectRoot } from "../direct/root";
import { developmentWarnings } from "../host/degrade.fixture";
import { NativeInput } from "../react-native/NativeInput";
import { Pressable, Text } from "../react-native/primitives";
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
