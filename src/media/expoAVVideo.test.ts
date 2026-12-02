import { createElement, createRef } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { findNodeHandle, type NativeViewHandle } from "../react-native/nativeViewHandle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { requireNativeViewManager } from "../services/expoModulesCore";
import { requireModule } from "../services/expoNativeModules";

const controlledSeekWarnings = developmentWarnings();

it("keeps the mounted decoder live when a controlled Expo AV seek is refused", async () => {
  const scene = new RecordingSceneGraph();
  const renderError = vi.fn();
  const root = createNativeRoot(scene, {
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) },
    viewport: { width: 640, height: 360 },
    onError: renderError,
  });
  const View = requireNativeViewManager("ExpoVideoView") as any;
  const source = { uri: "pkg:/clips/trailer.mp4" };
  const nativeError = new Error("Roku decoder refused the seek");
  const onError = vi.fn().mockRejectedValueOnce(Error("seek observer rejected"));
  const set = scene.set.bind(scene);
  const writer = vi.spyOn(scene, "set").mockImplementation((node, field, value) => {
    if (node.type === "video" && field === "seek" && value === 2) throw nativeError;
    set(node, field, value);
  });
  const render = async (positionMillis?: number, observe = true) => {
    root.render(
      createElement(View, {
        source,
        style: { width: 480, height: 270 },
        status: { shouldPlay: true, positionMillis },
        onError: observe ? onError : undefined,
      }),
    );
    await root.whenCommitted();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  try {
    await render();
    const video = () => [...scene.nodes.values()].find((node) => node.type === "video")!;
    await render(2000);
    expect(writer).toHaveBeenCalledWith(video(), "seek", 2);
    expect(video().fields).toMatchObject({ control: "play" });
    expect(onError).toHaveBeenCalledWith({ nativeEvent: { error: nativeError.message } });
    await render(3000);
    expect(video().fields.seek).toBe(3);
    expect(renderError).not.toHaveBeenCalled();
    expect(controlledSeekWarnings.count("C31_MEDIA_OBSERVER")).toBe(1);
    await render(2000, false);
    expect(controlledSeekWarnings.count("C30_VIDEO_CONTROL")).toBe(1);
    expect(video().fields.control).toBe("play");
  } finally {
    root.unmount();
  }
});

it("reports real Expo AV Video state, reloads the same URI and rejects interrupted or failed requests", async () => {
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, {
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: (s: string) => s.length * 8 }),
      },
      viewport: { width: 640, height: 360 },
    });
  const View = requireNativeViewManager("ExpoVideoView") as any,
    av = requireModule("ExponentAV") as any,
    ref = createRef<NativeViewHandle>();
  const onStatus = vi.fn(),
    source = { uri: "pkg:/clips/trailer.mp4" };
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 10));
    await root.whenCommitted();
  };
  const video = () => [...scene.nodes.values()].find((n) => n.type === "video")!;
  try {
    root.render(
      createElement(View, {
        ref,
        style: { width: 480, height: 270 },
        source,
        status: { shouldPlay: true },
        onStatusUpdate: onStatus,
      }),
    );
    await settle();
    const tag = findNodeHandle(ref.current)!;
    expect(tag).toBeGreaterThan(0);
    const first = video();
    expect(first.fields.content).toMatchObject({ fields: { url: source.uri } });
    scene.emit(first, "state", "playing");
    scene.emit(first, "duration", 5);
    scene.emit(first, "position", 1.5);
    await expect(av.getStatusForVideo(tag)).resolves.toMatchObject({
      isLoaded: true,
      isPlaying: true,
      positionMillis: 1500,
      durationMillis: 5000,
    });
    await expect(
      av.setStatusForVideo(tag, { shouldPlay: false, positionMillis: 2200 }),
    ).resolves.toMatchObject({ shouldPlay: false });
    expect(first.fields).toMatchObject({ control: "pause", seek: 2.2 });
    const loaded = av.loadForVideo(tag, source, { shouldPlay: true, positionMillis: 1700 });
    await settle();
    const replacement = video();
    expect(replacement.id).not.toBe(first.id);
    expect(replacement.fields.content).toMatchObject({ fields: { playStart: 1.7 } });
    scene.emit(replacement, "state", "playing");
    scene.emit(replacement, "duration", 7);
    await expect(loaded).resolves.toMatchObject({ isLoaded: true, durationMillis: 7000 });
    const pending = av.loadForVideo(tag, source, {});
    const rejected = expect(pending).rejects.toThrow(/interrupted/);
    await av.unloadForVideo(tag);
    await rejected;
    const failed = av.loadForVideo(tag, { uri: "ftp://invalid/file.mp4" }, {});
    await expect(failed).rejects.toThrow(/HTTP or packaged/);
    root.unmount();
    await expect(av.getStatusForVideo(tag)).rejects.toThrow(/mounted/);
  } finally {
    root.unmount();
  }
});

const warnings = developmentWarnings();

it("keeps the Expo AV decoder live when notification callbacks reject", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (text: string) => text.length * 8 }),
    },
    viewport: { width: 640, height: 360 },
  });
  const View = requireNativeViewManager("ExpoVideoView") as any;
  const av = requireModule("ExponentAV") as any;
  const ref = createRef<NativeViewHandle>();
  const onLoad = vi.fn().mockRejectedValueOnce(new Error("load notification rejected"));
  const onStatusUpdate = vi.fn().mockRejectedValueOnce(new Error("status notification rejected"));
  try {
    root.render(
      createElement(View, {
        ref,
        source: { uri: "pkg:/clips/trailer.mp4" },
        status: { shouldPlay: true },
        onLoad,
        onStatusUpdate,
      }),
    );
    await root.whenCommitted();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const video = [...scene.nodes.values()].find((node) => node.type === "video")!;
    scene.emit(video, "state", "playing");
    scene.emit(video, "duration", 5);
    scene.emit(video, "position", 1.5);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(onStatusUpdate).toHaveBeenLastCalledWith({
      nativeEvent: expect.objectContaining({ positionMillis: 1500 }),
    });
    await expect(av.getStatusForVideo(findNodeHandle(ref.current))).resolves.toMatchObject({
      isLoaded: true,
      isPlaying: true,
      positionMillis: 1500,
    });
    expect(warnings.count("C31_MEDIA_OBSERVER")).toBe(1);
  } finally {
    root.unmount();
  }
});

it("seeks without reloading the decoder when only the controlled position changes", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) },
    viewport: { width: 640, height: 360 },
  });
  const View = requireNativeViewManager("ExpoVideoView") as any;
  const render = async (uri: string, positionMillis: number) => {
    root.render(
      createElement(View, {
        source: { uri },
        style: { width: 480, height: 270 },
        status: { shouldPlay: true, positionMillis },
      }),
    );
    await root.whenCommitted();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const video = () => [...scene.nodes.values()].find((node) => node.type === "video")!;
  try {
    const original = "pkg:/clips/first.mp4";
    const next = "pkg:/clips/second.mp4";
    await render(original, 1000);
    const decoder = video();
    expect(decoder.fields.content).toMatchObject({ fields: { url: original, playStart: 1 } });
    await render(original, 2500);
    expect(video()).toBe(decoder);
    expect(decoder.fields.seek).toBe(2.5);
    await render(next, 2500);
    expect(scene.nodes.has(decoder.id)).toBe(false);
    expect(video().fields.content).toMatchObject({ fields: { url: next, playStart: 2.5 } });
  } finally {
    root.unmount();
  }
});
