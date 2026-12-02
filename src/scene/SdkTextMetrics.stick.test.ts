import { createElement as h, useState } from "react";
import { expect, it, vi } from "vitest";
import { mountApplication } from "../application/mountApplication";
import { developmentWarnings } from "../host/degrade.fixture";
import { Pressable, Text, View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { SdkTextMetrics } from "./SdkTextMetrics";
import type { SdkSceneGraph } from "./SdkSceneGraph";
import type { SceneNodeRef } from "./sceneGraph.types";

const sdk = vi.hoisted(() => ({
  height: vi.fn((_node: SceneNodeRef) => 24),
  width: vi.fn((_node: SceneNodeRef, text: string) => text.length * 12),
}));
vi.mock("@roku-sdk/runtime/font", () => ({
  getFontMeasure: () => ({ getOneLineHeight: sdk.height, getOneLineWidth: sdk.width }),
}));
const warnings = developmentWarnings();

it.each(["height", "width"] as const)(
  "keeps title focus and readable text after two firmware font %s failures",
  async (operation) => {
    const scene = Object.assign(new RecordingSceneGraph(), {
      native: (node: SceneNodeRef) => ({ r: node }),
    });
    const fonts = new SdkTextMetrics(scene as unknown as SdkSceneGraph, {
      defaultFamily: "Packaged",
      assets: { Packaged: "pkg:/fonts/regular.ttf" },
    });
    const errors = vi.fn(),
      activate = vi.fn(),
      lostFonts = new Set<SceneNodeRef>();
    const prepare = vi.fn(async () => {
      throw Error("The system face should use a native Label");
    });
    let loseMeasurements = false;
    const style = { fontSize: 19 };
    const readiness = new Set<SceneNodeRef>();
    sdk.height.mockImplementation((node) => {
      if (scene.nodes.get(node.id)?.fields.uri === "font:SystemFontFile")
        throw { message: "TypeError", stack: "Font is not yet loaded" };
      if (operation === "height" && loseMeasurements && readiness.has(node)) {
        lostFonts.add(node);
        throw { message: "TypeError", stack: "Font is not yet loaded" };
      }
      readiness.add(node);
      return 24;
    });
    sdk.width.mockImplementation((node, text) => {
      if (
        operation === "width" &&
        loseMeasurements &&
        scene.nodes.get(node.id)?.fields.uri !== "font:SystemFontFile"
      ) {
        lostFonts.add(node);
        throw { message: "TypeError", stack: "Font is not yet loaded" };
      }
      return text.length * 12;
    });
    function App() {
      const [details, open] = useState(false);
      return h(
        View,
        {},
        h(
          Pressable,
          {
            key: details ? "play" : "card",
            nativeID: details ? "play" : "card",
            hasTVPreferredFocus: true,
            style: { width: 320, height: 80 },
            onPress: () => (details ? activate() : open(true)),
          },
          h(
            Text,
            { nativeID: "heading", style: { ...style, ...(details && { letterSpacing: 1 }) } },
            details ? "Play title" : "Home card",
          ),
        ),
      );
    }
    const app = mountApplication(
      {
        scene,
        viewport: { width: 1280, height: 720 },
        text: fonts,
        textRaster: { acquire: prepare, dispose() {} },
        onError: errors,
      },
      { webRuntime: "host", createContent: () => ({ element: h(App) }) },
    );
    const node = (id: string) => [...scene.nodes.values()].find((n) => n.fields.id === id);
    const press = (id: string) => {
      app.input.observeFocus(id, true);
      expect(app.remote({ key: "select", phase: "down" })).toBe(true);
      app.remote({ key: "select", phase: "up" });
    };
    try {
      await app.whenCommitted();
      loseMeasurements = true;
      press("card");
      await vi.waitFor(() => expect(node("heading")?.fields.text).toBe("Play title"));
      await app.whenCommitted();
      expect(node("roku-error-reload")).toBeUndefined();
      expect(errors).not.toHaveBeenCalled();
      expect(lostFonts.size).toBe(2);
      expect(app.input.isTargetEnabled("card")).toBe(false);
      expect(app.input.isTargetEnabled("play")).toBe(true);
      const fallback = fonts.font(style);
      expect(scene.nodes.get(fallback.id)?.fields).toMatchObject({
        uri: "font:SystemFontFile",
        size: 19,
      });
      expect(node("heading")?.fields.font).toEqual(fallback);
      expect(prepare).not.toHaveBeenCalled();
      expect(warnings.all()).toEqual([expect.stringContaining("C04_FONT_NOT_READY")]);
      press("play");
      expect(activate).toHaveBeenCalledOnce();
    } finally {
      await app.dispose();
      fonts.dispose();
    }
    expect(scene.nodes.size).toBe(1);
    expect(scene.listenerCount).toBe(0);
  },
);
