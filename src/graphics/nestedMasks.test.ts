import { createElement, createRef, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { createDirectRoot } from "../direct/root";
import { View } from "../react-native/primitives";
import { Image } from "../react-native/image";
import { ScrollView, type ScrollViewHandle } from "../react-native/scrollView";
import type { roundedMask } from "./surfaces";
import type { TextRasterLease } from "./textRaster.types";

// Roku places the mask of a MaskGroup nested in another MaskGroup from the
// outermost one's origin (OS 16, Roku Ultra). A profile card (a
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

/** A rounded card holding a rounded avatar, like a profile picker. */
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
  it("omits transparent paint behind a full-box picture and keeps the mask when paint appears", async () => {
    const { scene, root, masks } = composedFixture();
    const picture = () =>
      createElement(Image, {
        source: { uri: "pkg:/avatar.png" },
        style: { width: 80, height: 80 },
      });
    const render = (backgroundColor?: string) =>
      root.render(
        clip(
          { width: 80, height: 80, borderRadius: 40, ...(backgroundColor && { backgroundColor }) },
          picture(),
        ),
      );
    try {
      render();
      await root.whenCommitted();
      const direct = process.env.RNR_TEST_ENGINE === "direct";
      const [mask] = masks();
      expect(masks()).toHaveLength(1);
      expect([...scene.nodes.values()].filter(({ type }) => type === "rectangle")).toHaveLength(
        direct ? 0 : 1,
      );
      const poster = [...scene.nodes.values()].find(({ type }) => type === "poster")!;
      expect(poster.fields.width).toBe(80);
      expect(poster.fields.height).toBe(80);
      render("blue");
      await root.whenCommitted();
      expect(masks()).toEqual([mask]);
      expect(scene.nodes.get(poster.id)).toBe(poster);
      expect([...scene.nodes.values()].filter(({ type }) => type === "rectangle")).toHaveLength(1);
    } finally {
      root.unmount();
    }
  });

  it.each([
    { mode: "1080p", outerWidth: 112, outerHeight: 148, avatarSize: 72, movedX: 27 },
    { mode: "720p", outerWidth: 75, outerHeight: 99, avatarSize: 48, movedX: 26.5 },
  ])(
    "activates a queued avatar mask with its frame at $mode",
    async ({ mode, outerWidth, outerHeight, avatarSize, movedX }) => {
      vi.useFakeTimers();
      vi.stubGlobal("__RNR_EXPERIMENT_DIRECT_COMMIT__", true);
      const scene = new RecordingSceneGraph();
      const reply = new Map<number, () => void>();
      const acquirePixels = vi.fn(
        (mask: ReturnType<typeof roundedMask>) =>
          new Promise<TextRasterLease>((resolve) => {
            reply.set(mask.width, () =>
              resolve({
                image: {
                  uri: "fixture:/" + mask.key,
                  width: mask.width,
                  height: mask.height,
                  inset: 0,
                },
                release() {},
              }),
            );
          }),
      );
      const root = createDirectRoot(scene, {
        text,
        viewport: { width: 1920, height: 1080 },
        uiResolution:
          mode === "1080p"
            ? undefined
            : {
                width: 1280,
                height: 720,
                scale: 2 / 3,
                pixelScale: [2 / 3, 2 / 3],
                offset: [0, 0],
              },
        graphics: { effects: true, composedMasks: true },
        textRaster: { acquire: vi.fn(), acquirePixels, dispose() {} },
      });
      try {
        root.render(card());
        await root.whenCommitted();
        const [outer, inner] = [...scene.nodes.values()].filter(
          (node) => node.type === "maskGroup",
        );
        const child = inner.children[0];
        expect(inner.fields.visible).not.toBe(false);
        const insertion = (node: RecordedSceneNode) =>
          scene.operations.findIndex((op) => op.operation === "insert" && op.node === node.id);
        expect(insertion(child)).toBeLessThan(insertion(inner));
        expect(insertion(inner)).toBeLessThan(insertion(outer));
        expect(outer.fields.maskSize).toBeUndefined();
        expect(inner.fields.maskSize).toBeUndefined();
        expect(inner.fields.maskOffset).toBeUndefined();
        reply.get(outerWidth)!();
        await vi.advanceTimersByTimeAsync(1);
        root.runSync(() => {
          scene.emit(outer, "maskBitmapWidth", outerWidth);
          scene.emit(outer, "maskBitmapHeight", outerHeight);
        });
        await vi.advanceTimersByTimeAsync(1700);
        expect(child.fields.visible).toBe(false);
        expect(inner.fields.maskUri).toBeUndefined();
        root.render(card({ transform: [{ translateX: 7 }] }));
        expect(inner.fields.maskOffset).toBeUndefined();
        const before = scene.operations.length;
        reply.get(avatarSize)!();
        await vi.advanceTimersByTimeAsync(1);
        const activation = scene.operations.slice(before).filter((op) => op.node === inner.id);
        expect(activation).toEqual([
          expect.objectContaining({ field: "maskSize", value: [72, 72] }),
          expect.objectContaining({ field: "maskOffset", value: [movedX, 12] }),
          expect.objectContaining({
            field: "maskUri",
            value: expect.stringContaining("rounded-mask"),
          }),
        ]);
        root.runSync(() => {
          scene.emit(inner, "maskBitmapWidth", avatarSize);
          scene.emit(inner, "maskBitmapHeight", avatarSize);
        });
        await root.whenCommitted();
        expect(child.fields.visible).toBe(true);
        expect(inner.children[0]).toBe(child);
      } finally {
        root.unmount();
        vi.unstubAllGlobals();
        vi.useRealTimers();
      }
    },
  );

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
