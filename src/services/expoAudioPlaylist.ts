import { audioSource } from "../media/imperativeAudio";
import { ExpoAudioPlayer } from "./expoAudioPlayer";
import { SharedObject } from "./expoModuleClasses";
type Loop = "none" | "all" | "single";

/** An Expo playlist owns one decoder and advances only after that decoder reports finished. */
export class ExpoAudioPlaylist extends SharedObject<Record<string, (...args: any[]) => void>> {
  private readonly player: ExpoAudioPlayer;
  private readonly entries: unknown[];
  private index: number;
  private mode: Loop;
  private requestedPlay = false;
  private readonly subscription: { remove(): void };
  constructor(sources: unknown[] = [], interval = 500, loop: Loop = "none") {
    super();
    this.entries = sources.slice();
    this.index = sources.length ? 0 : -1;
    this.mode = loop;
    this.player = new ExpoAudioPlayer(sources[0], interval);
    this.player.loop = loop === "single";
    this.subscription = this.player.addListener("playbackStatusUpdate", (status) => {
      this.notify();
      if (status.didJustFinish && this.mode !== "single" && this.requestedPlay) this.next();
    });
  }
  get id() {
    return this.player.id;
  }
  get trackCount() {
    return this.entries.length;
  }
  get sources() {
    return this.entries.map((source) => ({
      uri: audioSource(source)?.uri,
      ...(typeof source === "object" && source !== null && "name" in source
        ? { name: source.name }
        : {}),
    }));
  }
  get currentIndex() {
    return this.index;
  }
  get isLoaded() {
    return this.player.isLoaded;
  }
  get isBuffering() {
    return this.player.isBuffering;
  }
  get playing() {
    return this.player.playing;
  }
  get muted() {
    return this.player.muted;
  }
  set muted(v: boolean) {
    this.player.muted = v;
  }
  get volume() {
    return this.player.volume;
  }
  set volume(v: number) {
    this.player.volume = v;
  }
  get playbackRate() {
    return this.player.playbackRate;
  }
  set playbackRate(v: number) {
    this.player.playbackRate = v;
  }
  get currentTime() {
    return this.player.currentTime;
  }
  set currentTime(v: number) {
    this.player.currentTime = v;
  }
  get duration() {
    return this.player.duration;
  }
  get loop() {
    return this.mode;
  }
  set loop(v: Loop) {
    this.mode = v;
    this.player.loop = v === "single";
    this.notify();
  }
  get currentStatus() {
    return {
      id: this.id,
      currentIndex: this.index,
      trackCount: this.trackCount,
      playing: this.playing,
      muted: this.muted,
      volume: this.volume,
      isLoaded: this.isLoaded,
      isBuffering: this.isBuffering,
      currentTime: this.currentTime,
      duration: this.duration,
      playbackRate: this.playbackRate,
      loop: this.loop,
      didJustFinish: this.player.currentStatus.didJustFinish,
    };
  }
  private notify() {
    this.emit("playlistStatusUpdate", this.currentStatus);
  }
  private select(next: number, replace = true) {
    const previousIndex = this.index;
    this.index = next;
    if (replace) {
      this.player.replace(this.entries[next]);
      if (this.requestedPlay && next >= 0) this.player.play();
    }
    if (previousIndex !== next) this.emit("trackChanged", { previousIndex, currentIndex: next });
    this.notify();
  }
  play() {
    if (this.index >= 0) {
      this.requestedPlay = true;
      this.player.play();
    }
  }
  pause() {
    this.requestedPlay = false;
    this.player.pause();
  }
  async seekTo(seconds: number) {
    await this.player.seekTo(seconds);
  }
  next() {
    if (this.index + 1 < this.trackCount) this.skipTo(this.index + 1);
    else if (this.mode === "all" && this.trackCount) this.select(0);
  }
  previous() {
    if (this.index > 0) this.skipTo(this.index - 1);
    else if (this.mode === "all" && this.trackCount) this.select(this.trackCount - 1);
  }
  skipTo(index: number) {
    if (Number.isInteger(index) && index >= 0 && index < this.trackCount) this.select(index);
  }
  add(source: unknown) {
    this.insert(source, this.trackCount);
  }
  insert(source: unknown, index: number) {
    if (!Number.isInteger(index) || index < 0 || index > this.trackCount)
      throw new RangeError("Invalid playlist index");
    audioSource(source);
    this.entries.splice(index, 0, source);
    if (this.index === -1) this.select(0);
    else if (index <= this.index) this.select(this.index + 1, false);
    else this.notify();
  }
  remove(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= this.trackCount) return;
    this.entries.splice(index, 1);
    if (index === this.index) this.select(Math.min(index, this.trackCount - 1));
    else if (index < this.index) this.select(this.index - 1, false);
    else this.notify();
  }
  clear() {
    this.requestedPlay = false;
    this.entries.splice(0);
    this.select(-1);
  }
  setActiveForLockScreen() {
    this.player.setActiveForLockScreen();
  }
  updateLockScreenMetadata() {
    this.player.updateLockScreenMetadata();
  }
  clearLockScreenControls() {
    this.player.clearLockScreenControls();
  }
  override release() {
    this.subscription.remove();
    this.player.release();
    this.removeAllListeners("playlistStatusUpdate");
    this.removeAllListeners("trackChanged");
  }
}
