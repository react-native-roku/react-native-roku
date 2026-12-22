import { createElement, useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import trackPlayerFactory from "../../legacy/builtInModules/TrackPlayerModule";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { NativeModules, nativeAudioResources } from "../react-native/environment";
import { DeviceEventEmitter, NativeEventEmitter } from "../react-native/nativeModules";
import { View } from "../react-native/primitives";
import { requireModule } from "../services/expoNativeModules";
import { registerNativeModule } from "../services/nativeModuleRegistry";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { getTrackPlayerModule } from "../../legacy/media/trackPlayerModule";
import type { AudioObservation } from "./audioSession";
import { AudioResources, audioSource } from "./imperativeAudio";
import { developmentWarnings } from "../host/degrade.fixture";

// The build registers this when react-native-track-player is installed.
registerNativeModule("TrackPlayerModule", trackPlayerFactory);
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (s: string) => s.length * 8 }),
};
const ticks = async () => {
  await new Promise((resolve) => setTimeout(resolve, 10));
};
const teardowns: (() => void)[] = [];
afterEach(() => {
  for (const end of teardowns.splice(0).reverse()) end();
  vi.restoreAllMocks();
});
function setup() {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { text, viewport: { width: 640, height: 360 } });
  teardowns.push(() => root.unmount());
  root.render(createElement(View, { nativeID: "home-card" }));
  const settle = async () => {
    await ticks();
    await root.whenCommitted();
    await ticks();
  };
  const audio = () => [...scene.nodes.values()].find((n) => n.type === "audio")!;
  return { root, scene, settle, audio };
}

describe("imperative audio through the application root", () => {
  it("drives the Audio and ContentNode through Expo's native class and emits decoder observations", async () => {
    const { root, scene, settle, audio } = setup();
    const expo = requireModule("ExpoAudio") as any;
    const player = new expo.AudioPlayer(
      { uri: "https://fixture.invalid/one.m4a?sig=abc", headers: { Accept: "audio/mp4" } },
      250,
    );
    const listener = vi.fn();
    player.addListener("playbackStatusUpdate", listener);
    player.play();
    await settle();
    const node = audio();
    expect(node.fields).toMatchObject({ control: "play", notificationInterval: 0.25 });
    expect(node.fields.content).toMatchObject({
      fields: { streamFormat: "mp4", httpHeaders: ["Accept: audio/mp4"] },
    });
    expect(player.currentStatus).toMatchObject({ playing: false, isLoaded: false });
    scene.emit(node, "duration", 46);
    scene.emit(node, "state", "playing");
    scene.emit(node, "position", 3);
    expect(listener).toHaveBeenLastCalledWith(
      expect.objectContaining({ playing: true, currentTime: 3, duration: 46 }),
    );
    player.pause();
    player.muted = true;
    player.loop = true;
    await player.seekTo(17);
    await settle();
    expect(node.fields).toMatchObject({ control: "pause", seek: 17, mute: true, loop: true });
    expect(player.currentTime).toBe(3);
    root.render(createElement(View, { nativeID: "another-screen" }));
    await settle();
    expect(audio()).toBe(node);
    player.replace({ uri: "pkg:/music/new.flac" });
    await settle();
    expect(scene.nodes.has(node.id)).toBe(false);
    expect(player.currentStatus).toMatchObject({ playing: false, currentTime: 0 });
    player.remove();
    await settle();
    expect(audio()).toBeUndefined();
    expect(scene.listenerCount).toBe(0);
  });
  it("publishes an Expo failed status on a native decoder error and clears it on replacement", async () => {
    const { scene, settle, audio } = setup();
    const expo = requireModule("ExpoAudio") as {
      AudioPlayer: typeof import("../services/expoAudioPlayer").ExpoAudioPlayer;
    };
    const player = new expo.AudioPlayer("pkg:/songs/theme.mp3");
    const observer = vi.fn();
    player.addListener("playbackStatusUpdate", observer);
    player.play();
    await settle();
    const node = audio();
    scene.emit(node, "state", "buffering");
    scene.emit(node, "errorCode", -3);
    expect(observer).toHaveBeenLastCalledWith(
      expect.objectContaining({
        playbackState: "failed",
        playing: false,
        isBuffering: false,
        isLoaded: false,
        error: expect.any(String),
      }),
    );
    scene.emit(node, "errorMsg", "unsupported decoder");
    scene.emit(node, "state", "error");
    expect(player.currentStatus.error).toBe("unsupported decoder");

    player.replace("pkg:/songs/replacement.mp3");
    await settle();
    expect(scene.nodes.has(node.id)).toBe(false);
    expect(player.currentStatus).toMatchObject({ playbackState: "none", isLoaded: false });
    expect(player.currentStatus.error).toBeUndefined();
    scene.emit(audio(), "state", "playing");
    expect(observer).toHaveBeenLastCalledWith(
      expect.objectContaining({ playing: true, isLoaded: true, playbackState: "playing" }),
    );
  });

  it("waits for decoder readiness in AV.Sound and events carry the same numeric key received on load", async () => {
    const { scene, settle, audio } = setup();
    const av = requireModule("ExponentAV") as any;
    const loaded = vi.fn();
    const waiting = av
      .loadForSound(
        { uri: "pkg:/songs/theme.mp3" },
        { shouldPlay: false, progressUpdateIntervalMillis: 200 },
      )
      .then(loaded);
    await settle();
    expect(loaded).not.toHaveBeenCalled();
    const node = audio();
    expect(node.fields.control).toBe("prebuffer");
    scene.emit(node, "duration", 4.5);
    await waiting;
    const [key, status] = loaded.mock.calls[0][0];
    expect(status).toMatchObject({ isLoaded: true, isPlaying: false, durationMillis: 4500 });
    const seen = vi.fn(),
      sub = new NativeEventEmitter(av).addListener("didUpdatePlaybackStatus", seen);
    teardowns.push(() => sub.remove());
    await av.setStatusForSound(key, { shouldPlay: true, positionMillis: 1500 });
    expect(node.fields.seek).toBe(1.5);
    scene.emit(node, "state", "playing");
    scene.emit(node, "position", 1.5);
    expect(seen).toHaveBeenLastCalledWith(
      expect.objectContaining({
        key,
        status: expect.objectContaining({ isPlaying: true, positionMillis: 1500 }),
      }),
    );
    await expect(av.unloadForSound(key)).resolves.toEqual({ isLoaded: false });
    await settle();
    expect(audio()).toBeUndefined();
  });
  it("retains Expo AV status and error delivery through sibling listener faults", async () => {
    const { scene, settle, audio } = setup();
    const av = requireModule("ExponentAV") as any;
    const loading = av.loadForSound({ uri: "pkg:/songs/theme.mp3" });
    await settle();
    const node = audio();
    scene.emit(node, "duration", 5);
    const [key] = await loading;
    const emitter = new NativeEventEmitter(av);
    const status = vi.fn(),
      errors = vi.fn();
    const subscriptions = [
      emitter.addListener("didUpdatePlaybackStatus", () => {
        throw Error("status observer threw");
      }),
      emitter.addListener("didUpdatePlaybackStatus", status),
      emitter.addListener("ExponentAV.onError", async () => {
        throw Error("error observer rejected");
      }),
      emitter.addListener("ExponentAV.onError", errors),
    ];
    teardowns.push(() => subscriptions.forEach((subscription) => subscription.remove()));
    scene.emit(node, "position", 1.5);
    scene.emit(node, "errorMsg", "audio read unavailable");
    await settle();
    expect(status).toHaveBeenCalledExactlyOnceWith({
      key,
      status: expect.objectContaining({ isLoaded: true, positionMillis: 1500 }),
    });
    expect(errors).toHaveBeenCalledExactlyOnceWith({ key, error: "audio read unavailable" });
    expect(warnings.count("C31_MEDIA_OBSERVER")).toBe(1);
    expect(audio()).toBeUndefined();
    await expect(av.getStatusForSound(key)).rejects.toThrow(/unloaded sound/);
  });

  it("preserves the last accepted sound intent when the native pause command fails", async () => {
    const { scene, settle, audio } = setup();
    const av = requireModule("ExponentAV") as any;
    const loading = av.loadForSound({ uri: "pkg:/songs/theme.mp3" }, { shouldPlay: true });
    await settle();
    const node = audio();
    scene.emit(node, "state", "playing");
    scene.emit(node, "duration", 5);
    const [key] = await loading;
    const failure = new Error("native pause was refused");
    const set = scene.set.bind(scene);
    const port = vi.spyOn(scene, "set").mockImplementation((ref, field, value) => {
      if (ref === node && field === "control" && value === "pause") throw failure;
      set(ref, field, value);
    });
    await expect(av.setStatusForSound(key, { shouldPlay: false })).rejects.toBe(failure);
    expect(node.fields.control).toBe("play");
    await expect(av.getStatusForSound(key)).resolves.toMatchObject({
      isPlaying: true,
      shouldPlay: true,
    });
    port.mockRestore();
    await expect(av.setStatusForSound(key, { shouldPlay: false })).resolves.toMatchObject({
      shouldPlay: false,
    });
    expect(node.fields.control).toBe("pause");
  });

  it("pauses other Expo Audio players when one decoder refuses deactivation", async () => {
    const { scene, settle } = setup();
    const expo = requireModule("ExpoAudio") as any;
    const first = new expo.AudioPlayer("pkg:/music/one.mp3");
    const second = new expo.AudioPlayer("pkg:/music/two.mp3");
    first.play();
    second.play();
    await settle();
    const nodes = [...scene.nodes.values()].filter((node) => node.type === "audio");
    expect(nodes).toHaveLength(2);
    const [refused, peer] = nodes;
    expect(nodes.map((node) => node.fields.control)).toEqual(["play", "play"]);
    const failure = new Error("Roku decoder refused deactivation");
    const set = scene.set.bind(scene);
    const writer = vi.spyOn(scene, "set").mockImplementation((node, field, value) => {
      if (node === refused && field === "control" && value === "pause") throw failure;
      set(node, field, value);
    });
    await expect(expo.setIsAudioActiveAsync(false)).rejects.toBe(failure);
    expect(refused.fields.control).toBe("play");
    expect(peer.fields.control).toBe("pause");
    writer.mockRestore();
    await expo.setIsAudioActiveAsync(false);
    expect(nodes.map((node) => node.fields.control)).toEqual(["pause", "pause"]);
    first.remove();
    second.remove();
  });

  it("pauses other Expo AV sounds when one decoder refuses deactivation", async () => {
    const { scene, settle } = setup();
    const av = requireModule("ExponentAV") as any;
    const first = av.loadForSound({ uri: "pkg:/music/one.mp3" }, { shouldPlay: true });
    const second = av.loadForSound({ uri: "pkg:/music/two.mp3" }, { shouldPlay: true });
    await settle();
    const nodes = [...scene.nodes.values()].filter((node) => node.type === "audio");
    expect(nodes).toHaveLength(2);
    for (const node of nodes) scene.emit(node, "duration", 5);
    const [[firstKey], [secondKey]] = await Promise.all([first, second]);
    const [refused, peer] = nodes;
    expect(nodes.map((node) => node.fields.control)).toEqual(["play", "play"]);
    const failure = new Error("Roku decoder refused deactivation");
    const set = scene.set.bind(scene);
    const writer = vi.spyOn(scene, "set").mockImplementation((node, field, value) => {
      if (node === refused && field === "control" && value === "pause") throw failure;
      set(node, field, value);
    });
    await expect(av.setAudioIsEnabled(false)).rejects.toBe(failure);
    expect(refused.fields.control).toBe("play");
    expect(peer.fields.control).toBe("pause");
    await expect(av.getStatusForSound(firstKey)).resolves.toMatchObject({ shouldPlay: true });
    await expect(av.getStatusForSound(secondKey)).resolves.toMatchObject({ shouldPlay: false });
    writer.mockRestore();
    await av.setAudioIsEnabled(false);
    expect(nodes.map((node) => node.fields.control)).toEqual(["pause", "pause"]);
    await av.unloadForSound(firstKey);
    await av.unloadForSound(secondKey);
  });

  it("rejects AV.Sound decoder failure and forgets the subscription and media node", async () => {
    const { scene, settle, audio } = setup();
    const av = requireModule("ExponentAV") as any;
    const result = av.loadForSound({ uri: "https://fixture.invalid/missing.mp3" });
    const fails = expect(result).rejects.toThrow("not playable");
    await settle();
    scene.emit(audio(), "errorMsg", "not playable");
    await fails;
    await settle();
    expect(audio()).toBeUndefined();
  });
  it("mounts Expo players made during component render without replacing the screen or its focus identity", async () => {
    const { root, scene, settle } = setup();
    const unmounted = vi.fn(),
      mounted = vi.fn();
    const expo = requireModule("ExpoAudio") as any;
    function Screen() {
      useEffect(() => {
        mounted();
        const p = new expo.AudioPlayer("pkg:/a.mp3");
        return () => {
          p.release();
          unmounted();
        };
      }, []);
      return createElement(View, { nativeID: "screen-card" });
    }
    root.render(createElement(Screen));
    await settle();
    expect(mounted).toHaveBeenCalledTimes(1);
    expect(unmounted).not.toHaveBeenCalled();
    root.unmount();
    await ticks();
    expect(unmounted).toHaveBeenCalledTimes(1);
    expect(scene.nodes.size).toBe(1);
  });
  it("advances TrackPlayer's queue on a real finish event through listener faults", async () => {
    const { scene, audio, settle } = setup();
    const tp = (NativeModules as Record<string, unknown>).TrackPlayerModule as ReturnType<
      typeof getTrackPlayerModule
    >;
    await tp.setupPlayer();
    await tp.updateOptions({ progressUpdateEventInterval: 1 });
    const changes = vi.fn(),
      sub = DeviceEventEmitter.addListener("playback-active-track-changed", changes);
    teardowns.push(() => sub.remove());
    const observe = vi.fn();
    const ended = (value: unknown) => (value as { state?: string }).state === "ended";
    const throwing = DeviceEventEmitter.addListener("playback-state", (value) => {
      if (ended(value)) throw Error("state observer threw");
    });
    const rejecting = DeviceEventEmitter.addListener("playback-state", async (value) => {
      if (ended(value)) throw Error("state observer rejected");
    });
    const healthy = DeviceEventEmitter.addListener("playback-state", observe);
    teardowns.push(
      () => throwing.remove(),
      () => rejecting.remove(),
      () => healthy.remove(),
    );
    await tp.add([
      { id: "a", url: "pkg:/music/a.mp3" },
      { id: "b", url: "pkg:/music/b.mp3" },
    ]);
    await tp.play();
    await settle();
    const first = audio();
    await expect(tp.getPlaybackState()).resolves.toEqual({ state: "loading" });
    scene.emit(first, "state", "playing");
    scene.emit(first, "position", 1.4);
    scene.emit(first, "duration", 12);
    await expect(tp.getProgress()).resolves.toEqual({ duration: 12, position: 1.4, buffered: 0 });
    await tp.pause();
    await tp.seekTo(4.1);
    await tp.play();
    expect(first.fields.seek).toBe(4.1);
    scene.emit(first, "state", "finished");
    await settle();
    expect(changes).toHaveBeenLastCalledWith(
      expect.objectContaining({ lastIndex: 0, index: 1, lastPosition: 1.4 }),
    );
    expect(observe).toHaveBeenCalledWith({ state: "ended" });
    expect(warnings.count("C31_MEDIA_OBSERVER")).toBe(1);
    expect(scene.nodes.has(first.id)).toBe(false);
    expect(audio().fields.content).toMatchObject({ fields: { url: "pkg:/music/b.mp3" } });
    await tp.reset();
    await settle();
    expect(audio()).toBeUndefined();
  });
  it("advances and mutates Expo playlists without rebuilding a still-active decoder", async () => {
    const { scene, settle, audio } = setup();
    const mod = requireModule("ExpoAudio") as any;
    const playlist = new mod.AudioPlaylist(["pkg:/a.mp3", "pkg:/b.mp3"], 200, "all");
    const changed = vi.fn();
    playlist.addListener("trackChanged", changed);
    playlist.play();
    await settle();
    const first = audio();
    scene.emit(first, "state", "playing");
    playlist.insert("pkg:/insert.mp3", 0);
    await settle();
    expect(audio()).toBe(first);
    expect(playlist.currentIndex).toBe(1);
    scene.emit(first, "state", "finished");
    await settle();
    expect(changed).toHaveBeenLastCalledWith({ previousIndex: 1, currentIndex: 2 });
    expect(audio().fields.content).toMatchObject({ fields: { url: "pkg:/b.mp3" } });
    playlist.next();
    await settle();
    expect(playlist.currentIndex).toBe(0);
    playlist.remove(0);
    await settle();
    expect(audio().fields.content).toMatchObject({ fields: { url: "pkg:/a.mp3" } });
    playlist.clear();
    playlist.release();
    await settle();
    expect(audio()).toBeUndefined();
  });
  it("does not guess a decoder format or allow newlines in request headers", () => {
    expect(() => audioSource("https://fixture.invalid/stream")).toThrow("audio format");
    expect(
      audioSource({ uri: "https://fixture.invalid/stream", overrideFileExtensionAndroid: "m3u8" }),
    ).toMatchObject({ format: "hls" });
    expect(() => audioSource({ uri: "pkg:/a.mp3", headers: { Header: "a\nb" } })).toThrow(
      "Invalid audio request header",
    );
  });
});

it("loads packaged PCM WAV through SoundEffect and conditions sound status on actual SDK events", async () => {
  const { scene, settle } = setup();
  const av = requireModule("ExponentAV") as any;
  const source = { uri: "pkg:/sounds/tap.wav", type: "wav" };
  let didLoad = false;
  const pending = av
    .loadForSound(source, { shouldPlay: false })
    .then((result: [number, object]) => {
      didLoad = true;
      return result;
    });
  await settle();
  const sound = [...scene.nodes.values()].find((node) => node.type === "soundEffect")!;
  expect(sound.fields).toMatchObject({ uri: source.uri, volume: 50 });
  expect(didLoad).toBe(false);
  scene.emit(sound, "loadStatus", "ready");
  const [id, loaded] = await pending;
  expect(loaded).toMatchObject({ isLoaded: true, isPlaying: false });
  await av.setStatusForSound(id, { shouldPlay: true });
  expect(sound.fields.control).toBe("play");
  expect(await av.getStatusForSound(id)).toMatchObject({ isPlaying: false });
  scene.emit(sound, "state", "playing");
  expect(await av.getStatusForSound(id)).toMatchObject({ isPlaying: true });
  scene.emit(sound, "state", "finished");
  expect(await av.getStatusForSound(id)).toMatchObject({ isPlaying: false });
  const plays = () =>
    scene.operations.filter(
      (op) => op.node === sound.id && op.field === "control" && op.value === "play",
    ).length;
  const beforeReplay = plays();
  await av.replaySound(id);
  expect(plays()).toBe(beforeReplay + 1);
  await expect(av.setStatusForSound(id, { positionMillis: 1000 })).rejects.toThrow(/zero/);
  await av.unloadForSound(id);
  await settle();
  expect(scene.nodes.has(sound.id)).toBe(false);
  const missing = av.loadForSound(source, {});
  await settle();
  const other = [...scene.nodes.values()].find((node) => node.type === "soundEffect")!;
  scene.emit(other, "loadStatus", "failed");
  await expect(missing).rejects.toThrow(/could not be loaded/);
});

const warnings = developmentWarnings();

it("keeps delivering resource updates when a listener throws or rejects", async () => {
  const resources = new AudioResources();
  const syncFailure = () => {
    throw Error("resource listener threw");
  };
  const asyncFailure = async () => {
    throw Error("resource listener rejected");
  };
  const delivered = vi.fn();
  try {
    resources.subscribe(syncFailure);
    resources.subscribe(asyncFailure);
    resources.subscribe(delivered);
    resources.update();
    await Promise.resolve();
    resources.update();
    await Promise.resolve();
    await Promise.resolve();

    expect(delivered).toHaveBeenCalledTimes(2);
    expect(warnings.count("C31_AUDIO_LISTENER")).toBe(1);
  } finally {
    resources.dispose();
  }
});

it("retires every media resource when earlier release observers fail", async () => {
  const owner = new AudioResources();
  const released: string[] = [];
  const players = [
    owner.create(
      () => undefined,
      () => {
        released.push("threw");
        throw Error("release observer failed");
      },
    ),
    owner.create(
      () => undefined,
      async () => {
        released.push("rejected");
        throw Error("release observer rejected");
      },
    ),
    owner.create(
      () => undefined,
      () => released.push("released"),
    ),
  ];
  for (const player of players) player.replace(audioSource("pkg:/music/example.mp3"));
  await Promise.resolve();
  expect(owner.snapshot()).toHaveLength(3);
  expect(() => owner.dispose()).not.toThrow();
  await Promise.resolve();
  expect(released).toEqual(["threw", "rejected", "released"]);
  expect(owner.snapshot()).toEqual([]);
  for (const player of players) expect(() => player.seek(1)).toThrow("C31_AUDIO_RETIRED");
  expect(warnings.count("C31_MEDIA_OBSERVER")).toBe(1);
});

it("forwards imperative audio observer results while preserving native observations", async () => {
  const { scene, settle, audio } = setup();
  const observed: AudioObservation[] = [];
  const player = nativeAudioResources()!.create(async (event) => {
    observed.push(event);
    throw Error("imperative observer rejected");
  });
  player.replace(audioSource("pkg:/songs/example.mp3"));
  player.setPaused(false);
  await settle();
  const decoder = audio();
  scene.emit(decoder, "state", "playing");
  scene.emit(decoder, "position", 5);
  scene.emit(decoder, "errorMsg", "decoder lost its data");
  await settle();
  expect(observed.map(({ kind }) => kind)).toEqual(["state", "progress", "error"]);
  expect(observed[1].snapshot).toMatchObject({ state: "playing", position: 5 });
  expect(player.snapshot.errorMessage).toBe("decoder lost its data");
  expect(warnings.count("C31_MEDIA_OBSERVER")).toBe(1);
});
