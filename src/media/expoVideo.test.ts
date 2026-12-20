import { createElement, createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { useEvent } from "../services/expoCore";
import { createVideoPlayer, useVideoPlayer, VideoView, type VideoPlayer } from "./expoVideo";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
function setup() {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 1280, height: 720 }, text });
  const settle = async () => {
    for (let index = 0; index < 3; index++) {
      await tick();
      await root.whenCommitted();
    }
  };
  const node = (type: string) => [...scene.nodes.values()].find((item) => item.type === type);
  return { scene, root, settle, node };
}

const warnings = developmentWarnings();

it("keeps Expo Video status, peers and frame observers live after listener faults", async () => {
  const f = setup();
  const player = createVideoPlayer("https://cdn.invalid/clip.mp4");
  const status = vi.fn();
  const playing = vi.fn();
  const firstFrame = vi.fn();
  player.addListener("statusChange", () => {
    throw new Error("status observer threw");
  });
  player.addListener("statusChange", async () => {
    throw new Error("status observer rejected");
  });
  player.addListener("statusChange", status);
  player.addListener("playingChange", playing);
  try {
    f.root.render(
      createElement(VideoView, {
        player,
        nativeControls: false,
        onFirstFrameRender: async () => {
          firstFrame();
          throw new Error("frame observer rejected");
        },
      }),
    );
    await f.settle();
    const video = f.node("video")!;
    f.scene.emit(video, "state", "playing");
    f.scene.emit(video, "positionInfo", { epoch: 0, video: 1 });
    await tick();
    expect(status).toHaveBeenCalledExactlyOnceWith({ status: "readyToPlay" });
    expect(playing).toHaveBeenCalledExactlyOnceWith({ isPlaying: true, oldIsPlaying: false });
    expect(firstFrame).toHaveBeenCalledTimes(1);
    expect(player.playing).toBe(true);
    expect(warnings.count("C03_EXPO_EVENT_OBSERVER")).toBe(1);
    expect(warnings.count("C31_MEDIA_OBSERVER")).toBe(1);
  } finally {
    f.root.unmount();
    player.release();
  }
});

describe("expo-video on Roku", () => {
  it("keeps useVideoPlayer mounted when setup throws or returns a rejection", async () => {
    const f = setup();
    const failure = new Error("player setup unavailable");
    const players: VideoPlayer[] = [];
    function Screen({ source, reject }: { source: string; reject: boolean }) {
      const player = useVideoPlayer(source, (created) => {
        players.push(created);
        created.play();
        if (reject) return Promise.reject(failure);
        throw failure;
      });
      return createElement(VideoView, { player, nativeControls: false });
    }
    try {
      f.root.render(createElement(Screen, { source: "pkg:/clips/first.mp4", reject: false }));
      await f.settle();
      expect(f.node("contentNode")?.fields.url).toBe("pkg:/clips/first.mp4");
      expect(f.node("video")?.fields.control).toBe("play");
      const first = players[0];
      first.addListener("playingChange", vi.fn());
      f.root.render(createElement(Screen, { source: "pkg:/clips/second.mp4", reject: true }));
      await f.settle();
      expect(f.node("contentNode")?.fields.url).toBe("pkg:/clips/second.mp4");
      expect(f.node("video")?.fields.control).toBe("play");
      expect(first.listenerCount("playingChange")).toBe(0);
      expect(warnings.count("C31_MEDIA_OBSERVER")).toBe(1);
    } finally {
      f.root.unmount();
    }
  });

  it("plays a player's source in a VideoView and reports status, playing and time", async () => {
    const f = setup(),
      events: string[] = [];
    const player = createVideoPlayer("https://cdn.invalid/live/index.m3u8");
    player.timeUpdateEventInterval = 1;
    player.addListener("statusChange", ({ status }) => events.push(`status:${status}`));
    player.addListener("playingChange", ({ isPlaying }) => events.push(`playing:${isPlaying}`));
    player.addListener("timeUpdate", ({ currentTime }) => events.push(`time:${currentTime}`));
    player.addListener("sourceLoad", ({ duration }) => events.push(`load:${duration}`));
    player.addListener("playToEnd", () => events.push("end"));
    try {
      f.root.render(
        createElement(VideoView, {
          player,
          nativeControls: false,
          style: { width: 640, height: 360 },
        }),
      );
      await f.settle();
      const video = f.node("video")!;
      expect(f.node("contentNode")!.fields).toMatchObject({
        url: "https://cdn.invalid/live/index.m3u8",
        streamFormat: "hls",
      });
      expect(video.fields.control).toBe("prebuffer");
      player.play();
      await f.settle();
      expect(video.fields.control).toBe("play");
      f.scene.emit(video, "state", "buffering");
      f.scene.emit(video, "duration", 60);
      f.scene.emit(video, "state", "playing");
      f.scene.emit(video, "position", 0.5);
      f.scene.emit(video, "position", 1.2);
      f.scene.emit(video, "position", 1.6);
      expect(player.playing).toBe(true);
      expect(player.status).toBe("readyToPlay");
      expect(player.duration).toBe(60);
      expect(player.currentTime).toBe(1.6);
      player.seekBy(10);
      await tick();
      expect(video.fields.seek).toBeCloseTo(11.6);
      player.muted = true;
      player.loop = true;
      await f.settle();
      expect(video.fields).toMatchObject({ mute: true, loop: true });
      f.scene.emit(video, "state", "finished");
      expect(events).toEqual([
        "status:loading",
        "load:60",
        "status:readyToPlay",
        "playing:true",
        "time:0.5",
        "time:1.6",
        "playing:false",
        "end",
      ]);
    } finally {
      f.root.unmount();
    }
    expect(f.scene.listenerCount).toBe(0);
  });

  it("creates the player with setup, replaces its source and reports an unplayable one", async () => {
    const f = setup();
    let player: VideoPlayer | undefined;
    const sources: unknown[] = [];
    function Screen({ source }: { source: string }) {
      const created = useVideoPlayer(source, (value) => {
        value.loop = true;
        value.play();
      });
      player = created;
      const status = useEvent(created, "statusChange", { status: created.status });
      return createElement(
        "group" as never,
        null,
        createElement(VideoView, { player: created, nativeControls: false }),
        createElement(Text, {}, `status ${status?.status}`),
      );
    }
    try {
      f.root.render(createElement(Screen, { source: "https://cdn.invalid/clip.mp4" }));
      await f.settle();
      const first = player!;
      expect(f.node("video")!.fields).toMatchObject({ control: "play", loop: true });
      first.addListener("sourceChange", ({ source }) => sources.push(source));
      first.replace({ uri: "https://cdn.invalid/play?id=1" });
      await f.settle();
      expect(sources).toEqual([{ uri: "https://cdn.invalid/play?id=1" }]);
      expect(f.node("video")).toBeUndefined();
      expect(first.status).toBe("error");
      const label = [...f.scene.nodes.values()].find(
        (node) => typeof node.fields.text === "string",
      );
      expect(label?.fields.text).toBe("status error");
      first.replace({ uri: "https://cdn.invalid/play?id=1", contentType: "dash" });
      await f.settle();
      expect(f.node("contentNode")!.fields.streamFormat).toBe("dash");
      // A new source creates a new player and releases the old one.
      f.root.render(createElement(Screen, { source: "https://cdn.invalid/other.mp4" }));
      await f.settle();
      expect(player).not.toBe(first);
      expect(first.listenerCount("sourceChange")).toBe(0);
    } finally {
      f.root.unmount();
    }
  });

  it("reports each replaced source that fails, even with the same error", async () => {
    const f = setup();
    const player = createVideoPlayer("https://cdn.invalid/clip.mp4");
    const statuses: unknown[] = [];
    player.addListener("statusChange", ({ status, error }) =>
      statuses.push(error ? `${status}: ${error.message}` : status),
    );
    try {
      f.root.render(createElement(VideoView, { player, nativeControls: false }));
      await f.settle();
      player.replace({ uri: "https://cdn.invalid/play?id=1" });
      await f.settle();
      expect(player.status).toBe("error");
      player.replace({ uri: "https://cdn.invalid/play?id=2" });
      await f.settle();
      expect(player.status).toBe("error");
      player.replace({ uri: "https://cdn.invalid/clip.m3u8", headers: { "Bad name": "x" } });
      await f.settle();
      expect(player.status).toBe("error");
      expect(statuses.filter((status) => String(status).startsWith("error"))).toHaveLength(3);
      expect(String(statuses.at(-1))).toMatch(/header/i);
      expect(f.node("video")).toBeUndefined();
    } finally {
      f.root.unmount();
      player.release();
    }
  });

  it("refuses fullscreen quietly and picture in picture with a code", async () => {
    const f = setup(),
      ref = createRef<{
        enterFullscreen(): Promise<void>;
        startPictureInPicture(): Promise<void>;
      }>();
    try {
      f.root.render(
        createElement(VideoView, {
          ref,
          player: createVideoPlayer(null),
          nativeControls: false,
        } as never),
      );
      await f.settle();
      expect(f.node("video")).toBeUndefined();
      await expect(ref.current!.enterFullscreen()).resolves.toBeUndefined();
      await expect(ref.current!.startPictureInPicture()).resolves.toBeUndefined();
    } finally {
      f.root.unmount();
    }
  });

  it("applies a seek made before the source is ready, and keeps a StrictMode player", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 1280, height: 720 },
      text,
      strictMode: true,
    });
    let player: VideoPlayer | undefined;
    function Screen() {
      player = useVideoPlayer("https://cdn.invalid/clip.mp4", (created) => {
        created.currentTime = 42;
        created.play();
      });
      return createElement(VideoView, { player, nativeControls: false });
    }
    try {
      root.render(createElement(Screen));
      for (let index = 0; index < 3; index++) {
        await tick();
        await root.whenCommitted();
      }
      const video = [...scene.nodes.values()].find((node) => node.type === "video")!;
      expect(video.fields.control).toBe("play");
      expect(video.fields.seek).toBeUndefined();
      scene.emit(video, "state", "playing");
      await tick();
      expect(video.fields.seek).toBe(42);
      const events: string[] = [];
      player!.addListener("playingChange", ({ isPlaying }) => events.push(`playing:${isPlaying}`));
      player!.addListener("statusChange", ({ status }) => events.push(`status:${status}`));
      player!.replace("https://cdn.invalid/other.mp4");
      expect(events).toEqual(["playing:false", "status:idle"]);
    } finally {
      root.unmount();
    }
  });
});

it("detaches a released player even when its VideoView stays mounted", async () => {
  const f = setup();
  const player = createVideoPlayer("pkg:/first.mp4");
  const frame = vi.fn();
  const view = () =>
    createElement(VideoView, { player, nativeControls: false, onFirstFrameRender: frame });
  try {
    player.play();
    f.root.render(view());
    await f.settle();
    const video = f.node("video")!;
    f.scene.emit(video, "state", "playing");
    expect(player.playing).toBe(true);
    player.release();
    player.release();
    f.scene.emit(video, "positionInfo", { epoch: 0, video: 1 });
    await f.settle();
    expect(f.node("video")).toBeUndefined();
    expect(frame).not.toHaveBeenCalled();
    expect(player.playing).toBe(false);
    player.replace("pkg:/second.mp4");
    player.play();
    f.root.render(view());
    await f.settle();
    expect(f.node("video")).toBeUndefined();
  } finally {
    f.root.unmount();
  }
  expect(f.scene.listenerCount).toBe(0);
});

it("ignores old observations during same-URI replacement and starts a fresh session", async () => {
  const f = setup();
  const uri = "pkg:/first.mp4";
  const player = createVideoPlayer(uri);
  const end = vi.fn();
  player.addListener("playToEnd", end);
  try {
    f.root.render(createElement(VideoView, { player, nativeControls: false }));
    await f.settle();
    const original = f.node("video")!;
    f.scene.emit(original, "state", "playing");
    player.replace(uri);
    f.scene.emit(original, "state", "finished");
    await f.settle();
    expect(end).not.toHaveBeenCalled();
    const next = f.node("video")!;
    expect(next).toBeDefined();
    expect(next).not.toBe(original);
    f.scene.emit(next, "state", "playing");
    f.scene.emit(next, "state", "finished");
    f.scene.emit(next, "state", "finished");
    expect(end).toHaveBeenCalledTimes(1);
  } finally {
    f.root.unmount();
    player.release();
  }
});

it("keeps a new seek from a readiness listener ahead of an older queued seek", async () => {
  const f = setup();
  const player = createVideoPlayer("pkg:/first.mp4");
  player.currentTime = 40;
  player.addListener("statusChange", ({ status }) => {
    if (status === "readyToPlay") player.currentTime = 12;
  });
  try {
    f.root.render(createElement(VideoView, { player, nativeControls: false }));
    await f.settle();
    const video = f.node("video")!;
    f.scene.emit(video, "state", "playing");
    await f.settle();
    expect(video.fields.seek).toBe(12);
  } finally {
    f.root.unmount();
    player.release();
  }
});

it("does not signal playToEnd for the native finish after a failure", async () => {
  const f = setup();
  const player = createVideoPlayer("https://cdn.invalid/missing.mp4");
  const end = vi.fn();
  player.addListener("playToEnd", end);
  try {
    f.root.render(createElement(VideoView, { player, nativeControls: false }));
    await f.settle();
    const node = f.node("video")!;
    f.scene.emit(node, "state", "buffering");
    f.scene.emit(node, "errorCode", -1);
    f.scene.emit(node, "state", "error");
    f.scene.emit(node, "state", "finished");
    expect(player.status).toBe("error");
    expect(end).not.toHaveBeenCalled();
    f.scene.emit(node, "state", "playing");
    f.scene.emit(node, "state", "finished");
    expect(end).toHaveBeenCalledOnce();
  } finally {
    f.root.unmount();
    player.release();
  }
});

it.each(["playingChange", "statusChange"] as const)(
  "keeps the newest source when a %s listener replaces a replacement",
  async (event) => {
    const f = setup();
    const player = createVideoPlayer("pkg:/first.mp4");
    const changes: unknown[] = [];
    try {
      f.root.render(createElement(VideoView, { player, nativeControls: false }));
      await f.settle();
      f.scene.emit(f.node("video")!, "state", "playing");
      player.addListener("sourceChange", ({ source }) => changes.push(source));
      player.addListener(event, () => player.replace("pkg:/third.mp4"));
      player.replace("pkg:/second.mp4");
      await f.settle();
      expect(changes).toEqual(["pkg:/third.mp4"]);
      expect(player.status).toBe("idle");
    } finally {
      f.root.unmount();
      player.release();
    }
  },
);
