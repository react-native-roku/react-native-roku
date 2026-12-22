import { nativeAudioResources } from "../../src/react-native/environment";
import { emitDeviceEventFromHost } from "../../src/react-native/nativeModules";
import { RokuHostError } from "../../src/scene/sceneGraph.types";
import { notifyMediaObserver } from "../../src/media/mediaObserver";
import {
  audioSource,
  audioWarning,
  type AudioResources,
  type ImperativeAudio,
} from "../../src/media/imperativeAudio";

function createTrackPlayerModule() {
  type Track = {
    url: string | { uri: string };
    headers?: Record<string, string>;
    contentType?: string;
    [key: string]: unknown;
  };
  type TrackOptions = { progressUpdateEventInterval?: number; capabilities?: unknown[] };
  let host: AudioResources | undefined;
  let decoder: ImperativeAudio | undefined;
  let tracks: Track[] = [];
  let current = -1;
  let playWhenReady = false;
  let repeatMode = 0;
  let progressInterval = 0;

  function emit(name: string, data: unknown) {
    emitDeviceEventFromHost(name, (listener) => notifyMediaObserver(listener, data));
  }
  function active() {
    if (!decoder || host !== nativeAudioResources())
      throw new RokuHostError(
        "C31_AUDIO_RETIRED",
        "TrackPlayer needs setupPlayer in a mounted root",
      );
    return decoder;
  }
  function index(value: number) {
    if (!Number.isInteger(value) || value < 0 || value >= tracks.length)
      throw new RangeError("Track index is outside the queue");
    return value;
  }
  function source(track: Track) {
    return audioSource({
      uri: typeof track.url === "string" ? track.url : track.url?.uri,
      headers: track.headers,
      contentType: track.contentType,
    });
  }
  function progress() {
    const sample = active().snapshot;
    return { duration: sample.duration ?? 0, position: sample.position ?? 0, buffered: 0 };
  }
  function state() {
    const sample = active().snapshot;
    const state =
      sample.errorMessage || sample.errorCode
        ? "error"
        : sample.state === "finished"
          ? "ended"
          : sample.state === "none" && current >= 0
            ? "loading"
            : sample.state;
    return {
      state,
      ...(state === "error"
        ? {
            error: {
              message: sample.errorMessage ?? "Audio decoder error",
              code: String(sample.errorCode ?? "roku"),
            },
          }
        : {}),
    };
  }
  function select(next: number, position = -1, previousTrack = tracks[current]) {
    const player = active();
    const nextTrack = next < 0 ? undefined : tracks[index(next)];
    const resolved = nextTrack ? source(nextTrack) : undefined;
    const lastIndex = current < 0 ? undefined : current;
    const lastPosition = player.snapshot.position ?? 0;
    current = next;
    player.replace(resolved);
    player.setPaused(!playWhenReady);
    if (position >= 0) player.seek(position);
    emit("playback-active-track-changed", {
      lastIndex,
      lastPosition,
      lastTrack: previousTrack,
      index: next < 0 ? undefined : next,
      track: nextTrack,
    });
    emit("playback-track-changed", {
      track: lastIndex ?? null,
      position: lastPosition,
      nextTrack: next < 0 ? null : next,
    });
  }
  function setIntent(value: boolean) {
    active().setPaused(!value);
    if (playWhenReady !== value) emit("playback-play-when-ready-changed", { playWhenReady: value });
    playWhenReady = value;
  }

  const capabilityNames = [
    "PLAY",
    "PLAY_FROM_ID",
    "PLAY_FROM_SEARCH",
    "PAUSE",
    "STOP",
    "SEEK_TO",
    "SKIP",
    "SKIP_TO_NEXT",
    "SKIP_TO_PREVIOUS",
    "JUMP_FORWARD",
    "JUMP_BACKWARD",
    "SET_RATING",
    "LIKE",
    "DISLIKE",
    "BOOKMARK",
  ];

  /** The installed upstream package consumes this native module and owns its hooks and public enums. */
  return {
    ...Object.fromEntries(capabilityNames.map((name, i) => ["CAPABILITY_" + name, i])),
    RATING_HEART: 1,
    RATING_THUMBS_UP_DOWN: 2,
    RATING_3_STARS: 3,
    RATING_4_STARS: 4,
    RATING_5_STARS: 5,
    RATING_PERCENTAGE: 6,
    PITCH_ALGORITHM_LINEAR: "linear",
    PITCH_ALGORITHM_MUSIC: "music",
    PITCH_ALGORITHM_VOICE: "voice",
    REPEAT_OFF: 0,
    REPEAT_TRACK: 1,
    REPEAT_QUEUE: 2,
    addListener() {},
    removeListeners() {},
    async setupPlayer() {
      const owner = nativeAudioResources();
      if (!owner) throw new RokuHostError("C31_AUDIO_RETIRED", "TrackPlayer needs a mounted root");
      if (decoder && host === owner) return;
      decoder?.release();
      host = owner;
      tracks = [];
      current = -1;
      repeatMode = 0;
      progressInterval = 0;
      playWhenReady = false;
      decoder = owner.create((event) => {
        if (event.kind === "state" || event.kind === "error") emit("playback-state", state());
        if (event.kind === "error") emit("playback-error", state().error);
        if (event.kind === "progress" && progressInterval > 0)
          emit("playback-progress-updated", { ...progress(), track: current });
        if (event.kind === "state" && event.snapshot.state === "finished" && current >= 0) {
          if (repeatMode === 1) select(current);
          else if (current + 1 < tracks.length) select(current + 1);
          else if (repeatMode === 2) select(0);
          else
            emit("playback-queue-ended", {
              track: current,
              position: event.snapshot.position ?? 0,
            });
        }
      });
      decoder.configure({ interval: 500 });
    },
    async isServiceRunning() {
      return Boolean(decoder && host === nativeAudioResources());
    },
    async updateOptions(options: TrackOptions) {
      if (options.progressUpdateEventInterval !== undefined) {
        const seconds = options.progressUpdateEventInterval;
        if (!Number.isFinite(seconds) || seconds < 0)
          throw new RangeError("Expected a nonnegative progress interval");
        progressInterval = seconds;
        active().configure({ interval: seconds > 0 ? seconds * 1000 : 500 });
      }
      if (options.capabilities?.length)
        audioWarning("operating-system media notification controls");
    },
    async setQueue(queue: Track[]) {
      active();
      queue.forEach(source);
      const previous = tracks[current];
      tracks = [...queue];
      select(tracks.length ? 0 : -1, -1, previous);
    },
    async add(queue: Track[], before = -1) {
      active();
      queue.forEach(source);
      const at = before === -1 || before === tracks.length ? tracks.length : index(before);
      tracks.splice(at, 0, ...queue);
      if (current < 0 && tracks.length) select(0);
      else if (current >= at) current += queue.length;
      return at;
    },
    async load(track: Track) {
      active();
      source(track);
      const at = current < 0 ? 0 : current,
        previous = tracks[current];
      tracks[at] = track;
      select(at, -1, previous);
      return at;
    },
    async skip(next: number, position = -1) {
      select(index(next), position);
    },
    async skipToNext(position = -1) {
      select(index(current + 1), position);
    },
    async skipToPrevious(position = -1) {
      select(index(current - 1), position);
    },
    async move(from: number, to: number) {
      active();
      index(from);
      index(to);
      const previous = tracks[current];
      tracks.splice(to, 0, ...tracks.splice(from, 1));
      current = tracks.indexOf(previous);
    },
    async remove(indices: number[]) {
      active();
      const set = new Set(indices.map(index)),
        previous = tracks[current];
      const newIndex = current - [...set].filter((i) => i < current).length;
      tracks = tracks.filter((_, i) => !set.has(i));
      if (set.has(current))
        select(tracks.length ? Math.min(newIndex, tracks.length - 1) : -1, -1, previous);
      else current = newIndex;
    },
    async removeUpcomingTracks() {
      active();
      tracks = tracks.slice(0, current + 1);
    },
    async getTrack(i: number) {
      active();
      return tracks[i];
    },
    async getQueue() {
      active();
      return tracks.slice();
    },
    async getActiveTrackIndex() {
      active();
      return current < 0 ? undefined : current;
    },
    async getActiveTrack() {
      active();
      return tracks[current];
    },
    async reset() {
      const previous = tracks[current];
      setIntent(false);
      tracks = [];
      select(-1, -1, previous);
    },
    async play() {
      setIntent(true);
    },
    async pause() {
      setIntent(false);
    },
    async stop() {
      const d = active();
      d.stop();
      playWhenReady = false;
    },
    async retry() {
      if (current >= 0) select(current);
    },
    async setPlayWhenReady(value: boolean) {
      setIntent(value);
    },
    async getPlayWhenReady() {
      active();
      return playWhenReady;
    },
    async seekTo(seconds: number) {
      active().seek(seconds);
    },
    async seekBy(seconds: number) {
      active().seek(Math.max(0, progress().position + seconds));
    },
    async getPlaybackState() {
      return state();
    },
    async getProgress() {
      return progress();
    },
    async getPosition() {
      return progress().position;
    },
    async getDuration() {
      return progress().duration;
    },
    async getBufferedPosition() {
      return progress().buffered;
    },
    async setRepeatMode(mode: number) {
      active();
      if (![0, 1, 2].includes(mode)) throw new RangeError("Invalid repeat mode");
      repeatMode = mode;
    },
    async getRepeatMode() {
      active();
      return repeatMode;
    },
    async setVolume(value: number) {
      if (value === 0 || value === 1) active().configure({ muted: value === 0 });
      else audioWarning("per-player volume between mute and full volume");
    },
    async getVolume() {
      return active().muted ? 0 : 1;
    },
    async setRate(rate: number) {
      if (rate !== 1) audioWarning("variable playback speed");
    },
    async getRate() {
      return 1;
    },
    async updateMetadataForTrack(i: number, metadata: Record<string, unknown>) {
      const place = index(i);
      tracks[place] = { ...tracks[place], ...metadata, url: tracks[place].url };
    },
    async updateNowPlayingMetadata() {
      audioWarning("system now-playing metadata");
    },
    async clearNowPlayingMetadata() {},
  };
}

let trackPlayerModule: ReturnType<typeof createTrackPlayerModule> | undefined;
export function getTrackPlayerModule() {
  return (trackPlayerModule ??= createTrackPlayerModule());
}
