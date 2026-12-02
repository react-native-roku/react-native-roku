import { createElement, useSyncExternalStore, type ReactNode } from "react";
import { RokuHostError } from "../scene/sceneGraph.types";
import { degraded, warnOnce } from "../host/degrade";
import {
  SceneGraphAudio,
  validateAudioSource,
  type SceneAudioSource,
  type SceneGraphAudioRef,
} from "./SceneGraphAudio";
import type { AudioObservation, AudioSnapshot } from "./audioSession";
import { notifyMediaObserver } from "./mediaObserver";

const empty: AudioSnapshot = Object.freeze({ state: "none" });
const formats: Record<string, SceneAudioSource["format"]> = {
  wav: "wav",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  mp3: "mp3",
  mpeg: "mp3",
  "audio/mpeg": "mp3",
  mp4: "mp4",
  m4a: "mp4",
  m4b: "mp4",
  "audio/mp4": "mp4",
  flac: "flac",
  "audio/flac": "flac",
  m3u8: "hls",
  hls: "hls",
  "application/vnd.apple.mpegurl": "hls",
  aac: "es.aac-adts",
  "audio/aac": "es.aac-adts",
};

export function audioSource(value: unknown): SceneAudioSource | undefined {
  if (value == null) return undefined;
  const source = (typeof value === "string" ? { uri: value } : value) as {
    uri?: string;
    headers?: Record<string, string>;
    overrideFileExtensionAndroid?: string;
    contentType?: string;
  };
  if (typeof source.uri !== "string")
    throw new RokuHostError("C31_AUDIO_URI", "Expected a resolved audio URI");
  const suffix = /\.([^./?#]+)$/.exec(source.uri.split(/[?#]/, 1)[0])?.[1];
  const format =
    formats[
      (source.overrideFileExtensionAndroid ?? source.contentType ?? suffix ?? "").toLowerCase()
    ];
  if (!format)
    throw new RokuHostError("C31_AUDIO_FORMAT", "Cannot determine this source's audio format");
  const result = { uri: source.uri, headers: source.headers, format };
  validateAudioSource(result);
  return result;
}

/** Preserve the first refusal after attempting the command on every live resource. */
export function runAudioCommands<T>(resources: Iterable<T>, command: (resource: T) => void): void {
  let failure: { reason: unknown } | undefined;
  for (const resource of resources) {
    try {
      command(resource);
    } catch (reason) {
      failure ??= { reason };
    }
  }
  if (failure) throw failure.reason;
}

/** Nonvisual decoder resources share the app root and survive screen navigation. */
export class AudioResources {
  private readonly players = new Set<ImperativeAudio>();
  private readonly listeners = new Set<() => void>();
  private rendered: ReactNode[] = [];
  private queued = false;
  private retired = false;
  enabled = true;
  readonly snapshot = () => this.rendered;
  readonly subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) runAudioCommands(this.players, (player) => player.setPaused(true));
  }
  create(observe: (event: AudioObservation) => void, retire?: () => void) {
    if (this.retired) throw new RokuHostError("C31_AUDIO_RETIRED", "The audio host has retired");
    const player = new ImperativeAudio(this, observe, retire);
    this.players.add(player);
    return player;
  }
  update() {
    if (this.queued || this.retired) return;
    this.queued = true;
    // Expo can construct a shared object during render. Publish after the current render completes.
    void Promise.resolve().then(() => {
      this.queued = false;
      if (this.retired) return;
      this.rendered = Array.from(this.players, (p) => p.element());
      const warn = () =>
        warnOnce(
          "audio-resource-listener",
          "C31_AUDIO_LISTENER",
          "An audio resource listener failed. Remaining updates are still delivered.",
        );
      for (const fn of this.listeners) {
        try {
          void Promise.resolve(fn()).catch(warn);
        } catch {
          warn();
        }
      }
    });
  }
  remove(player: ImperativeAudio) {
    if (this.players.delete(player)) this.update();
  }
  dispose() {
    this.retired = true;
    for (const player of this.players) player.release();
    this.rendered = [];
    this.listeners.clear();
  }
}

export function AudioResourceView({ host }: { host: AudioResources }) {
  return useSyncExternalStore(host.subscribe, host.snapshot);
}

let nextPlayer = 0;
export class ImperativeAudio {
  readonly id = `roku-audio-${++nextPlayer}`;
  snapshot: AudioSnapshot = empty;
  source?: SceneAudioSource;
  private surface: SceneGraphAudioRef | null = null;
  private version = 0;
  private retired = false;
  private pendingSeek?: number;
  paused = true;
  muted = false;
  loop = false;
  interval = 500;
  constructor(
    private host: AudioResources,
    private observe: (event: AudioObservation) => void,
    private onRelease?: () => void,
  ) {}
  private active() {
    if (this.retired) throw new RokuHostError("C31_AUDIO_RETIRED", "The audio player has retired");
  }
  replace(source: SceneAudioSource | undefined) {
    this.active();
    this.version++;
    this.snapshot = empty;
    this.surface = null;
    this.pendingSeek = undefined;
    this.source = source;
    this.host.update();
  }
  setPaused(paused: boolean) {
    this.active();
    const next = paused || !this.host.enabled;
    if (next) this.surface?.pause();
    else this.surface?.resume();
    this.paused = next;
    this.host.update();
  }
  seek(seconds: number) {
    this.active();
    if (!Number.isFinite(seconds) || seconds < 0)
      throw new RokuHostError("C31_AUDIO_SEEK", "Seek targets must be finite nonnegative seconds");
    if (this.surface) this.surface.seek(seconds);
    else this.pendingSeek = seconds;
  }
  configure(options: { muted?: boolean; loop?: boolean; interval?: number }) {
    this.active();
    if (
      options.interval !== undefined &&
      (!Number.isFinite(options.interval) || options.interval < 0)
    )
      throw new RokuHostError(
        "C31_AUDIO_INTERVAL",
        "Audio notification interval must be finite and nonnegative",
      );
    if (options.interval !== undefined) this.interval = options.interval;
    if (options.muted !== undefined) this.muted = options.muted;
    if (options.loop !== undefined) this.loop = options.loop;
    this.host.update();
  }
  stop() {
    this.active();
    this.paused = true;
    this.surface?.stop();
  }
  element() {
    if (!this.source || this.retired) return null;
    const version = this.version;
    const accept = () => !this.retired && this.version === version;
    return createElement(SceneGraphAudio, {
      key: `${this.id}-${version}`,
      source: this.source,
      paused: this.paused,
      muted: this.muted,
      repeat: this.loop,
      progressUpdateInterval: this.interval,
      ref: (surface: SceneGraphAudioRef | null) => {
        if (!accept()) return;
        this.surface = surface;
        if (surface && this.pendingSeek !== undefined) {
          surface.seek(this.pendingSeek);
          this.pendingSeek = undefined;
        }
      },
      onObservation: (event: AudioObservation) => {
        if (accept()) {
          this.snapshot = event.snapshot;
          return this.observe(event);
        }
      },
      onError: (error: Error) => {
        if (!accept()) return;
        this.snapshot = { ...this.snapshot, state: "error", errorMessage: error.message };
        return this.observe({ kind: "error", snapshot: this.snapshot });
      },
    });
  }
  release() {
    if (this.retired) return;
    this.retired = true;
    this.surface = null;
    this.source = undefined;
    this.snapshot = empty;
    this.host.remove(this);
    notifyMediaObserver(this.onRelease);
  }
}

export function audioWarning(feature: string) {
  degraded(
    "C32_PLATFORM_API",
    `The Roku audio decoder does not provide ${feature}.`,
    `audio:${feature}`,
  );
}
