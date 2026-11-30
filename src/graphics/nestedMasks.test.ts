import { createElement, createRef, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { View } from "../react-native/primitives";
import { ScrollView, type ScrollViewHandle } from "../react-native/scrollView";
import type { roundedMask } from "./surfaces";

// Roku places the mask of a MaskGroup nested in another MaskGroup from the
// outermost one's origin (OS 16, Roku Ultra). A Player profile card (a
// rounded card holding a rounded avatar) showed the avatar unclipped at three
// corners, with its lower right cut away, until nested masks were placed in
// the outermost mask's space.

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: () => 10 }),
};

function composedFixture() {
  const scene = new RecordingSceneGraph();
  const acquirePixels = vi.fn(async (mask: ReturnType<typeof roundedMask>) => ({
    image: { uri: "fixture:/" + mask.key, width: mask.width, height: mask.height, inset: 0 },
    release() {},
  }));
  const root = createNativeRoot(scene, {
    text,
    viewport: { width: 800, height: 600 },
    graphics: { effects: true, composedMasks: true },
    textRaster: { acquire: vi.fn(), acquirePixels, dispose() {} },
  });
  const masks = () =>
    [...scene.nodes.values()].filter((node) => node.type === "maskGroup") as RecordedSceneNode[];
  return { scene, root, masks };
}

const clip = (style: Record<string, unknown>, ...children: ReactNode[]) =>
  createElement(View, { style: { overflow: "hidden", ...style } }, ...children);

/** A rounded card holding a rounded avatar, like Player's profile picker. */
const card = (avatarStyle: Record<string, unknown> = {}, between?: Record<string, unknown>) => {
  const avatar = clip(
    { width: 72, height: 72, borderRadius: 16, ...avatarStyle },
    createElement(View, { style: { width: 72, height: 72 } }),
  );
  return clip(
    { width: 112, height: 148, borderRadius: 8, paddingLeft: 20, paddingTop: 12 },
    between ? createElement(View, { style: between }, avatar) : avatar,
  );
};

describe("nested rounded clipping", () => {
  it("places a nested composed mask from the outermost mask's origin", async () => {
    const f = composedFixture();
    try {
      f.root.render(card());
      await f.root.whenCommitted();
      const [outer, inner] = f.masks();
      expect(outer.fields.maskSize).toEqual([112, 148]);
      expect(outer.fields.maskOffset).toBeUndefined();
      expect(inner.fields.maskSize).toEqual([72, 72]);
      expect(inner.fields.maskOffset).toEqual([20, 12]);
    } finally {
      f.root.unmount();
    }
  });

  it("ignores a scale above the outermost mask and applies one between the masks", async () => {
    const f = composedFixture();
    try {
      f.root.render(createElement(View, { style: { transform: [{ scale: 2 }] } }, card()));
      await f.root.whenCommitted();
      let [, inner] = f.masks();
      expect(inner.fields.maskSize).toEqual([72, 72]);
      expect(inner.fields.maskOffset).toEqual([20, 12]);

      // A 72x72 box scaled 2x about its center starts 36 units up and left.
      f.root.render(card({}, { width: 72, height: 72, transform: [{ scale: 2 }] }));
      await f.root.whenCommitted();
      [, inner] = f.masks();
      expect(inner.fields.maskSize).toEqual([144, 144]);
      expect(inner.fields.maskOffset).toEqual([20 - 36, 12 - 36]);
    } finally {
      f.root.unmount();
    }
  });

  it("moves a nested mask with a scroll between it and the outermost mask", async () => {
    const f = composedFixture();
    const scroller = createRef<ScrollViewHandle>();
    try {
      f.root.render(
        clip(
          { width: 300, height: 100, borderRadius: 8 },
          createElement(
            ScrollView,
            { ref: scroller, horizontal: true, style: { width: 300, height: 100 } },
            createElement(View, { style: { width: 200, height: 72 } }),
            clip({ width: 72, height: 72, borderRadius: 16 }),
            createElement(View, { style: { width: 400, height: 72 } }),
          ),
        ),
      );
      await f.root.whenCommitted();
      const inner = f.masks()[1];
      expect(inner.fields.maskOffset).toEqual([200, 0]);
      f.root.runSync(() => scroller.current!.scrollTo({ x: 150, animated: false }));
      await f.root.whenCommitted();
      expect(f.masks()[1]).toBe(inner);
      expect(inner.fields.maskOffset).toEqual([50, 0]);
    } finally {
      f.root.unmount();
    }
  });

  it("shifts nested corner masks by the nested clip's origin", async () => {
    const corners = (nested: boolean) => {
      const scene = new RecordingSceneGraph();
      const root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 600 },
        graphics: {
          effects: true,
          cornerMasks: ["pkg:/c0.png", "pkg:/c1.png", "pkg:/c2.png", "pkg:/c3.png"],
        },
      });
      const avatar = clip({ width: 72, height: 72, borderRadius: 16 });
      root.render(
        nested
          ? clip(
              { width: 112, height: 148, borderRadius: 8, paddingLeft: 20, paddingTop: 12 },
              avatar,
            )
          : avatar,
      );
      const masks = [...scene.nodes.values()].filter((node) => node.type === "maskGroup");
      const offsets = masks.slice(-4).map((node) => node.fields.maskOffset as number[]);
      root.unmount();
      return offsets;
    };
    const alone = corners(false),
      nested = corners(true);
    expect(nested).toEqual(alone.map(([x, y]) => [x + 20, y + 12]));
  });
});
