import { createElement, createRef } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { ImageBackground } from "./image";
import type { NativeViewHandle } from "./nativeViewHandle";

it("assigns an independent image ref and applies imageStyle only to the image", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 320, height: 180 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 12, width: () => 0 }) },
  });
  const wrapper = createRef<NativeViewHandle>(),
    image = createRef<NativeViewHandle>();
  try {
    root.render(
      createElement(ImageBackground, {
        ref: wrapper,
        imageRef: image,
        nativeID: "picture",
        source: { uri: "pkg:/image.png" },
        style: { width: 100, height: 55 },
        imageStyle: { opacity: 0.45 },
      }),
    );
    await root.whenCommitted();
    expect(wrapper.current).toBeTruthy();
    expect(image.current).toBeTruthy();
    expect(wrapper.current).not.toBe(image.current);
    expect(image.current?.nativeID).toBe("picture");
    const poster = [...scene.nodes.values()].find((n) => n.fields.id === "picture");
    expect(poster?.fields.opacity).toBe(0.45);
    expect([...scene.nodes.values()].filter((n) => n.fields.opacity === 0.45)).toHaveLength(1);
  } finally {
    root.unmount();
  }
  expect(wrapper.current).toBeNull();
  expect(image.current).toBeNull();
});
