import { nativeAudioResources } from "../react-native/environment";
import { audioSource, audioWarning, type ImperativeAudio } from "../media/imperativeAudio";
import type { AudioSnapshot } from "../media/audioSession";
import { SharedObject, UnavailabilityError } from "./expoModuleClasses";

let nextId = 0;
const initial: AudioSnapshot = { state: "none" };

export function decoderLoaded(value: AudioSnapshot) {
  return (
    value.state !== "error" &&
    !value.errorCode &&
    !value.errorMessage &&
    (value.ready === true ||
      value.state === "playing" ||
      value.state === "paused" ||
      value.state === "finished" ||
      value.duration !== undefined)
  );
}

/** Expo constructs this class in its hook and patches replace and setPlaybackRate on the prototype. */
export class ExpoAudioPlayer extends SharedObject<Record<string, (...args: any[]) => void>> {
  readonly id = `roku-player-${++nextId}`;
  readonly isAudioSamplingSupported = false;
  private decoder?: ImperativeAudio;
  private failed?: string;
  private released = false;
  private source?: ReturnType<typeof audioSource>;
  private readonly interval: number;
  shouldCorrectPitch = true;
  constructor(source?: unknown, updateInterval = 500) {
    super();
    this.interval = Number.isFinite(updateInterval) && updateInterval >= 0 ? updateInterval : 500;
    this.replace(source);
  }
  private attach() {
    if (this.released || this.decoder) return;
    this.decoder = nativeAudioResources()?.create(
      () => this.emit("playbackStatusUpdate", this.currentStatus),
      () => {
        this.decoder = undefined;
      },
    );
    if (this.decoder) {
      this.decoder.configure({ interval: this.interval });
      this.decoder.replace(this.source);
    }
  }
  private get native() {
    return this.decoder?.snapshot ?? initial;
  }
  private get failure() {
    const { state, errorCode, errorMessage } = this.native;
    if (this.failed !== undefined) return this.failed || "Audio source failed";
    if (errorMessage) return errorMessage;
    if (errorCode) return `Audio decoder error (${errorCode})`;
    if (state === "error") return "Audio decoder error";
  }
  get playing() {
    return !this.failure && this.native.state === "playing";
  }
  get paused() {
    return !this.playing;
  }
  get isLoaded() {
    return this.failed === undefined && decoderLoaded(this.native);
  }
  get isBuffering() {
    return !this.failure && this.native.state === "buffering";
  }
  get currentTime() {
    return this.native.position ?? 0;
  }
  set currentTime(value: number) {
    this.decoder?.seek(value);
  }
  get duration() {
    return this.native.duration ?? 0;
  }
  get muted() {
    return this.decoder?.muted ?? false;
  }
  set muted(value: boolean) {
    this.decoder?.configure({ muted: value });
  }
  get loop() {
    return this.decoder?.loop ?? false;
  }
  set loop(value: boolean) {
    this.decoder?.configure({ loop: value });
  }
  get playbackRate() {
    return 1;
  }
  set playbackRate(value: number) {
    this.setPlaybackRate(value);
  }
  get volume() {
    return this.muted ? 0 : 1;
  }
  set volume(value: number) {
    if (value === 0 || value === 1) this.muted = value === 0;
    else audioWarning("per-player volume between mute and full volume");
  }
  get currentStatus() {
    const error = this.failure;
    return {
      id: this.id,
      currentTime: this.currentTime,
      duration: this.duration,
      mute: this.muted,
      // Expo’s Apple TV player uses "failed" for decoder errors.
      playbackState: error ? "failed" : this.native.state,
      timeControlStatus: this.isBuffering ? "waiting" : this.playing ? "playing" : "paused",
      reasonForWaitingToPlay: this.isBuffering ? "buffering" : "",
      playing: this.playing,
      loop: this.loop,
      didJustFinish: !error && this.native.state === "finished",
      isBuffering: this.isBuffering,
      isLoaded: this.isLoaded,
      playbackRate: 1,
      shouldCorrectPitch: this.shouldCorrectPitch,
      ...(error ? { error } : {}),
    };
  }
  replace(source: unknown) {
    if (this.released) return;
    this.failed = undefined;
    try {
      this.source = audioSource(source);
    } catch (error) {
      this.source = undefined;
      this.failed = error instanceof Error ? error.message : String(error);
      audioWarning("playback of an unresolved or unsupported audio source");
    }
    if (this.decoder) this.decoder.replace(this.source);
    else this.attach();
    this.emit("playbackStatusUpdate", this.currentStatus);
  }
  play() {
    this.attach();
    if (this.decoder && this.source) this.decoder.setPaused(false);
  }
  pause() {
    this.decoder?.setPaused(true);
  }
  async seekTo(seconds: number) {
    this.decoder?.seek(seconds);
  }
  setPlaybackRate(rate: number, _quality?: string) {
    if (rate !== 1) audioWarning("variable playback speed");
  }
  setActiveForLockScreen() {
    audioWarning("system lock-screen controls");
  }
  clearLockScreenControls() {}
  updateLockScreenMetadata() {}
  setAudioSamplingEnabled(enabled: boolean) {
    if (enabled) audioWarning("raw sample callbacks");
  }
  remove() {
    this.release();
  }
  override release() {
    this.released = true;
    this.decoder?.release();
    this.decoder = undefined;
    this.removeAllListeners("playbackStatusUpdate");
  }
}

export function configureAudioMode(
  mode: { shouldPlayInBackground?: boolean; staysActiveInBackground?: boolean } = {},
) {
  if (mode.shouldPlayInBackground || mode.staysActiveInBackground)
    audioWarning("continued decoding after the Roku channel exits");
  return Promise.resolve();
}

export function unsupportedAudio(member: string): never {
  throw new UnavailabilityError("expo-av", member);
}
