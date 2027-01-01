import { createElement, createRef, StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { SceneGraphAudio } from "./SceneGraphAudio";
import { SceneGraphVideo, type SceneGraphVideoRef } from "./SceneGraphVideo";
import { createVideoSession, type VideoObservation } from "./videoSession";

const text = {
  prepare() {},
  metrics: () => ({
    lineHeight: 20,
    width: (value: string) => value.length * 7,
  }),
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
describe("native media mechanics (host observations, no decoder qualification)", () => {
  it("does not acknowledge a seek from the frame that prompted it", () => {
    const events: VideoObservation[] = [];
    const session = createVideoSession((event) => {
      events.push(event);
      if (event.kind === "frame") session.seek(5);
    });
    session.seek(5);
    session.observe("positionInfo", { epoch: 0, video: 5 });
    expect(events.map((event) => event.kind)).toEqual(["frame"]);
    session.observe("positionInfo", { epoch: 0, video: 5.2 });
    expect(events.at(-1)).toMatchObject({ kind: "seek", seekTime: 5 });
  });

  it("restores an earlier pending seek when the decoder refuses a replacement", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
    const ref = createRef<SceneGraphVideoRef>();
    const events: VideoObservation[] = [];
    try {
      root.render(
        createElement(SceneGraphVideo, {
          ref,
          source: { uri: "https://fixture.invalid/movie.mp4", format: "mp4" },
          onObservation: (event) => events.push(event),
        }),
      );
      await root.whenCommitted();
      await tick();
      const video = [...scene.nodes.values()].find((node) => node.type === "video")!;
      ref.current!.seek(4);
      vi.spyOn(scene, "set").mockImplementationOnce(() => {
        throw Error("seek refused");
      });
      expect(() => ref.current!.seek(12)).toThrow("seek refused");
      scene.emit(video, "positionInfo", { epoch: 0, video: 12 });
      scene.emit(video, "positionInfo", { epoch: 0, video: 4 });
      expect(
        events.filter((event) => event.kind === "seek").map((event) => event.seekTime),
      ).toEqual([4]);
    } finally {
      root.unmount();
    }
  });

  it("observes late bounded error fields once per failure and excludes retired source callbacks", async () => {
    const scene = new RecordingSceneGraph(),
      events: VideoObservation[] = [];
    const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
    const render = async (path: string) => {
      root.render(
        createElement(SceneGraphVideo, {
          source: { uri: `https://fixture.invalid/${path}`, format: "hls" },
          onObservation: (event) => events.push(event),
        }),
      );
      await root.whenCommitted();
      await tick();
      return [...scene.nodes.values()].find((node) => node.type === "video")!;
    };
    try {
      const old = await render("one.m3u8");
      scene.emit(old, "state", "error");
      scene.emit(old, "errorCode", -3);
      scene.emit(old, "errorInfo", {
        category: "http",
        errcode: 503,
        dbgmsg: "private-token",
        source: "private-url",
      });
      scene.emit(old, "state", "error");
      expect(events.map((event) => event.kind)).toEqual([
        "error",
        "error-details",
        "error-details",
      ]);
      expect(events.at(-1)?.snapshot).toMatchObject({
        error: { nativeCode: -3, internalCode: 503, category: "http" },
      });
      expect(JSON.stringify(events)).not.toMatch(/private-token|private-url/);
      const current = await render("two.m3u8"),
        count = events.length;
      scene.emit(old, "errorCode", -9);
      scene.emit(old, "errorInfo", { errcode: 401 });
      scene.emit(old, "state", "error");
      expect(events).toHaveLength(count);
      scene.emit(current, "state", "error");
      expect(events.at(-1)).toEqual({ kind: "error", snapshot: { state: "error" } });
    } finally {
      root.unmount();
    }
    expect(scene.nodes.size).toBe(1);
    expect(scene.listenerCount).toBe(0);
  });
  it("does not publish progress or presentation when a command is submitted", async () => {
    const events: VideoObservation[] = [],
      session = createVideoSession((event) => events.push(event));
    await expect(session.position()).rejects.toThrow("No current native position");
    session.seek(40);
    expect(events).toEqual([]);
    session.observe("state", "playing");
    expect(events.map((event) => event.kind)).toEqual(["state"]);
    session.observe("position", 40);
    expect(events.at(-1)?.kind).toBe("progress");
    session.observe("positionInfo", { epoch: 1, video: 40 });
    expect(events.map((event) => event.kind)).not.toContain("frame");
    session.observe("positionInfo", { epoch: 0, video: 8 });
    expect(events.map((event) => event.kind)).toContain("frame");
    expect(events.map((event) => event.kind)).not.toContain("seek");
    session.seek(10);
    session.observe("positionInfo", { epoch: 0, video: 40 });
    expect(events.map((event) => event.kind)).not.toContain("seek");
    session.observe("positionInfo", { epoch: 0, video: 10.1 });
    expect(events.at(-1)).toMatchObject({ kind: "seek", seekTime: 10 });
    expect(await session.position()).toBe(10.1);
    session.retire();
    session.observe("position", 100);
    await expect(session.position()).rejects.toThrow("No current native position");
    expect(session.snapshot.position).toBe(10.1);
  });
  it("links native content, observes state, fences replaced content, and stops before ancestor retirement", async () => {
    const scene = new RecordingSceneGraph(),
      ref = createRef<SceneGraphVideoRef>(),
      events: VideoObservation[] = [],
      errors: Error[] = [],
      bufferSamples: number[] = [];
    const root = createNativeRoot(scene, {
      viewport: { width: 1920, height: 1080 },
      text,
    });
    const render = (uri: string) =>
      root.render(
        createElement(
          StrictMode,
          null,
          createElement(
            View,
            { style: { flex: 1 } },
            createElement(SceneGraphVideo, {
              ref,
              source: {
                uri,
                format: "hls",
                headers: { Authorization: "fixture" },
              },
              style: { width: 960, height: 540 },
              onObservation: (event) => events.push(event),
              onError: (error) => errors.push(error),
              onBufferingProgress: (percentage) => bufferSamples.push(percentage),
            }),
          ),
        ),
      );
    render("https://fixture.invalid/one.m3u8");
    await root.whenCommitted();
    await tick();
    const first = [...scene.nodes.values()].find((node) => node.type === "video")!;
    const content = [...scene.nodes.values()].find((node) => node.type === "contentNode")!;
    expect(first.fields).toMatchObject({
      content,
      width: 960,
      height: 540,
      enableUI: false,
      suppressCaptions: true,
      seekMode: "accurate",
      control: "play",
    });
    expect(content.fields).toMatchObject({
      url: "https://fixture.invalid/one.m3u8",
      streamFormat: "hls",
      httpHeaders: ["Authorization: fixture"],
    });
    expect(events).toEqual([]);
    ref.current!.pause();
    expect(first.fields.control).toBe("pause");
    expect(events).toEqual([]);
    scene.emit(first, "position", 5);
    expect(await ref.current!.getCurrentPosition()).toBe(5);
    ref.current!.seek(20);
    await tick();
    expect(first.fields.seek).toBe(20);
    expect(events.map((event) => event.kind)).not.toContain("seek");
    scene.emit(first, "bufferingStatus", { percentage: 12 });
    expect(bufferSamples).toEqual([]);
    scene.emit(first, "state", "buffering");
    scene.emit(first, "bufferingStatus", { percentage: -1 });
    scene.emit(first, "bufferingStatus", { percentage: 101 });
    scene.emit(first, "bufferingStatus", { percentage: 91.5 });
    scene.emit(first, "bufferingStatus", { percentage: 92 });
    expect(bufferSamples).toEqual([92]);
    scene.emit(first, "downloadedSegment", {
      status: 0,
      segType: 0,
      segStartTime: 3000,
      segSize: 24,
      segDuration: 3000,
    });
    expect(ref.current!.getDownloadedTimeRanges()).toEqual([[3, 6]]);
    render("https://fixture.invalid/two.m3u8");
    await root.whenCommitted();
    await tick();
    expect(scene.nodes.has(first.id)).toBe(false);
    expect(
      scene.operations.some(
        (op) => op.node === first.id && op.field === "control" && op.value === "stop",
      ),
    ).toBe(true);
    const previous = events.length;
    scene.emit(first, "position", 100);
    expect(events).toHaveLength(previous);
    await expect(ref.current!.getCurrentPosition()).rejects.toThrow("No current native position");
    scene.emit(first, "downloadedSegment", {
      status: 0,
      segType: 0,
      segStartTime: 6000,
      segSize: 24,
      segDuration: 3000,
    });
    expect(ref.current!.getDownloadedTimeRanges()).toBeUndefined();
    const second = [...scene.nodes.values()].find((node) => node.type === "video")!;
    scene.emit(second, "downloadedSegment", {
      status: 0,
      segType: 0,
      segStartTime: 9000,
      segSize: 24,
      segDuration: 3000,
    });
    expect(ref.current!.getDownloadedTimeRanges()).toEqual([[9, 12]]);
    scene.emit(second, "state", "stopped");
    expect(ref.current!.getDownloadedTimeRanges()).toBeUndefined();
    root.unmount();
    await tick();
    expect(errors).toEqual([]);
    expect(scene.nodes.size).toBe(1);
    expect(scene.listenerCount).toBe(0);
  });
});

it("does not replay an accepted native resume when the shared paused prop catches up", async () => {
  const scene = new RecordingSceneGraph();
  const ref = createRef<SceneGraphVideoRef>();
  const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
  const render = async (paused: boolean) => {
    root.render(
      createElement(SceneGraphVideo, {
        source: { uri: "https://fixture.invalid/complete.m3u8", format: "hls" },
        paused,
        ref,
      }),
    );
    await root.whenCommitted();
    await tick();
  };
  try {
    await render(false);
    const node = [...scene.nodes.values()].find((item) => item.type === "video")!;
    scene.emit(node, "state", "playing");
    ref.current!.pause();
    scene.emit(node, "state", "paused");
    await render(true);
    ref.current!.resume();
    scene.emit(node, "state", "playing");
    await render(false);
    expect(
      scene.operations
        .filter((operation) => operation.node === node.id && operation.field === "control")
        .map((operation) => operation.value),
    ).toEqual(["play", "pause", "resume"]);
    ref.current!.seek(16.533);
    expect(node.fields.seek).toBe(16.533);
    expect(node.fields.control).toBe("resume");
  } finally {
    root.unmount();
  }
});

it.each(["state-first", "frame-first", "user-resumed"])(
  "restores pause once when a native seek restarts playback unless Play supersedes it (%s)",
  async (ordering) => {
    const scene = new RecordingSceneGraph();
    const ref = createRef<SceneGraphVideoRef>();
    const events: VideoObservation[] = [];
    const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
    try {
      root.render(
        createElement(SceneGraphVideo, {
          source: { uri: "https://fixture.invalid/complete.m3u8", format: "hls" },
          ref,
          onObservation: (event) => events.push(event),
        }),
      );
      await root.whenCommitted();
      await tick();
      const node = [...scene.nodes.values()].find((item) => item.type === "video")!;
      const controls = () =>
        scene.operations
          .filter((operation) => operation.node === node.id && operation.field === "control")
          .map((operation) => operation.value);

      scene.emit(node, "state", "playing");
      ref.current!.pause();
      scene.emit(node, "state", "paused");
      ref.current!.seek(12);
      scene.emit(node, "positionInfo", { epoch: 0, video: 21 });
      expect(controls()).toEqual(["play", "pause"]);
      if (ordering === "state-first") {
        scene.emit(node, "state", "playing");
        expect(controls()).toEqual(["play", "pause", "pause"]);
        expect(events.some((event) => event.kind === "seek")).toBe(false);
      }

      scene.emit(node, "positionInfo", { epoch: 0, video: 12.04 });
      if (ordering === "user-resumed") ref.current!.resume();
      if (ordering !== "state-first") scene.emit(node, "state", "playing");
      scene.emit(node, "positionInfo", { epoch: 0, video: 12.08 });
      scene.emit(node, "state", "playing");

      expect(events.filter((event) => event.kind === "seek")).toEqual([
        expect.objectContaining({
          seekTime: 12,
          snapshot: expect.objectContaining({ renderedPosition: 12.04 }),
        }),
      ]);
      expect(controls()).toEqual([
        "play",
        "pause",
        ordering === "user-resumed" ? "resume" : "pause",
      ]);
    } finally {
      root.unmount();
    }
  },
);

it.each(["frame", "deadline", "play", "unmount", "stopped", "finished", "error"])(
  "uses the observed MP4 HEVC sync seek and restores the paused intent within a bound (%s)",
  async (completion) => {
    const scene = new RecordingSceneGraph();
    const ref = createRef<SceneGraphVideoRef>();
    const events: VideoObservation[] = [];
    const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
    try {
      root.render(
        createElement(SceneGraphVideo, {
          source: { uri: "https://fixture.invalid/complete.mp4", format: "mp4" },
          ref,
          onObservation: (event) => events.push(event),
        }),
      );
      await root.whenCommitted();
      await tick();
      vi.useFakeTimers();
      const node = [...scene.nodes.values()].find((item) => item.type === "video")!;
      const videoOperations = () =>
        scene.operations.filter((operation) => operation.node === node.id);
      const controls = () =>
        videoOperations()
          .filter((operation) => operation.field === "control")
          .map((operation) => operation.value);
      scene.emit(node, "state", "playing");
      ref.current!.pause();
      scene.emit(node, "state", "paused");
      scene.emit(node, "videoFormat", "hevc");
      ref.current!.seek(9);
      expect(videoOperations().slice(-2)).toMatchObject([
        { field: "seekMode", value: "default" },
        { field: "seek", value: 9 },
      ]);
      scene.emit(node, "state", "playing");
      scene.emit(node, "positionInfo", { epoch: 0, video: 8.036 });
      expect(events.some((event) => event.kind === "seek")).toBe(false);
      expect(controls()).toEqual(["play", "pause"]);

      if (completion === "frame") {
        scene.emit(node, "positionInfo", { epoch: 0, video: 9.037 });
        expect(events.at(-1)).toMatchObject({ kind: "seek", seekTime: 9 });
        expect(controls()).toEqual(["play", "pause", "pause"]);
      } else if (completion === "play") {
        ref.current!.resume();
      } else if (completion === "unmount") {
        root.unmount();
      } else if (completion !== "deadline") {
        scene.emit(node, "state", completion);
        scene.emit(node, "positionInfo", { epoch: 0, video: 9 });
        vi.advanceTimersByTime(2_600);
        expect.soft(controls()).toEqual(["play", "pause"]);
        expect(events.some((event) => event.kind === "seek")).toBe(false);
        return;
      }
      vi.advanceTimersByTime(2_600);
      expect(controls()).toEqual([
        "play",
        "pause",
        completion === "play" ? "resume" : completion === "unmount" ? "stop" : "pause",
      ]);
    } finally {
      vi.useRealTimers();
      if (completion !== "unmount" || ref.current) root.unmount();
    }
  },
);

it.each(["presented", "deadline"])(
  "reports a rejected decoder pause during seek recovery (%s)",
  async (completion) => {
    const scene = new RecordingSceneGraph();
    const ref = createRef<SceneGraphVideoRef>();
    const error = new Error("decoder refused pause");
    const report = vi.fn();
    const observe = vi.fn();
    const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
    try {
      root.render(
        createElement(SceneGraphVideo, {
          source: { uri: "https://fixture.invalid/complete.mp4", format: "mp4" },
          ref,
          onError: report,
          onObservation: observe,
        }),
      );
      await root.whenCommitted();
      await tick();
      vi.useFakeTimers();
      const video = [...scene.nodes.values()].find((node) => node.type === "video")!;
      scene.emit(video, "state", "playing");
      ref.current!.pause();
      scene.emit(video, "state", "paused");
      scene.emit(video, "videoFormat", "hevc");
      ref.current!.seek(9);
      scene.emit(video, "state", "playing");
      const set = scene.set.bind(scene);
      const fault = vi.spyOn(scene, "set").mockImplementation((node, field, value) => {
        if (node === video && field === "control" && value === "pause") throw error;
        set(node, field, value);
      });
      if (completion === "presented") scene.emit(video, "positionInfo", { epoch: 0, video: 9.034 });
      vi.advanceTimersByTime(2_600);
      expect(report).toHaveBeenCalledExactlyOnceWith(error);
      scene.emit(video, "position", 10);
      expect(observe).toHaveBeenLastCalledWith(
        expect.objectContaining({ snapshot: expect.objectContaining({ position: 10 }) }),
      );
      fault.mockRestore();
      const count = scene.operations.length;
      ref.current!.pause();
      expect(scene.operations.slice(count)).toContainEqual({
        operation: "set",
        node: video.id,
        field: "control",
        value: "pause",
      });
    } finally {
      vi.useRealTimers();
      root.unmount();
    }
  },
);

const warnings = developmentWarnings();

it("keeps media observations live when a callback throws or rejects", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
  const videoObserve = vi.fn().mockImplementationOnce(() => {
    throw Error("video observer threw");
  });
  const audioObserve = vi.fn().mockImplementationOnce(async () => {
    throw Error("audio observer rejected");
  });
  try {
    root.render(
      createElement(
        View,
        {},
        createElement(SceneGraphVideo, {
          source: { uri: "https://fixture.invalid/video.m3u8", format: "hls" },
          onObservation: videoObserve,
        }),
        createElement(SceneGraphAudio, {
          source: { uri: "https://fixture.invalid/audio.mp3", format: "mp3" },
          onObservation: audioObserve,
        }),
      ),
    );
    await root.whenCommitted();
    await tick();
    const video = [...scene.nodes.values()].find((node) => node.type === "video")!;
    const audio = [...scene.nodes.values()].find((node) => node.type === "audio")!;
    expect(() => scene.emit(video, "state", "playing")).not.toThrow();
    scene.emit(audio, "state", "playing");
    scene.emit(video, "position", 3);
    scene.emit(audio, "position", 4);
    await tick();
    expect(videoObserve).toHaveBeenLastCalledWith(
      expect.objectContaining({ snapshot: expect.objectContaining({ position: 3 }) }),
    );
    expect(audioObserve).toHaveBeenLastCalledWith(
      expect.objectContaining({ snapshot: expect.objectContaining({ position: 4 }) }),
    );
    expect(warnings.count("C31_MEDIA_OBSERVER")).toBe(1);
  } finally {
    root.unmount();
  }
});

it("settles a deferred native video command when the media error observer rejects", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
  const nativeError = Error("deferred decoder command failed");
  const errors: Error[] = [];
  const onError = async (error: Error) => {
    errors.push(error);
    throw Error("the decoder error observer rejected");
  };
  const order: string[] = [];
  const set = scene.set.bind(scene);
  vi.spyOn(scene, "set").mockImplementation((node, field, value) => {
    if (node.type === "video" && field === "seek" && value === 2) {
      order.push("native");
      throw nativeError;
    }
    set(node, field, value);
  });
  const videoRef = createRef<SceneGraphVideoRef>();
  const events: VideoObservation[] = [];
  try {
    root.render(
      createElement(SceneGraphVideo, {
        source: { uri: "https://fixture.invalid/deferred.mp4", format: "mp4" },
        onError,
        onObservation: (event) => events.push(event),
        ref: (handle) => {
          if (!handle) return;
          videoRef.current = handle;
          order.push("mount");
          handle.seek(2);
          order.push("queued");
        },
      }),
    );
    await root.whenCommitted();
    await tick();
    expect(order).toEqual(["mount", "queued", "native"]);
    expect(errors).toEqual([nativeError]);
    expect(warnings.count("C31_MEDIA_OBSERVER")).toBe(1);
    expect(videoRef.current).not.toBeNull();
    const video = [...scene.nodes.values()].find((node) => node.type === "video")!;
    scene.emit(video, "positionInfo", { epoch: 0, video: 2 });
    expect(events.some((event) => event.kind === "seek")).toBe(false);
    videoRef.current?.seek(3);
    expect(video.fields.seek).toBe(3);
  } finally {
    root.unmount();
  }
});

it("sets only the named caption and adaptive bitrate fields for one content generation", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
  const track = {
    Language: "eng",
    Description: "English",
    TrackName: "pkg:/captions.srt",
    extra: "ignored",
  };
  const source = { uri: "https://fixture.invalid/clip.m3u8", format: "hls" as const };
  const draw = async (options: Partial<import("./SceneGraphVideo").SceneVideoSource>) => {
    root.render(createElement(SceneGraphVideo, { source: { ...source, ...options } }));
    await root.whenCommitted();
    const nodes = [...scene.nodes.values()];
    const content = nodes.find((n) => n.type === "contentNode")!;
    expect(nodes.find((n) => n.type === "video")!.fields.content).toBe(content);
    return content;
  };
  try {
    const first = await draw({ subtitleTracks: [track], minBandwidth: 64, maxBandwidth: 2500 });
    expect(first.fields.subtitleTracks).toEqual([
      { Language: "eng", Description: "English", TrackName: "pkg:/captions.srt" },
    ]);
    expect(first.fields).toMatchObject({ minBandwidth: 64, maxBandwidth: 2500 });
    const second = await draw({ maxBandwidth: 4800 });
    expect(second.id).not.toBe(first.id);
    expect(second.fields.maxBandwidth).toBe(4800);
    expect(second.fields).not.toHaveProperty("minBandwidth");
    expect(second.fields).not.toHaveProperty("subtitleTracks");
    const last = await draw({ subtitleTracks: [] });
    expect(last.fields).not.toHaveProperty("maxBandwidth");
    expect(last.fields).not.toHaveProperty("subtitleTracks");
  } finally {
    root.unmount();
  }
});

it("sets only native license fields and never carries them into clear content", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
  const source = { format: "dash" as const, uri: "https://fixture.invalid/start.mpd" };
  const licenseServerURL = "https://fixture.invalid/license?id=7";
  try {
    for (const keySystem of ["widevine", "playready"] as const) {
      const drmParams = {
        keySystem,
        licenseServerURL,
        headers: { Authorization: "extra" },
        licenseRenewURL: "private",
      };
      root.render(createElement(SceneGraphVideo, { source: { ...source, drmParams } }));
      await root.whenCommitted();
      const node = [...scene.nodes.values()].find((n) => n.type === "contentNode")!;
      expect(node.fields.drmParams).toEqual({ keySystem, licenseServerURL });
      expect(node.fields.httpHeaders).toEqual([]);
      expect(JSON.stringify(node.fields)).not.toMatch(/extra|private/);
    }
    root.render(createElement(SceneGraphVideo, { source }));
    await root.whenCommitted();
    const nodes = [...scene.nodes.values()].filter((n) => n.type === "contentNode");
    expect(nodes).toHaveLength(1);
    expect(nodes[0]!.fields).not.toHaveProperty("drmParams");
  } finally {
    root.unmount();
  }
});
