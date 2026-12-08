import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { Text } from "./primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { TextRasterLease, TextRasterProvider } from "../graphics/textRaster.types";

it("keeps raster leases through commit, retires superseded preparation, and preserves transform geometry", async () => {
  const pending: Array<(lease: TextRasterLease) => void> = [],
    disposed = vi.fn();
  const raster: TextRasterProvider = {
    acquire: () => new Promise((resolve) => pending.push(resolve)),
    dispose: disposed,
  };
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, {
      textRaster: raster,
      viewport: { width: 300, height: 200 },
      text: {
        prepare() {},
        metrics: () => ({
          lineHeight: 20,
          width: (value) => value.length * 10,
        }),
      },
    });
  const element = (text: string) =>
    createElement(
      Text,
      {
        style: {
          fontSize: 20,
          width: 100,
          height: 20,
          letterSpacing: 1,
          transform: [{ translateX: 8 }, { scale: 2 }],
        },
      },
      text,
    );
  root.render(element("old"));
  root.render(element("new"));
  const oldRelease = vi.fn(),
    liveRelease = vi.fn();
  pending[0]({
    image: { uri: "fixture:/old.png", width: 106, height: 26, inset: 3 },
    release: oldRelease,
  });
  await Promise.resolve();
  expect(oldRelease).toHaveBeenCalledTimes(1);
  const direct = process.env.RNR_TEST_ENGINE === "direct";
  const caption = scene.root.children[0];
  if (direct) {
    expect(caption.fields.text).toBe("new");
    expect(caption.fields.visible).not.toBe(false);
  } else {
    expect(scene.nodes.size).toBe(1);
  }
  pending[1]({
    image: { uri: "fixture:/new.png", width: 60, height: 26, inset: 3, offsetX: 23 },
    release: liveRelease,
  });
  await root.whenCommitted();
  if (direct) {
    await vi.waitFor(() =>
      expect(caption.fields.rnrBitmap).toEqual({
        uri: "fixture:/new.png",
        width: 60,
        height: 26,
        x: 20,
        y: -3,
      }),
    );
    expect(scene.root.children[0]).toBe(caption);
    expect(caption.fields).toMatchObject({
      width: 100,
      height: 20,
      translation: [8, 0],
      scale: [2, 2],
    });
  } else {
    expect(scene.root.children[0].fields).toMatchObject({
      uri: "fixture:/new.png",
      width: 60,
      height: 26,
      translation: [28, -3],
      scaleRotateCenter: [30, 13],
      scale: [2, 2],
    });
  }
  expect(liveRelease).not.toHaveBeenCalled();
  root.unmount();
  expect(liveRelease).toHaveBeenCalledTimes(1);
  expect(disposed).toHaveBeenCalledTimes(1);
  expect(scene.nodes.size).toBe(1);
});

it("draws tracked text as plain text when the root has no raster provider", async () => {
  const error = vi.fn(),
    scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, {
      onError: error,
      viewport: { width: 300, height: 200 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: () => 10 }),
      },
    });
  root.render(createElement(Text, { style: { fontSize: 20, letterSpacing: 1 } }, "tracked"));
  await expect(root.whenCommitted()).resolves.toBeUndefined();
  expect(error).not.toHaveBeenCalled();
  expect([...scene.nodes.values()].some((node) => node.type === "label")).toBe(true);
  root.unmount();
  expect(scene.nodes.size).toBe(1);
});

it("uses the consumer's resolved default font for tracked text", async () => {
  const scene = new RecordingSceneGraph();
  const families: string[] = [];
  const root = createNativeRoot(scene, {
    viewport: { width: 300, height: 200 },
    text: {
      prepare() {},
      fontFamily: (style) => String(style.fontFamily ?? "ConsumerFont"),
      metrics: () => ({ lineHeight: 20, width: (value) => value.length * 10 }),
    },
    textRaster: {
      dispose() {},
      async acquire(request) {
        families.push(String(request.style.fontFamily));
        return {
          image: {
            uri: "fixture:/custom-font",
            width: request.width,
            height: request.height,
            inset: 0,
          },
          release() {},
        };
      },
    },
  });
  root.render(createElement(Text, { style: { fontSize: 20, letterSpacing: 1 } }, "Portable"));
  await root.whenCommitted();
  expect(families).toEqual(["ConsumerFont"]);
  root.unmount();
});
