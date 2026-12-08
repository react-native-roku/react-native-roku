import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { BitmapLayer } from "./BitmapLayer";
import type { TextRasterLease } from "./textRaster.types";

const warnings = developmentWarnings();

it("keeps a retired or replaced bitmap lease from escaping its release boundary", async () => {
  const scene = new RecordingSceneGraph();
  const complete: ((lease: TextRasterLease) => void)[] = [];
  const dispose = vi.fn();
  const root = createNativeRoot(scene, {
    viewport: { width: 200, height: 100 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 10, width: () => 8 }) },
    textRaster: {
      async acquire() {
        throw new Error("Unexpected text raster");
      },
      acquirePixels: () => new Promise((resolve) => complete.push(resolve)),
      dispose,
    },
  });
  const render = (identity: string) =>
    root.render(
      createElement(BitmapLayer, {
        identity,
        width: 2,
        height: 2,
        pixels: () => new Uint8Array(16),
      }),
    );
  const acquired: string[] = [];
  try {
    render("old");
    await root.whenCommitted();
    expect(complete).toHaveLength(1);
    render("new");
    await root.whenCommitted();
    expect(complete).toHaveLength(2);
    const image = { uri: "fixture:/bitmap.png", width: 2, height: 2, inset: 0 };
    complete[0]({
      image,
      release() {
        acquired.push("late");
        throw new Error("late release threw");
      },
    });
    complete[1]({
      image,
      async release() {
        acquired.push("current");
        throw new Error("active release rejected");
      },
    });
    await vi.waitFor(() =>
      expect([...scene.nodes.values()].some((node) => node.type === "poster")).toBe(true),
    );
    root.render(null);
    await root.whenCommitted();
    await Promise.resolve();
    expect(acquired).toEqual(["late", "current"]);
    expect(warnings.count("C04_RASTER_RELEASE")).toBe(1);
  } finally {
    root.unmount();
  }
  expect(scene.nodes.size).toBe(1);
  expect(dispose).toHaveBeenCalledOnce();
});
