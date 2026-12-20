import { createElement, createRef, Fragment } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetDegradedForTests } from "../host/degrade";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { NativeInput } from "../react-native/NativeInput";
import { Pressable } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import Video, {
  type OnVideoErrorData,
  type ReactVideoProps,
  type VideoRef,
  resolveRokuVideoFormat as videoFormat,
} from "./reactNativeVideo";
import { resetVideoWarnings } from "./reactNativeVideoSupport";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(input?: NativeInput) {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 1280, height: 720 },
    text,
    ...(input && { input }),
  });
  const nodes = (type: string) => [...scene.nodes.values()].filter((node) => node.type === type);
  const render = async (props: ReactVideoProps, ref?: React.Ref<VideoRef>) => {
    root.render(createElement(Video, { style: { width: 640, height: 360 }, ...props, ref }));
    await root.whenCommitted();
    await tick();
  };
  const settle = async () => {
    for (let index = 0; index < 3; index++) {
      await tick();
      await root.whenCommitted();
    }
  };
  return { scene, root, nodes, render, settle, video: () => nodes("video")[0] };
}
afterEach(() => {
  resetVideoWarnings();
  delete (globalThis as { __DEV__?: boolean }).__DEV__;
  vi.restoreAllMocks();
});

it("delivers subsequent video events after public callbacks throw or reject", async () => {
  resetDegradedForTests();
  (globalThis as { __DEV__?: boolean }).__DEV__ = true;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const f = setup();
  const state = vi.fn().mockImplementationOnce(() => {
    throw new Error("playback state observer threw");
  });
  const rate = vi.fn(),
    progress = vi.fn(),
    error = vi.fn().mockRejectedValueOnce(new Error("error observer rejected"));
  try {
    await f.render({
      source: { uri: "https://cdn.invalid/clip.mp4" },
      onLoadStart: async () => {
        throw new Error("load start observer rejected");
      },
      onPlaybackStateChanged: state,
      onPlaybackRateChange: rate,
      onProgress: progress,
      onError: error,
    });
    f.scene.emit(f.video(), "state", "playing");
    expect(rate).toHaveBeenCalledExactlyOnceWith({ playbackRate: 1 });
    f.scene.emit(f.video(), "position", 5);
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ currentTime: 5 }));
    f.scene.emit(f.video(), "state", "error");
    f.scene.emit(f.video(), "errorCode", -3);
    await tick();
    expect(error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ error: expect.objectContaining({ errorCode: "-3" }) }),
    );
    expect(warn.mock.calls.filter(([code]) => code === "C31_MEDIA_OBSERVER")).toHaveLength(1);
  } finally {
    f.root.unmount();
  }
});

describe("react-native-video on Roku", () => {
  it("hands replay and trick play to a focused Video and returns focus when controls are disabled", async () => {
    const input = new NativeInput(),
      f = setup(input);
    const launcher = createElement(Pressable, {
      nativeID: "launch",
      style: { width: 100, height: 40 },
    });
    const requestedFocus = () =>
      f.scene.operations.filter(({ field }) => field === "gainFocus").at(-1)?.node;
    const source = {
      uri: "https://cdn.invalid/clip.mp4",
      rokuBif: { hd: "https://cdn.invalid/clip-hd.bif", fhd: "pkg:/images/clip-fhd.bif" },
    };
    function render(controls: boolean, show = true) {
      f.root.render(
        createElement(
          Fragment,
          null,
          launcher,
          show &&
            createElement(Video, {
              source,
              poster: "https://cdn.invalid/preview.png",
              rokuNativeControls: controls,
              style: { position: "absolute", width: 1280, height: 720 },
            }),
        ),
      );
      return f.settle();
    }
    try {
      await render(false, false);
      const launch = [...f.scene.nodes.values()].find((node) => node.fields.id === "launch")!;
      f.scene.emit(launch, "focusedChild", "launch");
      await render(true);
      const video = f.video();
      expect(video.fields.enableUI).toBe(false);
      expect(input.focusedID).toBe("launch");
      expect(f.nodes("contentNode")[0].fields).toMatchObject({
        hdBifUrl: source.rokuBif.hd,
        fhdBifUrl: source.rokuBif.fhd,
      });
      f.scene.emit(video, "state", "playing");
      f.scene.emit(video, "positionInfo", { epoch: 0, video: 4 });
      await f.settle();
      expect(video.fields).toMatchObject({
        enableUI: true,
        enableTrickPlay: true,
        focusable: true,
        suppressCaptions: false,
      });
      const id = String(video.fields.id);
      expect(requestedFocus()).toBe(video.id);
      f.scene.emit(video, "focusedChild", id);
      await f.settle();
      expect(input.focusedID).toBe(id);
      f.scene.emit(video, "focusedChild", "");
      await f.settle();
      expect(input.focusedID).toBe(id);
      await render(false);
      expect(f.video()).toBe(video);
      expect(video.fields).toMatchObject({
        enableUI: false,
        enableTrickPlay: false,
        focusable: false,
      });
      expect(requestedFocus()).toBe(launch.id);
      expect(input.isTargetEnabled(id)).toBe(false);
    } finally {
      f.root.unmount();
      input.dispose();
    }
  });

  it("reads the stream format from source.type or the address", () => {
    expect(videoFormat("https://cdn.invalid/live/master.m3u8?token=x")).toBe("hls");
    expect(videoFormat("https://cdn.invalid/a/manifest.mpd")).toBe("dash");
    expect(videoFormat("https://cdn.invalid/clip.MP4#t=3")).toBe("mp4");
    expect(videoFormat("https://cdn.invalid/movie.mkv")).toBe("mkv");
    expect(videoFormat("https://cdn.invalid/smooth.ism/Manifest")).toBe("ism");
    expect(videoFormat("https://cdn.invalid/play?id=7")).toBeUndefined();
    expect(videoFormat("https://cdn.invalid/play?id=7", "m3u8")).toBe("hls");
    expect(videoFormat("https://cdn.invalid/x", "application/x-mpegURL")).toBe("hls");
    expect(videoFormat("https://cdn.invalid/x.mp4", "webm")).toBeUndefined();
  });

  it("plays a source as react-native-video describes it", async () => {
    const f = setup();
    try {
      await f.render({
        source: {
          uri: "https://cdn.invalid/clip.mp4",
          headers: { Authorization: "fixture" },
          startPosition: 12_500,
        },
      });
      const content = f.nodes("contentNode")[0];
      expect(content.fields).toMatchObject({
        url: "https://cdn.invalid/clip.mp4",
        streamFormat: "mp4",
        httpHeaders: ["authorization: fixture"],
        playStart: 12.5,
      });
      expect(f.video().fields).toMatchObject({
        width: 640,
        height: 360,
        control: "play",
        mute: false,
        loop: false,
        enableUI: false,
      });
    } finally {
      f.root.unmount();
    }
    expect(f.scene.nodes.size).toBe(1);
  });

  it("keeps playing when the parent renders a new source object with the same fields", async () => {
    const f = setup();
    try {
      await f.render({ source: { uri: "https://cdn.invalid/a.m3u8" } });
      const first = f.video();
      await f.render({ source: { uri: "https://cdn.invalid/a.m3u8" }, paused: true });
      expect(f.video()).toBe(first);
      expect(first.fields.control).toBe("pause");
      await f.render({ source: { uri: "https://cdn.invalid/b.m3u8" } });
      expect(f.video()).not.toBe(first);
    } finally {
      f.root.unmount();
    }
  });

  it("does not start loading again when only fields Roku ignores change", async () => {
    const f = setup(),
      starts: unknown[] = [];
    try {
      const onLoadStart = (event: unknown) => starts.push(event);
      const uri = "https://cdn.invalid/a.m3u8";
      await f.render({ source: { uri, metadata: { title: "A" } }, onLoadStart });
      const first = f.video();
      await f.render({ source: { uri, metadata: { title: "B" }, shouldCache: true }, onLoadStart });
      await f.render({ source: { uri, type: "m3u8" }, onLoadStart });
      expect(f.video()).toBe(first);
      expect(starts).toHaveLength(1);
      await f.render({ source: { uri: "https://cdn.invalid/b.m3u8" }, onLoadStart });
      expect(starts).toHaveLength(2);
    } finally {
      f.root.unmount();
    }
  });

  it("maps paused, rate 0, muted, volume 0 and repeat to the Video node", async () => {
    const f = setup(),
      source = { uri: "https://cdn.invalid/a.m3u8" };
    try {
      await f.render({ source, rate: 0, volume: 0, repeat: true });
      expect(f.video().fields).toMatchObject({ control: "prebuffer", mute: true, loop: true });
      await f.render({ source, rate: 1, volume: 1 });
      expect(f.video().fields).toMatchObject({ control: "play", mute: false, loop: false });
      await f.render({ source, muted: true, progressUpdateInterval: 1000 });
      expect(f.video().fields).toMatchObject({ mute: true, notificationInterval: 1 });
    } finally {
      f.root.unmount();
    }
  });

  it("reports load, buffering, progress, first frame, seek and end in react-native-video shapes", async () => {
    const f = setup(),
      ref = createRef<VideoRef>(),
      calls: Array<[string, unknown]> = [];
    const record =
      (name: string) =>
      (event?: unknown): void => {
        calls.push([name, event]);
      };
    try {
      await f.render(
        {
          source: { uri: "https://cdn.invalid/a.m3u8" },
          poster: "https://cdn.invalid/poster.jpg",
          onLoadStart: record("loadStart"),
          onLoad: record("load"),
          onBuffer: record("buffer"),
          onProgress: record("progress"),
          onReadyForDisplay: record("ready"),
          onSeek: record("seek"),
          onEnd: record("end"),
          onPlaybackStateChanged: record("state"),
          onPlaybackRateChange: record("rate"),
        },
        ref,
      );
      expect(calls).toEqual([
        ["loadStart", { isNetwork: true, type: "", uri: "https://cdn.invalid/a.m3u8" }],
      ]);
      expect(await ref.current!.getCurrentPosition()).toBe(0);
      expect(f.nodes("poster")).toHaveLength(1);
      const video = f.video();
      calls.length = 0;
      f.scene.emit(video, "state", "buffering");
      f.scene.emit(video, "duration", 120);
      f.scene.emit(video, "state", "playing");
      expect(calls).toEqual([
        ["buffer", { isBuffering: true }],
        ["buffer", { isBuffering: false }],
        ["state", { isPlaying: true, isSeeking: false }],
        ["rate", { playbackRate: 1 }],
        [
          "load",
          {
            currentTime: 0,
            duration: 120,
            naturalSize: { width: 0, height: 0, orientation: "landscape" },
            audioTracks: [],
            textTracks: [],
            videoTracks: [],
          },
        ],
      ]);
      calls.length = 0;
      f.scene.emit(video, "position", 4);
      f.scene.emit(video, "positionInfo", { epoch: 0, video: 4 });
      await f.settle();
      expect(calls).toEqual([
        ["progress", { currentTime: 4, playableDuration: 4, seekableDuration: 120 }],
        ["ready", undefined],
      ]);
      expect(f.nodes("poster")).toHaveLength(0);
      expect(await ref.current!.getCurrentPosition()).toBe(4);
      calls.length = 0;
      ref.current!.seek(60);
      await tick();
      expect(video.fields.seek).toBe(60);
      f.scene.emit(video, "positionInfo", { epoch: 0, video: 60.2 });
      expect(calls).toEqual([
        ["state", { isPlaying: true, isSeeking: true }],
        ["seek", { currentTime: 60.2, seekTime: 60 }],
        ["state", { isPlaying: true, isSeeking: false }],
      ]);
      calls.length = 0;
      f.scene.emit(video, "state", "finished");
      expect(calls).toEqual([
        ["state", { isPlaying: false, isSeeking: false }],
        ["rate", { playbackRate: 0 }],
        ["end", undefined],
      ]);
    } finally {
      f.root.unmount();
    }
    expect(f.scene.listenerCount).toBe(0);
  });

  it("waits for the duration before onLoad when playback starts first", async () => {
    const f = setup(),
      loads: unknown[] = [];
    try {
      await f.render({
        source: { uri: "https://cdn.invalid/a.m3u8" },
        onLoad: (event) => loads.push(event.duration),
      });
      f.scene.emit(f.video(), "state", "playing");
      expect(loads).toEqual([]);
      f.scene.emit(f.video(), "duration", 30);
      f.scene.emit(f.video(), "duration", 31);
      expect(loads).toEqual([30]);
    } finally {
      f.root.unmount();
    }
  });

  it("reports one onError per failure with the native code", async () => {
    const f = setup(),
      errors: OnVideoErrorData[] = [];
    try {
      await f.render({
        source: { uri: "https://cdn.invalid/a.m3u8" },
        onError: (event) => errors.push(event),
      });
      f.scene.emit(f.video(), "state", "error");
      f.scene.emit(f.video(), "errorCode", -3);
      f.scene.emit(f.video(), "errorInfo", { category: "http", errcode: 404, dbgmsg: "secret" });
      expect(errors).toEqual([]);
      await tick();
      expect(errors).toEqual([
        {
          error: {
            errorString: "Roku video playback failed (code -3, http, internal 404)",
            errorCode: "-3",
            code: -3,
            domain: "http",
            roku: { nativeCode: -3, internalCode: 404, category: "http" },
          },
        },
      ]);
      expect(JSON.stringify(errors)).not.toContain("secret");
    } finally {
      f.root.unmount();
    }
  });

  it("shows nothing and reports nothing while the source address is empty", async () => {
    const f = setup(),
      onError = vi.fn(),
      onLoadStart = vi.fn();
    try {
      await f.render({
        source: { uri: undefined },
        poster: { source: { uri: "https://cdn.invalid/p.jpg" }, resizeMode: "cover" },
        onError,
        onLoadStart,
      });
      expect(f.nodes("video")).toHaveLength(0);
      expect(f.nodes("poster")).toHaveLength(1);
      await f.render({ source: null, onError, onLoadStart });
      expect(onError).not.toHaveBeenCalled();
      expect(onLoadStart).not.toHaveBeenCalled();
    } finally {
      f.root.unmount();
    }
  });

  for (const [name, props, code] of [
    [
      "an address without a format",
      { source: { uri: "https://cdn.invalid/play?id=1" } },
      "C30_VIDEO_FORMAT",
    ],
    [
      "a stream type Roku cannot play",
      { source: { uri: "https://cdn.invalid/a", type: "webm" } },
      "C30_VIDEO_FORMAT",
    ],
    ["a file address", { source: { uri: "file:///sdcard/a.mp4" } }, "C30_VIDEO_URI"],
    ["a required asset", { source: 7 as never }, "C30_VIDEO_URI"],
    [
      "a request header value with a line break",
      { source: { uri: "https://cdn.invalid/a.m3u8", headers: { Authorization: "token\n" } } },
      "C30_VIDEO_HEADER",
    ],
    [
      "a request header with a NUL byte",
      {
        source: { uri: "https://cdn.invalid/a.m3u8", headers: { Authorization: "prefix\0suffix" } },
      },
      "C30_VIDEO_HEADER",
    ],
    [
      "a non-string request header value",
      { source: { uri: "https://cdn.invalid/a.m3u8", headers: { Accept: null as never } } },
      "C30_VIDEO_HEADER",
    ],
    [
      "a request header name with a space",
      { source: { uri: "https://cdn.invalid/a.m3u8", headers: { "Auth token": "x" } } },
      "C30_VIDEO_HEADER",
    ],
    [
      "DRM",
      { source: { uri: "https://cdn.invalid/a.mpd" }, drm: { type: "widevine" } },
      "C30_VIDEO_DRM",
    ],
  ] as const)
    it(`reports ${name} through onError instead of crashing the screen`, async () => {
      const f = setup(),
        errors: OnVideoErrorData[] = [];
      vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await f.render({ ...props, onError: (event) => errors.push(event) });
        expect(f.nodes("video")).toHaveLength(0);
        expect(errors).toHaveLength(1);
        expect(errors[0].error).toMatchObject({ errorCode: code, domain: "react-native-roku" });
      } finally {
        f.root.unmount();
      }
    });

  it("lists Roku audio tracks and selects one by language, title or index", async () => {
    const f = setup(),
      source = { uri: "https://cdn.invalid/a.m3u8" },
      reported: unknown[] = [];
    try {
      await f.render({
        source,
        selectedAudioTrack: { type: "language", value: "fr" },
        onAudioTracks: (event) => reported.push(event.audioTracks),
      });
      expect(f.video().fields.audioTrack).toBeUndefined();
      f.scene.emit(f.video(), "currentAudioTrack", "1");
      f.scene.emit(f.video(), "availableAudioTracks", [
        { Track: "1", Language: "eng", Name: "English", Format: "AAC" },
        { Track: "2", Language: "fre", Name: "Français", Format: "AC3" },
      ]);
      await f.settle();
      expect(reported).toEqual([
        [
          { index: 0, title: "English", language: "eng", type: "AAC", selected: true },
          { index: 1, title: "Français", language: "fre", type: "AC3", selected: false },
        ],
      ]);
      expect(f.video().fields.audioTrack).toBe("2");
      await f.render({ source, selectedAudioTrack: { type: "title", value: "english" } });
      expect(f.video().fields.audioTrack).toBe("1");
      await f.render({ source, selectedAudioTrack: { type: "index", value: 1 } });
      expect(f.video().fields.audioTrack).toBe("2");
    } finally {
      f.root.unmount();
    }
  });

  it("warns once in development about props Roku cannot honour", async () => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {}),
      ref = createRef<VideoRef>(),
      f = setup(),
      source = { uri: "https://cdn.invalid/a.m3u8" };
    try {
      await f.render({ source, resizeMode: "cover", controls: true, rate: 2 }, ref);
      await f.render({ source, resizeMode: "cover", controls: true, rate: 2 }, ref);
      ref.current!.presentFullscreenPlayer();
      ref.current!.setFullScreen(true);
      await expect(ref.current!.save()).rejects.toThrow(/C30_VIDEO_UNSUPPORTED/);
      const messages = warn.mock.calls.map((call) => String(call[0]));
      expect(messages).toHaveLength(4);
      expect(messages.join("\n")).toMatch(
        /resizeMode 'cover'[\s\S]*speed[\s\S]*controls[\s\S]*fullscreen/,
      );
    } finally {
      f.root.unmount();
    }
  });

  it("mutes through setVolume(0) and unmutes with any other volume", async () => {
    const f = setup(),
      ref = createRef<VideoRef>(),
      source = { uri: "https://cdn.invalid/a.m3u8" };
    try {
      await f.render({ source }, ref);
      ref.current!.setVolume(0);
      await f.settle();
      expect(f.video().fields.mute).toBe(true);
      ref.current!.setVolume(1);
      await f.settle();
      expect(f.video().fields.mute).toBe(false);
    } finally {
      f.root.unmount();
    }
  });
});

it("retires an imperative source synchronously, including a same-turn clear and reuse", async () => {
  const f = setup(),
    ref = createRef<VideoRef>();
  const uri = "https://cdn.invalid/play";
  const onEnd = vi.fn();
  try {
    await f.render(
      { source: { uri, type: "video/mp4; charset=utf-8", headers: { Accept: "video/*" } }, onEnd },
      ref,
    );
    const first = f.video();
    f.scene.emit(first, "position", 4);
    const read = ref.current!.getCurrentPosition();
    ref.current!.setSource({ uri, type: "mp4", headers: { accept: "video/*" } });
    expect(ref.current!.hasActiveSource()).toBe(true);
    await expect(read).resolves.toBe(4);
    const pending = ref.current!.getCurrentPosition();
    ref.current!.setSource(undefined);
    expect(first.fields.control).toBe("stop");
    expect(ref.current!.hasActiveSource()).toBe(false);
    f.scene.emit(first, "state", "finished");
    expect(onEnd).not.toHaveBeenCalled();
    ref.current!.setSource({ uri, type: "mp4", headers: { accept: "video/*" } });
    await expect(pending).rejects.toThrow("source changed");
    await f.settle();
    expect(f.video()).not.toBe(first);
    expect(ref.current!.hasActiveSource()).toBe(true);
    await f.render({ source: { uri: "https://cdn.invalid/next.mp4" }, onEnd }, ref);
    expect(f.nodes("contentNode")[0].fields.url).toBe("https://cdn.invalid/next.mp4");
  } finally {
    f.root.unmount();
  }
});

it.each(["state", "progress", "frame", "buffer"])(
  "stops the %s callback chain if a listener replaces the source",
  async (kind) => {
    const f = setup();
    const ref = createRef<VideoRef>();
    const replace = vi.fn(() => ref.current!.setSource({ uri: "https://cdn.invalid/new.mp4" }));
    const stale = vi.fn();
    try {
      await f.render(
        {
          source: { uri: "https://cdn.invalid/first.mp4" },
          ...(kind === "state" && { onPlaybackStateChanged: replace, onPlaybackRateChange: stale }),
          ...(kind === "progress" && { onRokuProgress: replace, onProgress: stale }),
          ...(kind === "frame" && { onLoad: replace, onReadyForDisplay: stale }),
          ...(kind === "buffer" && {
            onBuffer: ({ isBuffering }) => {
              if (!isBuffering) replace();
            },
            onEnd: stale,
          }),
        },
        ref,
      );
      const node = f.video();
      if (kind === "progress") f.scene.emit(node, "position", 4);
      if (kind === "frame") f.scene.emit(node, "positionInfo", { epoch: 0, video: 4 });
      if (kind === "state") f.scene.emit(node, "state", "playing");
      if (kind === "buffer") {
        f.scene.emit(node, "state", "buffering");
        f.scene.emit(node, "state", "finished");
      }
      expect(replace).toHaveBeenCalledOnce();
      expect(stale).not.toHaveBeenCalled();
      await f.settle();
      expect(f.nodes("contentNode")[0].fields.url).toBe("https://cdn.invalid/new.mp4");
    } finally {
      f.root.unmount();
    }
  },
);

it("reports downloaded ranges without joining across gaps during a paused seek", async () => {
  const f = setup(),
    ref = createRef<VideoRef>();
  const onRokuProgress = vi.fn(),
    onRokuBufferingProgress = vi.fn(),
    onRokuVideoObservation = vi.fn();
  try {
    await f.render(
      {
        source: { uri: "https://cdn.invalid/live.m3u8" },
        paused: true,
        onRokuProgress,
        onRokuBufferingProgress,
        onRokuVideoObservation,
      },
      ref,
    );
    const video = f.video();
    f.scene.emit(video, "state", "buffering");
    f.scene.emit(video, "bufferingStatus", { percentage: 30 });
    expect(onRokuBufferingProgress).toHaveBeenCalledWith(30);
    f.scene.emit(video, "state", "paused");
    for (const start of [30000, 32000, 38000])
      f.scene.emit(video, "downloadedSegment", {
        status: 0,
        segtype: 0,
        segsize: 40000,
        segstarttime: start,
        segduration: 2000,
      });
    expect(ref.current!.getDownloadedTimeRanges()).toEqual([
      [30, 34],
      [38, 40],
    ]);
    f.scene.emit(video, "position", 31);
    expect(onRokuProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ currentTime: 31, playableDuration: 34 }),
    );
    ref.current!.seek(35);
    f.scene.emit(video, "position", 35);
    expect(onRokuProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ currentTime: 35, playableDuration: 0 }),
    );
    expect(onRokuVideoObservation.mock.calls.some(([event]) => event.kind === "seek")).toBe(false);
    f.scene.emit(video, "positionInfo", { epoch: 0, video: 35 });
    expect(onRokuVideoObservation).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "seek", seekTime: 35 }),
    );
  } finally {
    f.root.unmount();
  }
});

it("separates decoder readiness from known duration and reports an early finish once", async () => {
  const f = setup(),
    onRokuLoad = vi.fn(),
    onLoad = vi.fn(),
    onEnd = vi.fn(),
    onError = vi.fn();
  try {
    await f.render({
      source: { uri: "https://cdn.invalid/live.m3u8", startPosition: 0 },
      onRokuLoad,
      onLoad,
      onEnd,
      onError,
    });
    const video = f.video();
    f.scene.emit(video, "state", "playing");
    expect(onRokuLoad).toHaveBeenCalledOnce();
    expect(onRokuLoad).toHaveBeenCalledWith(
      expect.objectContaining({ duration: 0, startPositionSeconds: 0 }),
    );
    expect(onLoad).not.toHaveBeenCalled();
    f.scene.emit(video, "duration", 30);
    expect(onLoad).toHaveBeenCalledWith(expect.objectContaining({ duration: 30 }));
    expect(onRokuLoad).toHaveBeenCalledOnce();
    f.scene.emit(video, "state", "finished");
    f.scene.emit(video, "state", "error");
    await f.settle();
    expect(onError).toHaveBeenCalledExactlyOnceWith({
      error: { errorCode: "ROKU_VIDEO", errorString: "Roku HLS ended before playback started" },
    });
    expect(onEnd).not.toHaveBeenCalled();
  } finally {
    f.root.unmount();
  }
});

it("selects an embedded caption by language and script and reports the observed track", async () => {
  const f = setup();
  const selected = vi.fn();
  const source = { uri: "https://fixture.invalid/captions.m3u8" };
  try {
    await f.render({
      source,
      selectedTextTrack: { type: "language", value: "zh-Hant-HK" },
      onTextTracks: selected,
    });
    const node = f.video();
    expect(node.fields.suppressCaptions).toBe(true);
    f.scene.emit(node, "availableSubtitleTracks", [
      { TrackName: "cc0", Language: "zho-Hans-CN" },
      { TrackName: "cc1", Language: "zh-Hant-TW" },
    ]);
    await f.settle();
    expect(node.fields.subtitleTrack).toBe("cc1");
    expect(node.fields.suppressCaptions).toBe(false);
    f.scene.emit(node, "currentSubtitleTrack", "cc1");
    await f.settle();
    expect(selected).toHaveBeenLastCalledWith({
      textTracks: [
        { index: 0, language: "zho-Hans-CN", selected: false },
        { index: 1, language: "zh-Hant-TW", selected: true },
      ],
    });
    await f.render({ source, selectedTextTrack: { type: "disabled" }, onTextTracks: selected });
    expect(node.fields.suppressCaptions).toBe(true);
    expect(node.fields.subtitleTrack).toBe("");
    expect(
      selected.mock.lastCall?.[0].textTracks.some(
        ({ selected }: { selected: boolean }) => selected,
      ),
    ).toBe(false);
  } finally {
    f.root.unmount();
  }
});

it("preserves a native error followed by finished without reporting a successful end", async () => {
  const f = setup();
  const end = vi.fn(),
    error = vi.fn(),
    buffer = vi.fn(),
    observed = vi.fn();
  try {
    await f.render({
      source: { uri: "https://cdn.invalid/missing.mp4" },
      onRokuVideoObservation: observed,
      onError: error,
      onBuffer: buffer,
      onEnd: end,
    });
    const node = f.video();
    f.scene.emit(node, "state", "buffering");
    f.scene.emit(node, "errorCode", -1);
    f.scene.emit(node, "state", "error");
    f.scene.emit(node, "state", "finished");
    await f.settle();
    expect(observed.mock.calls.map(([e]) => e.snapshot.state)).toEqual([
      "buffering",
      "error",
      "finished",
    ]);
    expect(buffer).toHaveBeenLastCalledWith({ isBuffering: false });
    expect(end).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledExactlyOnceWith({
      error: expect.objectContaining({ code: -1, errorCode: "-1" }),
    });
    f.scene.emit(node, "state", "playing");
    f.scene.emit(node, "positionInfo", { epoch: 0, video: 12 });
    f.scene.emit(node, "state", "finished");
    expect(end).toHaveBeenCalledOnce();
  } finally {
    f.root.unmount();
  }
});
