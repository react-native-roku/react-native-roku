import { nativeAudioResources } from "../react-native/environment";
import { decoderLoaded } from "../services/expoAudioPlayer";
import { audioSource, audioWarning, type ImperativeAudio } from "./imperativeAudio";
import type { AudioObservation } from "./audioSession";

interface SoundInfo {
  duration: number;
  numberOfChannels: number;
}
type Loaded = (error: Error | null, info?: SoundInfo) => void;
type SoundFile = string | number | { readonly uri: string };

function soundUri(file: SoundFile, base?: string): string {
  const name = typeof file === "object" && file !== null ? file.uri : file;
  if (typeof name !== "string" || !name) return "";
  if (/^(?:https?:\/\/|pkg:\/)/.test(name)) return name;
  if (!base && /^[^/:][^:]*$/.test(name)) return `pkg:/${name}`;
  if (base) return `${base.replace(/\/$/, "")}/${name}`;
  return name;
}

/** The react-native-sound instance owns one native audio resource until release. */
export default class Sound {
  static readonly MAIN_BUNDLE = "pkg:";
  static readonly DOCUMENT = "";
  static readonly LIBRARY = "";
  static readonly CACHES = "cachefs:";

  private readonly filename: string;
  private decoder?: ImperativeAudio;
  private timeout?: ReturnType<typeof setTimeout>;
  private onLoad?: Loaded;
  private onEnd?: (success: boolean) => void;
  private loaded = false;
  private released = false;
  private duration = -1;
  private volume = 1;
  private pan = 0;
  private speed = 1;
  private pitch = 1;
  private loops = 0;
  private remainingLoops = 0;

  constructor(
    filename: SoundFile,
    basePath?: string | Loaded,
    onLoad?: Loaded,
    options?: { speed?: number; loadSync?: boolean },
  ) {
    this.filename = soundUri(filename, typeof basePath === "string" ? basePath : undefined);
    this.onLoad = typeof basePath === "function" ? basePath : onLoad;
    if (options?.speed !== undefined) this.setSpeed(options.speed);
    if (options?.loadSync) audioWarning("synchronous sound loading");
    void Promise.resolve().then(() => {
      if (this.released) return;
      try {
        const host = nativeAudioResources();
        const source = audioSource(this.filename);
        if (!host || !source) throw new Error("No Roku audio decoder can open this sound");
        const decoder = host.create(
          (event) => this.observe(event),
          () => {
            if (this.decoder === decoder) {
              this.decoder = undefined;
              this.failed(new Error("The Roku audio host retired"));
            }
          },
        );
        this.decoder = decoder;
        this.timeout = setTimeout(
          () => this.failed(new Error("Sound did not become ready")),
          30_000,
        );
        this.decoder.replace(source);
        this.decoder.configure({ muted: this.volume === 0, loop: this.loops === -1 });
      } catch (error) {
        this.failed(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private finishLoading(error: Error | null): void {
    clearTimeout(this.timeout);
    this.timeout = undefined;
    const callback = this.onLoad;
    this.onLoad = undefined;
    callback?.(error, error ? undefined : { duration: this.duration, numberOfChannels: -1 });
  }

  private failed(error: Error): void {
    const decoder = this.decoder;
    this.decoder = undefined;
    this.loaded = false;
    if (decoder) decoder.release();
    this.finishLoading(error);
    this.finishPlayback(false);
  }

  private finishPlayback(ok: boolean): void {
    const callback = this.onEnd;
    this.onEnd = undefined;
    callback?.(ok);
  }

  private observe(event: AudioObservation): void {
    if (this.released || !this.decoder) return;
    const observation = event.snapshot;
    if (event.kind === "error") {
      this.failed(new Error(observation.errorMessage ?? "Roku audio decoding failed"));
      return;
    }
    if (observation.duration !== undefined) this.duration = observation.duration;
    if (!this.loaded && decoderLoaded(observation)) {
      this.loaded = true;
      this.finishLoading(null);
      if (!this.decoder) return;
    }
    if (event.kind !== "state" || observation.state !== "finished" || this.decoder.paused) return;
    if (this.loops === -1) return;
    if (this.remainingLoops > 0) {
      this.remainingLoops--;
      this.decoder.setPaused(false);
      return;
    }
    this.finishPlayback(true);
  }

  getFilename(): string {
    return this.filename;
  }
  getDuration(): number {
    return this.duration;
  }
  getNumberOfChannels(): number {
    return -1;
  }
  isLoaded(): boolean {
    return this.loaded;
  }
  isPlaying(): boolean {
    return this.decoder?.snapshot.state === "playing";
  }

  play(onEnd?: (success: boolean) => void): this {
    if (!this.loaded || !this.decoder) onEnd?.(false);
    else {
      this.onEnd = onEnd;
      this.remainingLoops = Math.max(0, this.loops);
      this.decoder.setPaused(false);
    }
    return this;
  }

  pause(callback?: () => void): this {
    if (this.loaded) {
      this.decoder?.setPaused(true);
      callback?.();
    }
    return this;
  }

  stop(callback?: () => void): this {
    if (this.loaded) {
      this.onEnd = undefined;
      this.decoder?.stop();
      callback?.();
    }
    return this;
  }

  reset(): this {
    return this.stop();
  }

  release(): this {
    this.released = true;
    this.loaded = false;
    clearTimeout(this.timeout);
    this.onLoad = undefined;
    this.onEnd = undefined;
    this.decoder?.release();
    this.decoder = undefined;
    return this;
  }

  getCurrentTime(callback: (position: number) => void): void {
    const observed = this.decoder?.snapshot.position;
    if (observed !== undefined) callback(observed);
    else audioWarning("a playback clock before the decoder reports one");
  }

  setCurrentTime(value: number): this {
    if (!this.decoder || !Number.isFinite(value)) return this;
    if (this.decoder.source?.format === "wav" && value !== 0)
      audioWarning("seeking within a WAV effect");
    else this.decoder.seek(Math.max(0, value));
    return this;
  }

  getVolume(): number {
    return this.volume;
  }
  setVolume(value: number): this {
    this.volume = value;
    if (value === 0 || value === 1) this.decoder?.configure({ muted: value === 0 });
    else audioWarning("per-player volume between mute and full volume");
    return this;
  }
  getPan(): number {
    return this.pan;
  }
  setPan(value: number): this {
    this.pan = value;
    if (value) audioWarning("per-player stereo panning");
    return this;
  }
  getSpeed(): number {
    return this.speed;
  }
  setSpeed(value: number): this {
    this.speed = value;
    if (value !== 1) audioWarning("variable playback speed");
    return this;
  }
  getPitch(): number {
    return this.pitch;
  }
  setPitch(value: number): this {
    this.pitch = value;
    if (value !== 1) audioWarning("per-player pitch adjustment");
    return this;
  }
  getNumberOfLoops(): number {
    return this.loops;
  }
  setNumberOfLoops(value: number): this {
    this.loops = Number.isFinite(value) ? Math.max(-1, Math.trunc(value)) : 0;
    this.remainingLoops = Math.max(0, this.loops);
    this.decoder?.configure({ loop: this.loops === -1 });
    return this;
  }

  getSystemVolume(_callback: (volume: number) => void): this {
    audioWarning("reading system volume");
    return this;
  }
  setSystemVolume(_value: number): this {
    audioWarning("changing system volume");
    return this;
  }
  setSpeakerphoneOn(_value: boolean): void {
    audioWarning("speakerphone routing");
  }
  static setCategory(_value: string, _mixWithOthers = false): void {
    audioWarning("mobile audio session categories");
  }
  static enableInSilenceMode(_enabled: boolean): void {
    audioWarning("a phone silent switch");
  }
  static setMode(_value: string): void {
    audioWarning("mobile audio session modes");
  }
  static setSpeakerPhone(_value: boolean): void {
    audioWarning("speakerphone routing");
  }
  static setActive(enabled: boolean): void {
    nativeAudioResources()?.setEnabled(enabled);
  }
  static enable(enabled: boolean): void {
    Sound.setActive(enabled);
  }
}
