import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import Sound from "./reactNativeSound";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) };
function fixture() {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { text, viewport: { width: 640, height: 360 } });
  root.render(createElement(View));
  async function commit() {
    await Promise.resolve();
    await Promise.resolve();
    await root.whenCommitted();
  }
  const media = (type = "audio") => [...scene.nodes.values()].find((node) => node.type === type);
  return { scene, root, commit, media };
}

describe("react-native-sound", () => {
  it("reports observed load, playing state, time and the completion of a finite loop", async () => {
    const f = fixture();
    const loaded = vi.fn(),
      ended = vi.fn(),
      time = vi.fn();
    const sound = new Sound("theme.mp3", loaded);
    try {
      await f.commit();
      const node = f.media()!;
      expect(sound.getFilename()).toBe("pkg:/theme.mp3");
      expect(sound.isLoaded()).toBe(false);
      expect(loaded).not.toHaveBeenCalled();
      expect(node.fields.control).toBe("prebuffer");
      f.scene.emit(node, "duration", 4);
      expect(loaded).toHaveBeenCalledExactlyOnceWith(null, { duration: 4, numberOfChannels: -1 });
      sound.setNumberOfLoops(1).play(ended);
      expect(sound.isPlaying()).toBe(false);
      f.scene.emit(node, "state", "playing");
      expect(sound.isPlaying()).toBe(true);
      f.scene.emit(node, "position", 1.25);
      sound.getCurrentTime(time);
      expect(time).toHaveBeenCalledExactlyOnceWith(1.25);
      f.scene.emit(node, "state", "finished");
      expect(ended).not.toHaveBeenCalled();
      f.scene.emit(node, "state", "playing");
      f.scene.emit(node, "state", "finished");
      expect(ended).toHaveBeenCalledExactlyOnceWith(true);
      sound.release();
      await f.commit();
      expect(f.media()).toBeUndefined();
      expect(f.scene.listenerCount).toBe(0);
    } finally {
      sound.release();
      f.root.unmount();
    }
  });

  it("waits for WAV readiness, then plays and releases independently of a pending failed sound", async () => {
    const f = fixture();
    const loaded = vi.fn(),
      failed = vi.fn(),
      ended = vi.fn();
    const effect = new Sound("select.wav", Sound.MAIN_BUNDLE, loaded);
    const missing = new Sound("https://fixture.invalid/no.mp3", failed);
    try {
      await f.commit();
      const wav = f.media("soundEffect")!;
      const mp3 = f.media()!;
      expect(wav.fields.uri).toBe("pkg:/select.wav");
      f.scene.emit(mp3, "errorMsg", "not playable");
      expect(failed.mock.calls[0]?.[0]).toEqual(new Error("not playable"));
      expect(failed).toHaveBeenCalledTimes(1);
      expect(effect.isLoaded()).toBe(false);
      f.scene.emit(wav, "loadStatus", "ready");
      expect(loaded.mock.calls).toEqual([[null, { duration: -1, numberOfChannels: -1 }]]);
      effect.play(ended);
      expect(wav.fields.control).toBe("play");
      f.scene.emit(wav, "state", "playing");
      f.scene.emit(wav, "state", "finished");
      expect(ended).toHaveBeenCalledExactlyOnceWith(true);
      await f.commit();
      expect(f.media()).toBeUndefined();
    } finally {
      missing.release();
      effect.release();
      f.root.unmount();
    }
  });

  it("never reports successful loading for an unsupported or released source", async () => {
    const f = fixture();
    const failure = vi.fn(),
      cancelled = vi.fn();
    const invalid = new Sound("movie.unsupported", failure);
    const pending = new Sound("never.mp3", cancelled);
    pending.release();
    try {
      await f.commit();
      expect(failure.mock.calls[0]?.[0]?.message).toContain("audio format");
      expect(cancelled).not.toHaveBeenCalled();
      expect(invalid.isLoaded()).toBe(false);
      expect(f.media()).toBeUndefined();
    } finally {
      invalid.release();
      f.root.unmount();
    }
  });

  it("opens the resolved asset descriptor returned by a static require", async () => {
    const f = fixture();
    const loaded = vi.fn();
    const sound = new Sound({ uri: "pkg:/sounds/select.wav" }, loaded);
    try {
      await f.commit();
      expect(sound.getFilename()).toBe("pkg:/sounds/select.wav");
      const wav = f.media("soundEffect")!;
      expect(wav.fields.uri).toBe("pkg:/sounds/select.wav");
      f.scene.emit(wav, "loadStatus", "ready");
      expect(loaded.mock.calls[0]?.[0]).toBeNull();
    } finally {
      sound.release();
      f.root.unmount();
    }
  });
});

it("completes position queries before the decoder reports a clock", async () => {
  const f = fixture();
  const sound = new Sound("theme.mp3", () => {});
  try {
    const beforeLoad = vi.fn();
    sound.getCurrentTime(beforeLoad);
    expect(beforeLoad).toHaveBeenCalledExactlyOnceWith(0);
    await f.commit();
    f.scene.emit(f.media()!, "duration", 4);
    const beforePlay = vi.fn();
    sound.getCurrentTime(beforePlay);
    expect(beforePlay).toHaveBeenCalledExactlyOnceWith(0);
  } finally {
    sound.release();
    f.root.unmount();
  }
});
