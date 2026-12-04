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

it.each(["height", "width", "readiness"] as const)(
  "keeps title focus and readable text after a firmware font %s failure",
  async (operation) => {
    const scene = Object.assign(new RecordingSceneGraph(), {
      native: (node: SceneNodeRef) => ({ r: node }),
    });
    const fonts = new SdkTextMetrics(
      scene as unknown as SdkSceneGraph,
      {
        defaultFamily: "Packaged",
        assets: { Packaged: "pkg:/fonts/regular.ttf" },
        timeoutMs: 2000,
      },
      40,
    );
    const errors = vi.fn(),
      activate = vi.fn(),
      lostFonts = new Set<SceneNodeRef>();
    const prepare = vi.fn(async () => {
      throw Error("The system face should use a native Label");
    });
    let loseMeasurements = false;
    const style = { fontSize: 19 };
    const titleSize = operation === "readiness" ? 21 : style.fontSize;
    const readiness = new Set<SceneNodeRef>();
    sdk.height.mockImplementation((node) => {
      if (fonts.usesSystemFont()) throw Error("Fallback must not measure any native Font object");
      if (operation === "readiness" && loseMeasurements) return 0;
      if (operation === "height" && loseMeasurements && readiness.has(node)) {
        lostFonts.add(node);
        throw { message: "TypeError", stack: "Font is not yet loaded" };
      }
      readiness.add(node);
      return 24;
    });
    sdk.width.mockImplementation((node, text) => {
      if (operation === "width" && loseMeasurements && !fonts.usesSystemFont()) {
        lostFonts.add(node);
        throw { message: "TypeError", stack: "Invalid Font host object" };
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
            {
              nativeID: "heading",
              style: details ? { fontSize: titleSize, letterSpacing: 1 } : style,
            },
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
      fonts.markInteractive();
      loseMeasurements = true;
      press("card");
      await vi.waitFor(() => expect(node("heading")?.fields.text).toBe("Play title"), {
        timeout: 800,
      });
      await app.whenCommitted();
      expect(node("roku-error-reload")).toBeUndefined();
      expect(errors).not.toHaveBeenCalled();
      if (operation !== "readiness") expect(lostFonts.size).toBe(2);
      expect(app.input.isTargetEnabled("card")).toBe(false);
      expect(app.input.isTargetEnabled("play")).toBe(true);
      expect(node("heading")?.fields.font).toEqual("font:SmallestSystemFont");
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

it.each([720, 1080, 2160])(
  "keeps the text and Play target after font loss on a %ip UI",
  async (height) => {
    const scene = Object.assign(new RecordingSceneGraph(), {
      native: (node: SceneNodeRef) => ({ r: node }),
    });
    const scale = height / 1080;
    const set = scene.set.bind(scene);
    const observations = vi.fn((text: string) => ({
      width: text === "Play" ? 52 : 180,
      height: 36,
    }));
    scene.set = (ref, field, value) => {
      set(ref, field, value);
      if (ref.type !== "RNRSystemLabelMetrics" || field !== "request") return;
      const { labels } = JSON.parse(String(value)) as { labels: { text: string }[] };
      queueMicrotask(() =>
        scene.emit(
          ref,
          "reply",
          JSON.stringify({ ok: true, value: labels.map((label) => observations(label.text)) }),
        ),
      );
    };
    const fonts = new SdkTextMetrics(
      scene as unknown as SdkSceneGraph,
      { defaultFamily: "Body", assets: { Body: "pkg:/fonts/body.ttf" } },
      Infinity,
      scale,
      scale !== 1 ? "RNRSystemLabelMetrics" : undefined,
    );
    fonts.recoverReadiness(new Error("Invalid Font host object"), true);
    const errors = vi.fn();
    const app = mountApplication(
      {
        scene,
        text: fonts,
        viewport: { width: 1920, height: 1080 },
        ...(scale !== 1 && {
          uiResolution: {
            width: 1920 * scale,
            height,
            scale,
            pixelScale: [scale, scale] as const,
            offset: [0, 0] as const,
          },
        }),
        onError: errors,
      },
      {
        webRuntime: "host",
        createContent: () => ({
          element: h(
            View,
            { style: { width: 960, height: 540, transform: [{ scale: 2 }] } },
            h(
              Pressable,
              { nativeID: "play", hasTVPreferredFocus: true },
              h(
                Text,
                {
                  nativeID: "caption",
                  style: {
                    fontSize: 14,
                    lineHeight: 18,
                    alignSelf: "flex-start",
                    overflow: "hidden",
                  },
                },
                "Play",
              ),
            ),
          ),
        }),
      },
    );
    try {
      await app.whenCommitted();
      expect(errors).not.toHaveBeenCalled();
      expect(app.input.isTargetEnabled("play")).toBe(true);
      const caption = [...scene.nodes.values()].find((n) => n.fields.id === "caption")!;
      expect(caption.fields.text).toBe("Play");
      if (scale === 1) {
        expect(observations).not.toHaveBeenCalled();
        expect(caption.fields.font).toBe("font:SmallestSystemFont");
      } else {
        // The commit has issued. A direct Label receives its size in a later
        // node-local paint, which must be observable before checking its clip.
        await vi.waitFor(() => {
          expect(observations).toHaveBeenCalledWith("Play");
          expect((caption.fields.clippingRect as number[])[3]).toBeGreaterThanOrEqual(36 - 1e-6);
        });
        expect(caption.fields.wrap).toBe(false);
        const clip = caption.fields.clippingRect as number[];
        expect(clip[2]).toBeGreaterThanOrEqual(52 - 1e-6);
        const physicalScale = 2 * scale * (caption.fields.scale as number[])[0];
        const advance = 4 * 0.62 * Math.round(14 * 2 * scale);
        // Direct rounds the measured text box on the root pixel grid, then
        // the card's 2x compositor transform scales those pixels together.
        const expectedWidth =
          process.env.RNR_TEST_ENGINE === "direct"
            ? 2 * Math.ceil(advance / 2)
            : Math.round(advance);
        expect(clip[2] * physicalScale).toBeCloseTo(expectedWidth, 6);
        expect(fonts.fontAsset({ fontWeight: "bold" })).toBe("font:BoldSystemFontFile");
      }
    } finally {
      await app.dispose();
      fonts.dispose();
    }
  },
);
