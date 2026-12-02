import { createElement, createRef } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { findNodeHandle, type NativeViewHandle } from "../react-native/nativeViewHandle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { requireNativeViewManager } from "../services/expoModulesCore";
import { requireModule } from "../services/expoNativeModules";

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
    const loaded = av.loadForVideo(tag, source, { shouldPlay: true });
    await settle();
    const replacement = video();
    expect(replacement.id).not.toBe(first.id);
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
