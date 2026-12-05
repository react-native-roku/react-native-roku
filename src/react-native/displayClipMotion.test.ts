import { createElement as h } from "react";
import { expect, it } from "vitest";
import { FontResources } from "../layout/FontResources";
import { resolveUiResolution } from "../scene/uiResolution";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Text, View } from "./primitives";

it.each(["transform", "layout"] as const)(
  "snaps a retained scaled clip after ancestor %s movement",
  async (kind) => {
    const scene = new RecordingSceneGraph();
    const screen = { width: 1280, height: 720 };
    const uiResolution = resolveUiResolution(screen, screen)!.resolution;
    const text = new FontResources(
      scene,
      {
        async ready() {},
        metrics: (font) => {
          const size = Number(scene.nodes.get(font.id)?.fields.size);
          return { lineHeight: size, width: (value) => value.length * size * 0.5 };
        },
      },
      { defaultFamily: "Face", assets: { Face: "pkg:/fonts/Face.ttf" } },
    );
    const root = createNativeRoot(scene, {
      viewport: { width: 1920, height: 1080 },
      uiResolution,
      text,
    });
    async function render(translateX: number, expected: number) {
      root.render(
        h(
          View,
          {
            style:
              kind === "transform"
                ? { transform: [{ translateX }, { scale: 2 }], transformOrigin: "left top" }
                : { left: translateX, transform: [{ scale: 2 }], transformOrigin: "left top" },
          },
          h(
            Text,
            {
              nativeID: "moving",
              numberOfLines: 1,
              style: { width: 35.34, height: 18, overflow: "hidden", fontSize: 14 },
            },
            "Play",
          ),
        ),
      );
      await root.whenCommitted();
      const label = [...scene.nodes.values()].find((node) => node.fields.id === "moving")!;
      expect((label.fields.clippingRect as number[])[2]).toBeCloseTo(expected);
    }
    try {
      await render(0, 47);
      await render(0.675, 48);
      await render(0, 47);
    } finally {
      root.unmount();
      text.dispose();
    }
  },
);
