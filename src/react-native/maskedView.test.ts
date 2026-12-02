import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import type { roundedMask } from "../graphics/surfaces";
import type { TextRasterProvider } from "../graphics/textRaster.types";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Image } from "./image";
import MaskedView from "./maskedView";
import { Text, View } from "./primitives";
import { StyleSheet } from "./styleSheet";

function setup(opengl: boolean, textRaster?: TextRasterProvider) {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    graphics: { effects: true, composedMasks: opengl },
    textRaster,
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  const masks = () =>
    [...scene.nodes.values()].filter((node) => node.type === "maskGroup") as RecordedSceneNode[];
  const render = async (maskElement: React.ReactElement, width = 100) => {
    root.render(
      h(
        MaskedView,
        { maskElement, style: { width, height: 50 } },
        h(View, { style: { width: 130, height: 50 } }, h(Text, null, "Masked content")),
      ),
    );
    await root.whenCommitted();
  };
  return { scene, root, masks, render };
}

const png = (name: string) =>
  h(Image, {
    source: { uri: "pkg:/images/" + name + ".png" },
    style: StyleSheet.absoluteFill,
    resizeMode: "stretch",
  });

it("stretches the packaged alpha bitmap and reveals children after both dimensions are known", async () => {
  const f = setup(true);
  try {
    await f.render(png("alpha"));
    expect(f.masks()).toHaveLength(1);
    const [mask] = f.masks();
    expect(mask.fields.maskUri).toBe("pkg:/images/alpha.png");
    expect(mask.fields.maskSize).toEqual([100, 50]);
    expect(mask.children[0].fields.visible).toBe(false);
    f.root.runSync(() => f.scene.emit(mask, "maskBitmapWidth", 16));
    await f.root.whenCommitted();
    expect(mask.children[0].fields.visible).toBe(false);
    f.root.runSync(() => f.scene.emit(mask, "maskBitmapHeight", 8));
    await f.root.whenCommitted();
    expect(mask.children[0].fields.visible).toBe(true);
    await f.render(png("alpha"), 200);
    expect(mask.fields.maskSize).toEqual([200, 50]);
    const content = mask.children[0].children[0];
    await f.render(png("replaced"), 200);
    const [replacement] = f.masks();
    expect(replacement.fields.maskUri).toBe("pkg:/images/replaced.png");
    expect(replacement).toBe(mask);
    expect(replacement.children[0].children[0]).toBe(content);
    expect(replacement.children[0].fields.visible).toBe(true);
  } finally {
    f.root.unmount();
  }
});

it("clips children with the alpha geometry of an absolute-fill opaque rounded View", async () => {
  const acquirePixels = vi.fn(async (mask: ReturnType<typeof roundedMask>) => ({
    image: { uri: "tmp:/rounded-mask.png", width: mask.width, height: mask.height, inset: 0 },
    release() {},
  }));
  const opaqueRoundedView = h(View, {
    style: [
      StyleSheet.absoluteFill,
      { backgroundColor: "rgb(1, 2, 3)", borderTopLeftRadius: 24, borderBottomRightRadius: 12 },
    ],
  });
  const f = setup(true, { acquire: vi.fn(), acquirePixels, dispose() {} });
  try {
    await f.render(opaqueRoundedView);
    expect(acquirePixels).toHaveBeenCalledTimes(1);
    const [{ width, height, pixels }] = acquirePixels.mock.calls[0];
    expect([width, height]).toEqual([100, 50]);
    const alpha = pixels();
    expect(alpha[3]).toBe(0);
    expect(alpha[(width - 1) * 4 + 3]).toBe(255);
    expect(alpha[alpha.length - 1]).toBe(0);
    expect(alpha[(25 * width + 50) * 4 + 3]).toBe(255);
    const [mask] = f.masks();
    expect(mask.fields.maskUri).toBe("tmp:/rounded-mask.png");
    expect(mask.fields.maskSize).toEqual([100, 50]);
    f.root.runSync(() => {
      f.scene.emit(mask, "maskBitmapWidth", width);
      f.scene.emit(mask, "maskBitmapHeight", height);
    });
    await f.root.whenCommitted();
    expect(mask.children[0].fields.visible).toBe(true);
    await f.render(
      h(View, {
        style: [StyleSheet.absoluteFill, { backgroundColor: "transparent", borderRadius: 24 }],
      }),
    );
    expect(f.masks()).toHaveLength(0);
  } finally {
    f.root.unmount();
  }
});

it("preserves the content without attempting arbitrary view capture or a bitmap without OpenGL", async () => {
  for (const [opengl, element] of [
    [false, png("alpha")],
    [true, h(View, null, h(Text, null, "Unsupported mask subtree"))],
    [true, h(View, { style: [StyleSheet.absoluteFill, 12 as never] })],
  ] as const) {
    const f = setup(opengl);
    try {
      await f.render(element);
      expect(f.masks()).toHaveLength(0);
      const labels = [...f.scene.nodes.values()].flatMap(({ fields }) =>
        typeof fields.text === "string" ? [fields.text] : [],
      );
      expect(labels).toEqual(["Masked content"]);
    } finally {
      f.root.unmount();
    }
  }
});

it("places a nested PNG mask in the outer mask coordinate space", async () => {
  const f = setup(true);
  try {
    f.root.render(
      h(
        MaskedView,
        { maskElement: png("outer"), style: { width: 150, height: 100 } },
        h(
          MaskedView,
          {
            maskElement: png("inner"),
            style: { position: "absolute", left: 24, top: 11, width: 80, height: 35 },
          },
          h(Text, null, "Nested"),
        ),
      ),
    );
    await f.root.whenCommitted();
    const inside = f.masks().find(({ fields }) => fields.maskUri === "pkg:/images/inner.png");
    expect(inside?.fields.maskSize).toEqual([80, 35]);
    expect(inside?.fields.maskOffset).toEqual([24, 11]);
  } finally {
    f.root.unmount();
  }
});
