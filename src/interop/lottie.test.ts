import { createElement, createRef } from "react";
import { expect, it, vi } from "vitest";
import { resetDegradedForTests } from "../host/degrade";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text, View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { FileRequest } from "../services/deviceFiles";
import Lottie, { type AnimationObject, type LottieViewRef } from "./lottie";

const animation: AnimationObject = {
  v: "5.7.0",
  fr: 30,
  ip: 0,
  op: 60,
  w: 80,
  h: 60,
  assets: [],
  layers: [],
};

function fixture(
  supported = true,
  request = vi.fn(async (_packet: FileRequest) => undefined),
  deviceFiles = true,
) {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    strictMode: false,
    viewport: { width: 640, height: 360 },
    graphics: { effects: false, animatedImage: supported },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
    ...(deviceFiles
      ? {
          services: {
            files: { request },
            storage: { read: async () => null, write: async () => {} },
            randomUUID: () => "lottie-test",
            randomBytes: (length: number) => new Uint8Array(length),
          },
        }
      : {}),
  });
  const node = () => [...scene.nodes.values()].find((value) => value.type === "RNRAnimatedImage");
  return { scene, node, root, request };
}

it("plays the original Lottie URI and observes native readiness and non-looping completion", async () => {
  const { root, node, scene } = fixture();
  const ref = createRef<LottieViewRef>();
  const loaded = vi.fn(),
    finished = vi.fn(),
    failed = vi.fn();
  try {
    root.render(
      createElement(Lottie, {
        ref,
        source: { uri: "pkg:/first.lottie" },
        style: { width: 200, height: 120 },
        autoPlay: true,
        loop: false,
        resizeMode: "cover",
        onAnimationLoaded: loaded,
        onAnimationFinish: finished,
        onAnimationFailure: failed,
      }),
    );
    await root.whenCommitted();
    const native = node()!;
    expect(native.fields).toMatchObject({
      uri: "pkg:/first.lottie",
      control: "play",
      loadDisplayMode: "scaleToZoom",
      width: 200,
      height: 120,
    });
    scene.emit(native, "animationState", "stop");
    expect(finished).not.toHaveBeenCalled();
    scene.emit(native, "animationState", "first");
    scene.emit(native, "animationState", "decode");
    expect(loaded).toHaveBeenCalledTimes(1);
    root.runSync(() => ref.current!.pause());
    expect(native.fields.control).toBe("pause");
    scene.emit(native, "animationState", "stop");
    expect(finished).not.toHaveBeenCalled();
    root.runSync(() => ref.current!.resume());
    expect(native.fields.control).toBe("play");
    scene.emit(native, "animationState", "decode");
    scene.emit(native, "animationState", "stop");
    scene.emit(native, "animationState", "stop");
    expect(finished).toHaveBeenCalledExactlyOnceWith(false);
    expect(failed).not.toHaveBeenCalled();
  } finally {
    root.unmount();
  }
});

it("stages the JSON source and retires its temporary file on replacement", async () => {
  const { root, node, request } = fixture();
  try {
    root.render(createElement(Lottie, { source: animation, autoPlay: true, loop: true }));
    await expect.poll(() => node()?.fields.uri).toBe("tmp:/rnr-lottie-test.json");
    expect(request.mock.calls[0]?.[0]).toEqual({
      op: "write",
      uri: "tmp:/rnr-lottie-test.json",
      base64: Buffer.from(JSON.stringify(animation)).toString("base64"),
    });
    expect(node()?.fields.control).toBe("loop");
    root.runSync(() => root.render(createElement(Lottie, { source: "pkg:/next.json" })));
    await expect.poll(() => node()?.fields.uri).toBe("pkg:/next.json");
    await expect
      .poll(() => request.mock.calls.at(-1)?.[0])
      .toEqual({
        op: "delete",
        uri: "tmp:/rnr-lottie-test.json",
      });
  } finally {
    root.unmount();
  }
});

it("keeps the screen mounted when AnimatedImage cannot load on this host", async () => {
  const { root, node, scene } = fixture(false);
  const failed = vi.fn();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  resetDegradedForTests();
  vi.stubGlobal("__DEV__", true);
  try {
    root.render(
      createElement(
        View,
        null,
        createElement(Lottie, { source: animation, onAnimationFailure: failed }),
        createElement(Text, null, "Still here"),
      ),
    );
    await expect.poll(() => failed.mock.calls.length).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(node()).toBeUndefined();
    expect([...scene.nodes.values()].some((value) => value.fields.text === "Still here")).toBe(
      true,
    );
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
    warn.mockRestore();
    resetDegradedForTests();
  }
});

it("reports one native decoder error and leaves the surrounding screen active", async () => {
  const { root, node, scene } = fixture();
  const failed = vi.fn();
  const loaded = vi.fn();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  resetDegradedForTests();
  vi.stubGlobal("__DEV__", true);
  try {
    root.render(
      createElement(
        View,
        null,
        createElement(Lottie, {
          source: "pkg:/broken.json",
          autoPlay: true,
          onAnimationFailure: failed,
          onAnimationLoaded: loaded,
        }),
        createElement(Text, null, "Still here"),
      ),
    );
    await root.whenCommitted();
    const element = node()!;
    scene.emit(element, "animationState", "error:bad stream");
    scene.emit(element, "animationState", "error:bad stream");
    scene.emit(element, "animationState", "decode");
    expect(failed).toHaveBeenCalledExactlyOnceWith("bad stream");
    expect(loaded).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect([...scene.nodes.values()].some((value) => value.fields.text === "Still here")).toBe(
      true,
    );
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
    warn.mockRestore();
    resetDegradedForTests();
  }
});

it("keeps a working layout when a decoder-capable host has no temporary file service", async () => {
  const { root, node } = fixture(true, undefined, false);
  const failed = vi.fn();
  try {
    root.render(createElement(Lottie, { source: animation, onAnimationFailure: failed }));
    await expect
      .poll(() => failed.mock.calls[0]?.[0])
      .toBe("This host cannot stage animation files.");
    expect(node()).toBeUndefined();
  } finally {
    root.unmount();
  }
});
