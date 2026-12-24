import { createElement, createRef, StrictMode } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { SceneGraphVideo, type SceneGraphVideoRef } from "./SceneGraphVideo";
import { SceneVideoObserver, type SceneVideoObserverRef } from "./SceneVideoObserver";

const warnings = developmentWarnings();
function fixture() {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
    },
  });
  const ref = createRef<SceneVideoObserverRef>();
  const video = createRef<SceneGraphVideoRef>();
  const events: string[] = [];
  const progress = vi.fn();
  const status = vi.fn();
  const load = vi.fn();
  function Content({ uri }: { uri: string }) {
    return createElement(SceneGraphVideo, {
      ref: video,
      source: { uri, format: "hls", startPosition: 8 },
      onBufferingStatus: status,
      onObservation: ({ kind }) => events.push("view:" + kind),
    });
  }
  async function render(uri: string | null, label = "scope", extra = false) {
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(
          SceneVideoObserver,
          {
            ref,
            onObservation: ({ kind }) => events.push(label + ":" + kind),
            onBufferingProgress: progress,
            onLoad: (event) => {
              events.push("load");
              load(event);
            },
          },
          uri && createElement(Content, { uri }),
          extra &&
            createElement(SceneGraphVideo, { source: { uri: "pkg:/other.mp4", format: "mp4" } }),
        ),
      ),
    );
    await root.whenCommitted();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return [...scene.nodes.values()].find((node) => node.type === "video")!;
  }
  return { root, ref, video, events, scene, render, progress, status, load };
}

it("reports the raw frame synchronously and one load per content generation", async () => {
  const { root, ref, video, events, scene, render, progress, status, load } = fixture();
  try {
    const first = await render("pkg:/one.m3u8");
    expect(ref.current?.hasActiveSource()).toBe(true);
    scene.emit(first, "bufferingStatus", { percentage: 0, prebufferDone: false, actualStart: 7 });
    expect(status).toHaveBeenLastCalledWith({ percentage: 0, prebufferDone: false });
    expect(progress).not.toHaveBeenCalled();
    scene.emit(first, "state", "buffering");
    scene.emit(first, "bufferingStatus", { percentage: 101, actualStart: 3 });
    scene.emit(first, "bufferingStatus", {
      percentage: 52,
      prebufferDone: true,
      actualStart: 7.5,
      url: "private",
    });
    expect(status).toHaveBeenCalledTimes(2);
    expect(status).toHaveBeenLastCalledWith({
      percentage: 52,
      prebufferDone: true,
      actualStart: 7.5,
    });
    expect(progress.mock.calls).toEqual([[52]]);
    expect(load).not.toHaveBeenCalled();
    scene.emit(first, "downloadedSegment", {
      status: 0,
      segType: 0,
      segStart: 5,
      segSize: 20,
      segDuration: 5000,
    });
    expect(ref.current?.getDownloadedTimeRanges()).toEqual([[5, 10]]);
    scene.emit(first, "state", "playing");
    expect(load).toHaveBeenCalledWith({ startPosition: 8, snapshot: { state: "playing" } });
    expect(events).toEqual(["scope:state", "view:state", "scope:state", "view:state", "load"]);
    expect(await render("pkg:/one.m3u8", "latest")).toBe(first);
    video.current?.seek(9);
    scene.emit(first, "positionInfo", { epoch: 0, video: 9 });
    expect(events.slice(-4)).toEqual(["latest:frame", "view:frame", "latest:seek", "view:seek"]);
    expect(load).toHaveBeenCalledTimes(1);
    const next = await render("pkg:/two.m3u8");
    const remove = scene.operations.findIndex(
      (op) => op.node === first.id && op.operation === "remove",
    );
    const stop = scene.operations.findIndex(
      (op) => op.node === first.id && op.field === "control" && op.value === "stop",
    );
    expect(stop).toBeGreaterThanOrEqual(0);
    expect(remove).toBeGreaterThan(stop);
    expect(ref.current?.getDownloadedTimeRanges()).toBeUndefined();
    const count = events.length;
    scene.emit(first, "state", "finished");
    expect(events).toHaveLength(count);
    scene.emit(next, "positionInfo", { epoch: 0, video: 8 });
    expect(load).toHaveBeenLastCalledWith({
      startPosition: 8,
      snapshot: { state: "none", renderedPosition: 8, position: 8 },
    });
    video.current?.stop();
    expect(ref.current?.hasActiveSource()).toBe(false);
    scene.emit(next, "state", "finished");
    expect(events.at(-1)).toBe("view:state");
    video.current?.resume();
    expect(ref.current?.hasActiveSource()).toBe(true);
    await render(null);
    expect(ref.current?.hasActiveSource()).toBe(false);
  } finally {
    root.unmount();
  }
  expect(ref.current).toBeNull();
  expect(scene.listenerCount).toBe(0);
});

it("never mixes two views, even with the same source in independent roots", async () => {
  const a = fixture(),
    b = fixture();
  try {
    const first = await a.render("pkg:/one.m3u8", "a", true);
    const other = await b.render("pkg:/one.m3u8", "b");
    expect(warnings.count("C30_VIDEO_SCOPE")).toBe(1);
    expect(a.ref.current?.hasActiveSource()).toBe(false);
    a.scene.emit(first, "state", "playing");
    expect(a.events).toEqual(["view:state"]);
    expect(b.events).toEqual([]);
    b.scene.emit(other, "state", "paused");
    expect(b.events).toEqual(["b:state", "view:state", "load"]);
    await a.render("pkg:/one.m3u8", "a");
    a.scene.emit(first, "state", "paused");
    expect(a.events.slice(-2)).toEqual(["a:state", "view:state"]);
  } finally {
    a.root.unmount();
    b.root.unmount();
  }
});

it("delivers every observation synchronously to the scope and then to the direct view", async () => {
  const { root, scene, render, events, video } = fixture();
  try {
    const node = await render("pkg:/one.m3u8");
    function check(field: string, value: unknown, ...kinds: string[]) {
      scene.emit(node, field, value);
      // Inspect before yielding. A deferred callback would miss the current native sample.
      expect(events.splice(0)).toEqual(kinds.flatMap((kind) => ["scope:" + kind, "view:" + kind]));
    }
    check("state", "buffering", "state");
    check("duration", 20, "duration");
    video.current?.seek(9);
    check("position", 9, "progress");
    scene.emit(node, "positionInfo", { epoch: 0, video: 9 });
    expect(events.splice(0)).toEqual([
      "scope:frame",
      "view:frame",
      "load",
      "scope:seek",
      "view:seek",
    ]);
    check("state", "error", "error");
    check("errorCode", -3, "error-details");
  } finally {
    root.unmount();
  }
});
