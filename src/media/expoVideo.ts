import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useReducer,
  useRef,
} from "react";
import { View } from "../react-native/primitives";
import type { NativeStyle } from "../react-native/styleSheet";
import { RokuHostError } from "../scene/sceneGraph.types";
import { EventEmitter, notifyExpoHostEvent } from "../services/expoModuleClasses";
import {
  SceneGraphVideo,
  videoHeaderError,
  type SceneGraphVideoRef,
  type SceneVideoSource,
} from "./SceneGraphVideo";
import { degraded } from "../host/degrade";
import { resolveRokuVideoFormat, warnOnce } from "./reactNativeVideoSupport";
import { notifyMediaObserver } from "./mediaObserver";
import type { VideoObservation } from "./videoSession";

/**
 * `expo-video` on Roku. A `VideoPlayer` holds the source and the playback
 * intent; a `VideoView` shows it through Roku's Video node and feeds the
 * device's observations back to the player, which reports them as expo-video
 * events. Roku letterboxes (`contentFit` contain) and this adapter draws no
 * native controls.
 */

export type VideoContentType = "auto" | "progressive" | "hls" | "dash" | "smoothStreaming";
export type VideoSource =
  | string
  | number
  | null
  | {
      readonly uri?: string;
      readonly headers?: Readonly<Record<string, string>>;
      readonly contentType?: VideoContentType;
      readonly metadata?: object;
      readonly drm?: object;
      readonly useCaching?: boolean;
    };
export type VideoPlayerStatus = "idle" | "loading" | "readyToPlay" | "error";
export interface PlayerError {
  readonly message: string;
}
export type VideoPlayerEvents = {
  statusChange(payload: { status: VideoPlayerStatus; error?: PlayerError }): void;
  playingChange(payload: { isPlaying: boolean; oldIsPlaying?: boolean }): void;
  timeUpdate(payload: {
    currentTime: number;
    currentLiveTimestamp: number | null;
    currentOffsetFromLive: number | null;
    bufferedPosition: number;
  }): void;
  sourceChange(payload: { source: VideoSource; oldSource?: VideoSource }): void;
  mutedChange(payload: { muted: boolean; oldMuted?: boolean }): void;
  volumeChange(payload: { volume: number; oldVolume?: number }): void;
  playToEnd(): void;
  sourceLoad(payload: { videoSource: VideoSource; duration: number }): void;
};

interface Attachment {
  update(): void;
  seek(time: number): void;
}
interface PlayerState {
  source: VideoSource;
  intent: boolean;
  playing: boolean;
  muted: boolean;
  volume: number;
  loop: boolean;
  status: VideoPlayerStatus;
  error?: PlayerError;
  time: number;
  duration: number;
  lastTimeUpdate: number;
  loaded: boolean;
  /** A seek asked for before the source was ready, applied once it is. */
  pendingSeek?: number;
  releaseTimer?: ReturnType<typeof setTimeout>;
  view?: Attachment;
}
const states = new WeakMap<VideoPlayer, PlayerState>();
const stateOf = (player: VideoPlayer) => states.get(player)!;

/** What the Video node plays for `source`, or an error to report. */
function sceneSource(
  source: VideoSource,
): { source?: SceneVideoSource; error?: RokuHostError } | undefined {
  if (source === null || source === undefined) return;
  if (typeof source === "number")
    return {
      error: new RokuHostError(
        "C30_VIDEO_URI",
        "A required video file is not packaged on Roku; use a pkg:/ or HTTP address",
      ),
    };
  const object = typeof source === "string" ? { uri: source } : source;
  if (!object.uri) return;
  if (object.drm)
    return {
      error: new RokuHostError(
        "C30_VIDEO_DRM",
        "DRM playback is not available through this adapter",
      ),
    };
  if (!/^(https?|pkg):\//.test(object.uri))
    return {
      error: new RokuHostError(
        "C30_VIDEO_URI",
        "Video requires an HTTP or packaged (pkg:/) address",
      ),
    };
  const type =
    object.contentType === "progressive"
      ? "mp4"
      : object.contentType === "smoothStreaming"
        ? "ism"
        : object.contentType === "hls" || object.contentType === "dash"
          ? object.contentType
          : undefined;
  const format = resolveRokuVideoFormat(object.uri, type);
  if (!format)
    return {
      error: new RokuHostError(
        "C30_VIDEO_FORMAT",
        "The stream format is not in the address; set contentType to hls, dash, smoothStreaming or progressive",
      ),
    };
  const headerError = videoHeaderError(object.headers);
  if (headerError) return { error: headerError };
  return {
    source: { uri: object.uri, format, ...(object.headers ? { headers: object.headers } : {}) },
  };
}

export class VideoPlayer extends EventEmitter<VideoPlayerEvents> {
  /** Seconds between `timeUpdate` events; 0 sends none, as in expo-video. */
  timeUpdateEventInterval = 0;
  /** Accepted; Roku plays at normal speed and keeps no separate audio session. */
  playbackRate = 1;
  preservesPitch = true;
  staysActiveInBackground = false;
  showNowPlayingNotification = false;
  allowsExternalPlayback = false;
  constructor(source: VideoSource) {
    super();
    states.set(this, {
      source,
      intent: false,
      playing: false,
      muted: false,
      volume: 1,
      loop: false,
      status: "idle",
      time: 0,
      duration: 0,
      lastTimeUpdate: -Infinity,
      loaded: false,
    });
  }
  get playing(): boolean {
    return stateOf(this).playing;
  }
  get status(): VideoPlayerStatus {
    return stateOf(this).status;
  }
  get duration(): number {
    return stateOf(this).duration;
  }
  get currentTime(): number {
    return stateOf(this).time;
  }
  set currentTime(time: number) {
    const state = stateOf(this);
    state.time = Math.max(0, time);
    if (state.view && state.status === "readyToPlay") state.view.seek(state.time);
    else state.pendingSeek = state.time;
  }
  get bufferedPosition(): number {
    return stateOf(this).time;
  }
  get isLive(): boolean {
    return false;
  }
  get muted(): boolean {
    return stateOf(this).muted;
  }
  set muted(muted: boolean) {
    const state = stateOf(this);
    if (state.muted === muted) return;
    const oldMuted = state.muted;
    state.muted = muted;
    state.view?.update();
    notifyExpoHostEvent(this, "mutedChange", { muted, oldMuted });
  }
  /** 0 mutes; Roku has no volume for one video, so other values play at full level. */
  get volume(): number {
    return stateOf(this).volume;
  }
  set volume(volume: number) {
    const state = stateOf(this);
    if (state.volume === volume) return;
    if (volume !== 0 && volume !== 1)
      warnOnce(
        "expo-volume",
        "Roku has no volume for one video; volume plays at full level unless it is 0",
      );
    const oldVolume = state.volume;
    state.volume = volume;
    state.view?.update();
    notifyExpoHostEvent(this, "volumeChange", { volume, oldVolume });
  }
  get loop(): boolean {
    return stateOf(this).loop;
  }
  set loop(loop: boolean) {
    stateOf(this).loop = loop;
    stateOf(this).view?.update();
  }
  play(): void {
    stateOf(this).intent = true;
    stateOf(this).view?.update();
  }
  pause(): void {
    stateOf(this).intent = false;
    stateOf(this).view?.update();
  }
  replay(): void {
    this.currentTime = 0;
    this.play();
  }
  seekBy(seconds: number): void {
    this.currentTime = stateOf(this).time + seconds;
  }
  replace(source: VideoSource): void {
    const state = stateOf(this);
    const oldSource = state.source;
    Object.assign(state, {
      source,
      time: 0,
      duration: 0,
      lastTimeUpdate: -Infinity,
      loaded: false,
      pendingSeek: undefined,
    });
    setPlaying(this, false);
    setStatus(this, "idle");
    state.view?.update();
    notifyExpoHostEvent(this, "sourceChange", { source, oldSource });
  }
  replaceAsync(source: VideoSource): Promise<void> {
    this.replace(source);
    return Promise.resolve();
  }
  /** Detaches the view and every listener; the player cannot play again. */
  release(): void {
    const state = stateOf(this);
    state.intent = false;
    state.view = undefined;
    for (const name of [
      "statusChange",
      "playingChange",
      "timeUpdate",
      "sourceChange",
      "mutedChange",
      "volumeChange",
      "playToEnd",
      "sourceLoad",
    ] as const)
      this.removeAllListeners(name);
  }
}

function setStatus(player: VideoPlayer, status: VideoPlayerStatus, error?: PlayerError) {
  const state = stateOf(player);
  if (state.status === status && !error) return;
  state.status = status;
  state.error = error;
  notifyExpoHostEvent(player, "statusChange", error ? { status, error } : { status });
}
function setPlaying(player: VideoPlayer, playing: boolean) {
  const state = stateOf(player);
  if (state.playing === playing) return;
  state.playing = playing;
  notifyExpoHostEvent(player, "playingChange", { isPlaying: playing, oldIsPlaying: !playing });
}
function observe(player: VideoPlayer, event: VideoObservation) {
  const state = stateOf(player),
    snapshot = event.snapshot;
  switch (event.kind) {
    case "state":
      if (snapshot.state === "buffering") setStatus(player, "loading");
      else if (snapshot.state === "playing" || snapshot.state === "paused") {
        setStatus(player, "readyToPlay");
        if (state.pendingSeek !== undefined) {
          const time = state.pendingSeek;
          state.pendingSeek = undefined;
          if (time > 0) state.view?.seek(time);
        }
      }
      setPlaying(player, snapshot.state === "playing");
      if (snapshot.state === "finished") notifyExpoHostEvent(player, "playToEnd");
      break;
    case "duration":
      state.duration = snapshot.duration ?? 0;
      if (!state.loaded && state.duration > 0) {
        state.loaded = true;
        notifyExpoHostEvent(player, "sourceLoad", {
          videoSource: state.source,
          duration: state.duration,
        });
      }
      break;
    case "progress":
    case "seek":
      state.time = snapshot.position ?? state.time;
      if (
        player.timeUpdateEventInterval > 0 &&
        (event.kind === "seek" ||
          Math.abs(state.time - state.lastTimeUpdate) >= player.timeUpdateEventInterval)
      ) {
        state.lastTimeUpdate = state.time;
        notifyExpoHostEvent(player, "timeUpdate", {
          currentTime: state.time,
          currentLiveTimestamp: null,
          currentOffsetFromLive: null,
          bufferedPosition: state.time,
        });
      }
      break;
    case "error":
    case "error-details": {
      const code = snapshot.error?.nativeCode;
      setStatus(player, "error", {
        message: `Roku video playback failed${code === undefined ? "" : ` (code ${code})`}`,
      });
      setPlaying(player, false);
      break;
    }
    case "frame":
      break;
  }
}

/** A player for `source`, released when it changes or the component unmounts. */
export function useVideoPlayer(
  source: VideoSource,
  setup?: (player: VideoPlayer) => void,
): VideoPlayer {
  const key = JSON.stringify(source ?? null);
  const latestSetup = useRef(setup);
  latestSetup.current = setup;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const player = useMemo(() => {
    const created = new VideoPlayer(source);
    notifyMediaObserver(latestSetup.current, created);
    return created;
  }, [key]);
  // StrictMode runs the effect twice: release only if it does not come back.
  useEffect(() => {
    const state = stateOf(player);
    clearTimeout(state.releaseTimer);
    state.releaseTimer = undefined;
    return () => {
      state.releaseTimer = setTimeout(() => player.release(), 0);
    };
  }, [player]);
  return player;
}
export function createVideoPlayer(source: VideoSource): VideoPlayer {
  return new VideoPlayer(source);
}
export const isPictureInPictureSupported = (): boolean => false;
export const clearVideoCacheAsync = (): Promise<void> => Promise.resolve();
export const setVideoCacheSizeAsync = (_size: number): Promise<void> => Promise.resolve();
export const getCurrentVideoCacheSize = (): number => 0;

export interface VideoViewProps {
  readonly player: VideoPlayer;
  readonly style?: NativeStyle;
  /** Roku letterboxes video inside the view, which is `contain`. */
  readonly contentFit?: "contain" | "cover" | "fill";
  /** Not drawn on Roku; build controls with Pressable and the player. */
  readonly nativeControls?: boolean;
  readonly allowsFullscreen?: boolean;
  readonly allowsPictureInPicture?: boolean;
  readonly startsPictureInPictureAutomatically?: boolean;
  readonly requiresLinearPlayback?: boolean;
  readonly onFirstFrameRender?: () => void;
  readonly testID?: string;
  readonly nativeID?: string;
}
export interface VideoViewRef {
  enterFullscreen(): Promise<void>;
  exitFullscreen(): Promise<void>;
  startPictureInPicture(): Promise<void>;
  stopPictureInPicture(): Promise<void>;
}
const fill = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 } as const;

export const VideoView = forwardRef<VideoViewRef, VideoViewProps>((props, ref) => {
  const { player } = props;
  const [, update] = useReducer((count: number) => count + 1, 0);
  const video = useRef<SceneGraphVideoRef>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const state = stateOf(player);
    state.view = { update, seek: (time) => video.current?.seek(time) };
    return () => {
      if (stateOf(player).view?.update === update) stateOf(player).view = undefined;
    };
  }, [player]);
  useImperativeHandle(ref, () => ({
    enterFullscreen: () =>
      Promise.resolve(
        warnOnce("expo-fullscreen", "fullscreen is not available; size the VideoView with style"),
      ),
    exitFullscreen: () => Promise.resolve(),
    // expo-video resolves when the platform has no picture in picture; nothing happens.
    startPictureInPicture: () =>
      Promise.resolve(
        degraded(
          "C30_VIDEO_UNSUPPORTED",
          "Picture in picture is not available on Roku; startPictureInPicture does nothing.",
        ),
      ),
    stopPictureInPicture: () => Promise.resolve(),
  }));
  if (props.nativeControls !== false)
    warnOnce(
      "expo-controls",
      "native controls are not drawn on Roku; pass nativeControls={false} and build them with Pressable",
    );
  if (props.contentFit === "cover" || props.contentFit === "fill")
    warnOnce(
      "expo-fit",
      `contentFit '${props.contentFit}' is shown as 'contain'; Roku letterboxes video inside the view`,
    );
  const state = stateOf(player);
  const resolved = sceneSource(state.source);
  const failure = resolved?.error;
  // replace() resets the status, so every replaced source that fails reports
  // again, even with the same message.
  useEffect(() => {
    if (failure) setStatus(player, "error", { message: failure.message });
  }, [player, state.source, failure?.message]);
  return createElement(
    View,
    {
      style: props.style,
      ...(props.testID ? { testID: props.testID } : {}),
      ...(props.nativeID ? { nativeID: props.nativeID } : {}),
    },
    resolved?.source
      ? createElement(SceneGraphVideo, {
          ref: video,
          source: resolved.source,
          style: fill,
          paused: !state.intent,
          muted: state.muted || state.volume === 0,
          repeat: state.loop,
          onObservation: (event: VideoObservation) => {
            observe(player, event);
            if (event.kind === "frame") notifyMediaObserver(latest.current.onFirstFrameRender);
          },
          onError: (error: Error) => setStatus(player, "error", { message: error.message }),
        })
      : null,
  );
});
VideoView.displayName = "VideoView";

export * from "../compatibility/expoVideo";
