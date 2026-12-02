import { nativeAudioResources } from "../react-native/environment";
import { emitDeviceEventFromHost } from "../react-native/nativeModules";
import {
  audioSource,
  audioWarning,
  runAudioCommands,
  type ImperativeAudio,
} from "../media/imperativeAudio";
import { notifyMediaObserver } from "../media/mediaObserver";
import { configureAudioMode, decoderLoaded, unsupportedAudio } from "./expoAudioPlayer";

interface Intent {
  shouldPlay?: boolean;
  positionMillis?: number;
  isMuted?: boolean;
  isLooping?: boolean;
  volume?: number;
  rate?: number;
  progressUpdateIntervalMillis?: number;
}
interface Sound {
  player: ImperativeAudio;
  loaded: boolean;
}

function status({ player, loaded }: Sound, finished = false) {
  const sample = player.snapshot;
  if (!loaded || !player.source || sample.state === "error")
    return { isLoaded: false, ...(sample.errorMessage ? { error: sample.errorMessage } : {}) };
  return {
    isLoaded: true,
    uri: player.source.uri,
    shouldPlay: !player.paused,
    isPlaying: sample.state === "playing",
    isBuffering: sample.state === "buffering",
    isMuted: player.muted,
    volume: player.muted ? 0 : 1,
    rate: 1,
    shouldCorrectPitch: true,
    isLooping: player.loop,
    didJustFinish: finished,
    progressUpdateIntervalMillis: player.interval,
    positionMillis: Math.round((sample.position ?? 0) * 1000),
    ...(sample.duration === undefined
      ? {}
      : { durationMillis: Math.round(sample.duration * 1000) }),
  };
}

function apply(sound: Sound, intent: Intent) {
  const { player } = sound;
  if (intent.rate !== undefined && intent.rate !== 1) audioWarning("variable playback speed");
  if (intent.volume !== undefined && intent.volume !== 0 && intent.volume !== 1)
    audioWarning("per-player volume between mute and full volume");
  player.configure({
    muted: intent.isMuted === true || intent.volume === 0 ? true : intent.isMuted,
    loop: intent.isLooping,
    interval: intent.progressUpdateIntervalMillis,
  });
  if (intent.shouldPlay !== undefined) player.setPaused(!intent.shouldPlay);
  if (intent.positionMillis !== undefined) player.seek(intent.positionMillis / 1000);
}

function emitSoundEvent(name: string, value: unknown): void {
  emitDeviceEventFromHost(name, (listener) => notifyMediaObserver(listener, value));
}

/** ExponentAV is the native side of upstream Audio.Sound. Keys identify decoder lifetimes. */
export function expoAVSound() {
  const sounds = new Map<number, Sound>();
  let nextKey = 0;
  const get = (key: number) => sounds.get(key) ?? unsupportedAudio("use unloaded sound");
  return {
    addListener() {},
    removeListeners() {},
    startObserving() {},
    stopObserving() {},
    setAudioMode: configureAudioMode,
    async setAudioIsEnabled(enabled: boolean) {
      if (!enabled) runAudioCommands(sounds.values(), ({ player }) => player.setPaused(true));
    },
    async loadForSound(source: unknown, initial: Intent = {}) {
      const host = nativeAudioResources();
      if (!host) unsupportedAudio("loadForSound");
      // Reject unsupported sources before the upstream Sound marks itself loaded.
      const resolved = audioSource(source);
      if (!resolved) unsupportedAudio("loadForSound");
      const key = ++nextKey;
      return new Promise((resolve, reject) => {
        const fail = (message: string) => {
          if (!sounds.has(key)) return;
          clearTimeout(timer);
          sounds.delete(key);
          sound.player.release();
          if (sound.loaded) emitSoundEvent("ExponentAV.onError", { key, error: message });
          else reject(new Error(message));
        };
        const player = host.create(
          (event) => {
            const sample = event.snapshot;
            if (event.kind === "error") {
              fail(sample.errorMessage ?? `Audio decoder error ${sample.errorCode ?? ""}`);
              return;
            }
            if (!sound.loaded && decoderLoaded(sample)) {
              clearTimeout(timer);
              sound.loaded = true;
              resolve([key, status(sound)]);
            } else if (sound.loaded) {
              emitSoundEvent("didUpdatePlaybackStatus", {
                key,
                status: status(sound, event.kind === "state" && sample.state === "finished"),
              });
            }
          },
          () => {
            if (!sounds.delete(key)) return;
            clearTimeout(timer);
            if (!sound.loaded) reject(new Error("The audio host retired during loading"));
          },
        );
        const sound: Sound = { player, loaded: false };
        sounds.set(key, sound);
        const timer = setTimeout(() => fail("The audio decoder did not become ready"), 30000);
        try {
          player.replace(resolved);
          apply(sound, initial);
        } catch (err) {
          fail(err instanceof Error ? err.message : String(err));
        }
      });
    },
    async getStatusForSound(key: number) {
      return status(get(key));
    },
    async setStatusForSound(key: number, intent: Intent) {
      const sound = get(key);
      apply(sound, intent);
      return status(sound);
    },
    async replaySound(key: number, intent: Intent = {}) {
      const sound = get(key);
      apply(sound, { ...intent, positionMillis: 0, shouldPlay: true });
      return status(sound);
    },
    async unloadForSound(key: number) {
      const sound = get(key);
      sounds.delete(key);
      sound.player.release();
      return { isLoaded: false };
    },
  };
}
