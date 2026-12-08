import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { angleToPoints } from "../graphics/gradientAngle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import FastImage from "./fastImage";
import LinearGradient from "./reactNativeLinearGradient";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) };

describe("react-native-linear-gradient on Roku", () => {
  it("turns angles into start and end points the way the library does", () => {
    expect(angleToPoints(0)).toEqual({ start: { x: 0.5, y: 1 }, end: { x: 0.5, y: 0 } });
    expect(angleToPoints(90)).toEqual({ start: { x: 0, y: 0.5 }, end: { x: 1, y: 0.5 } });
    expect(angleToPoints(180)).toEqual({ start: { x: 0.5, y: 0 }, end: { x: 0.5, y: 1 } });
    expect(angleToPoints(90, { x: 0.25, y: 0.5 })).toEqual({
      start: { x: -0.25, y: 0.5 },
      end: { x: 0.75, y: 0.5 },
    });
  });

  it("draws the default export with start/end or useAngle through the native gradient", () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      text,
      viewport: { width: 480, height: 270 },
      graphics: { effects: true },
    });
    const effect = () => scene.root.children[0].children[0].children[0];
    try {
      root.render(
        createElement(LinearGradient, {
          colors: ["#000000", "#ffffff"],
          start: { x: 0, y: 0.5 },
          end: { x: 1, y: 0.5 },
          style: { width: 480, height: 270 },
        }),
      );
      expect(effect().fields).toMatchObject({ gradientAngle: 90, gradientStops: [0, 1] });
      root.render(
        createElement(LinearGradient, {
          colors: ["#000000", "#ffffff"],
          useAngle: true,
          angle: 180,
          style: { width: 480, height: 270 },
        }),
      );
      expect(effect().fields).toMatchObject({ gradientAngle: 180 });
    } finally {
      root.unmount();
    }
  });
});

describe("react-native-fast-image on Roku", () => {
  it("draws through a Poster and reports onLoad with the decoded size", () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { text, viewport: { width: 800, height: 600 } });
    const loads: unknown[] = [],
      errors: number[] = [];
    try {
      root.render(
        createElement(FastImage, {
          source: { uri: "https://example.invalid/a.jpg", priority: FastImage.priority.high },
          resizeMode: FastImage.resizeMode.contain,
          style: { width: 160, height: 90 },
          onLoad: (event) => loads.push(event.nativeEvent),
          onError: () => errors.push(1),
        }),
      );
      const poster = [...scene.nodes.values()].find((node) => node.type === "poster")!;
      expect(poster.fields).toMatchObject({ uri: "https://example.invalid/a.jpg", width: 160 });
      scene.emit(poster, "bitmapWidth", 640);
      scene.emit(poster, "bitmapHeight", 360);
      scene.emit(poster, "loadStatus", "ready");
      expect(loads).toEqual([{ width: 640, height: 360 }]);
      root.render(
        createElement(FastImage, {
          source: { uri: "https://example.invalid/missing.jpg" },
          style: { width: 160, height: 90 },
          onError: () => errors.push(1),
        }),
      );
      const next = [...scene.nodes.values()].find((node) => node.type === "poster")!;
      scene.emit(next, "loadStatus", "failed");
      expect(errors).toEqual([1]);
    } finally {
      root.unmount();
    }
    expect(scene.nodes.size).toBe(1);
  });

  it("preloads on the device and clears caches as a no-op", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { text, viewport: { width: 800, height: 600 } });
    try {
      const done = FastImage.preload([{ uri: "https://example.invalid/p.jpg" }, {}]);
      const probe = scene.root.children.find((node) => node.type === "poster")!;
      expect(probe.fields.uri).toBe("https://example.invalid/p.jpg");
      scene.emit(probe, "bitmapWidth", 10);
      scene.emit(probe, "bitmapHeight", 10);
      scene.emit(probe, "loadStatus", "ready");
      await expect(done).resolves.toBeUndefined();
      await expect(FastImage.clearMemoryCache()).resolves.toBeUndefined();
      await expect(FastImage.clearDiskCache()).resolves.toBeUndefined();
    } finally {
      root.unmount();
    }
  });
});
