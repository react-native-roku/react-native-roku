import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createNativeRoot } from "../react-native/createNativeRoot";
import { nativeAudioResources } from "../react-native/environment";

import { View } from "../react-native/primitives";

import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

import type { AudioObservation } from "./audioSession";
import { AudioResources, audioSource } from "./imperativeAudio";
import { developmentWarnings } from "../host/degrade.fixture";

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
  const player = nativeAudioResources()!.create(() => {});
  const source = { uri: "pkg:/sounds/tap.wav", type: "wav" };
  player.replace(audioSource(source));
  await settle();
  const sound = [...scene.nodes.values()].find((node) => node.type === "soundEffect")!;
  expect(sound.fields).toMatchObject({ uri: source.uri, volume: 50 });
  expect(player.snapshot.ready).toBeFalsy();
  scene.emit(sound, "loadStatus", "ready");
  expect(player.snapshot.ready).toBe(true);
  player.setPaused(false);
  expect(sound.fields.control).toBe("play");
  expect(player.snapshot.state).not.toBe("playing");
  scene.emit(sound, "state", "playing");
  expect(player.snapshot.state).toBe("playing");
  scene.emit(sound, "state", "finished");
  expect(player.snapshot.state).toBe("finished");
  const plays = () =>
    scene.operations.filter(
      (op) => op.node === sound.id && op.field === "control" && op.value === "play",
    ).length;
  const beforeReplay = plays();
  player.setPaused(false);
  expect(plays()).toBe(beforeReplay + 1);
  expect(() => player.seek(1)).toThrow(/zero/);
  player.release();
  await settle();
  expect(scene.nodes.has(sound.id)).toBe(false);
  const missing = nativeAudioResources()!.create(() => {});
  missing.replace(audioSource(source));
  await settle();
  const other = [...scene.nodes.values()].find((node) => node.type === "soundEffect")!;
  scene.emit(other, "loadStatus", "failed");
  expect(missing.snapshot.errorMessage).toMatch(/could not be loaded/);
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
