import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Image } from "../react-native/image";
import { View, type NativeElementProps } from "../react-native/primitives";
import type { NativeStyle } from "../react-native/styleSheet";
import { RokuHostError } from "../scene/sceneGraph.types";
import {
  SceneGraphVideo,
  videoHeaderError,
  type SceneGraphVideoRef,
  type SceneVideoSource,
} from "./SceneGraphVideo";
import { notifyMediaObserver } from "./mediaObserver";
import type { DownloadedVideoRanges } from "./downloadedVideoRanges";
import type { NativeVideoErrorDetails } from "./videoErrorDetails";
import type { VideoObservation } from "./videoSession";
import { audioLanguageMatches, resolveRokuVideoFormat, warnOnce } from "./reactNativeVideoSupport";
import {
  chooseTextTrack,
  describeTextTracks,
  rokuTextTracks,
  type TextTrack,
} from "./reactNativeVideoTextTracks";

export { resolveRokuVideoFormat } from "./reactNativeVideoSupport";
export type { TextTrack } from "./reactNativeVideoTextTracks";

declare const __DEV__: boolean;

/**
 * `react-native-video` (v6) on Roku. The component plays through the same
 * SceneGraph Video node as `SceneGraphVideo` and reports events in
 * react-native-video's shapes. Roku letterboxes video inside the view, has no
 * playback rate or volume control. Full-screen playback can opt into Roku
 * controls. Side-loaded subtitles and DRM remain unavailable.
 */

export const ResizeMode = Object.freeze({
  NONE: "none",
  CONTAIN: "contain",
  STRETCH: "stretch",
  COVER: "cover",
} as const);
export const SelectedTrackType = Object.freeze({
  SYSTEM: "system",
  DISABLED: "disabled",
  TITLE: "title",
  LANGUAGE: "language",
  INDEX: "index",
} as const);
export const SelectedVideoTrackType = Object.freeze({
  AUTO: "auto",
  DISABLED: "disabled",
  RESOLUTION: "resolution",
  INDEX: "index",
} as const);
export const TextTrackType = Object.freeze({
  SUBRIP: "application/x-subrip",
  TTML: "application/ttml+xml",
  VTT: "text/vtt",
} as const);
export const DRMType = Object.freeze({
  WIDEVINE: "widevine",
  PLAYREADY: "playready",
  CLEARKEY: "clearkey",
  FAIRPLAY: "fairplay",
} as const);
export const ViewType = Object.freeze({ TEXTURE: 0, SURFACE: 1, SURFACE_SECURE: 2 } as const);

export interface ReactVideoSource {
  readonly uri?: string;
  /** The stream format when the address does not end in one: `m3u8`, `mpd`, `mp4`, `mkv`, `ism`, or a MIME type. */
  readonly type?: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** Where playback starts, in milliseconds. */
  readonly startPosition?: number;
  /** Roku trick-play thumbnail indexes for native playback controls. */
  readonly rokuBif?: SceneVideoSource["bif"];
  /** Not available on Roku through this adapter; the video reports `onError`. */
  readonly drm?: object;
  /** Accepted and ignored. */
  readonly isNetwork?: boolean;
  readonly isAsset?: boolean;
  readonly shouldCache?: boolean;
  readonly metadata?: object;
  readonly cropStart?: number;
  readonly cropEnd?: number;
  readonly textTracks?: readonly object[];
}
export interface SelectedTrack {
  readonly type: "system" | "disabled" | "title" | "language" | "index";
  readonly value?: string | number;
}
export interface AudioTrack {
  readonly index: number;
  readonly title?: string;
  readonly language?: string;
  readonly type?: string;
  readonly selected?: boolean;
}
export interface OnLoadStartData {
  readonly isNetwork: boolean;
  readonly type: string;
  readonly uri: string;
}
export interface OnLoadData {
  readonly startPositionSeconds?: number;
  readonly currentTime: number;
  readonly duration: number;
  /** Roku does not report the decoded size; both are 0. */
  readonly naturalSize: {
    readonly width: number;
    readonly height: number;
    readonly orientation: "landscape" | "portrait";
  };
  readonly audioTracks: readonly AudioTrack[];
  readonly textTracks: readonly TextTrack[];
  readonly videoTracks: readonly never[];
}
export interface OnProgressData {
  readonly loadedTimeRanges?: DownloadedVideoRanges;
  readonly currentTime: number;
  readonly playableDuration: number;
  readonly seekableDuration: number;
}
export interface OnSeekData {
  readonly currentTime: number;
  readonly seekTime: number;
}
export interface OnBufferData {
  readonly isBuffering: boolean;
}
export interface OnPlaybackStateChangedData {
  readonly isPlaying: boolean;
  readonly isSeeking: boolean;
}
export interface OnVideoErrorData {
  readonly error: {
    readonly errorString: string;
    readonly errorCode?: string;
    readonly code?: number;
    readonly domain?: string;
    /** The bounded native fields Roku reported. */
    readonly roku?: NativeVideoErrorDetails;
  };
}
export type PosterProp =
  | string
  | {
      readonly source?: { readonly uri?: string } | string;
      readonly resizeMode?: "cover" | "contain" | "stretch" | "center" | "repeat" | "none";
      readonly style?: NativeStyle;
    };

export interface ReactVideoProps extends Pick<
  NativeElementProps,
  | "accessible"
  | "accessibilityLabel"
  | "accessibilityRole"
  | "focusable"
  | "onLayout"
  | "pointerEvents"
> {
  readonly source?: ReactVideoSource | null;
  readonly style?: NativeStyle;
  readonly paused?: boolean;
  readonly muted?: boolean;
  readonly repeat?: boolean;
  /** 0 mutes; Roku has no volume control for one video, so other values play at full volume. */
  readonly volume?: number;
  /** 0 pauses; Roku plays at normal speed only, so other values play at 1. */
  readonly rate?: number;
  /** Milliseconds between `onProgress` reports; 250 by default. */
  readonly progressUpdateInterval?: number;
  /** Roku letterboxes video inside the view, which is `contain`. */
  readonly resizeMode?: "none" | "contain" | "stretch" | "cover";
  readonly selectedAudioTrack?: SelectedTrack;
  /** Shown over the video until its first frame. */
  readonly poster?: PosterProp;
  readonly posterResizeMode?: "cover" | "contain" | "stretch" | "center" | "repeat" | "none";
  /** Rendered over the video until its first frame. */
  readonly renderLoader?: ReactNode | ((props: { source?: ReactVideoSource }) => ReactNode);
  /** Not available through this adapter; build controls with Pressables. */
  readonly controls?: boolean;
  /** Use Roku's native playback controls. Enable only when video fills the screen. */
  readonly rokuNativeControls?: boolean;
  readonly fullscreen?: boolean;
  readonly drm?: object;
  readonly textTracks?: readonly object[];
  readonly selectedTextTrack?: SelectedTrack;
  readonly testID?: string;
  readonly nativeID?: string;
  /** Accepted and ignored. */
  readonly selectedVideoTrack?: object;
  readonly bufferConfig?: object;
  readonly minLoadRetryCount?: number;
  readonly maxBitRate?: number;
  readonly playInBackground?: boolean;
  readonly playWhenInactive?: boolean;
  readonly ignoreSilentSwitch?: string;
  readonly mixWithOthers?: string;
  readonly disableFocus?: boolean;
  readonly hideShutterView?: boolean;
  readonly shutterColor?: string;
  readonly preventsDisplaySleepDuringVideoPlayback?: boolean;
  readonly reportBandwidth?: boolean;
  readonly useTextureView?: boolean;
  readonly viewType?: number;
  readonly automaticallyWaitsToMinimizeStalling?: boolean;
  readonly allowsExternalPlayback?: boolean;
  readonly pictureInPicture?: boolean;
  readonly enterPictureInPictureOnLeave?: boolean;
  readonly showNotificationControls?: boolean;
  readonly disableDisconnectError?: boolean;
  readonly debug?: object;
  readonly subtitleStyle?: object;
  readonly onLoadStart?: (event: OnLoadStartData) => void;
  readonly onLoad?: (event: OnLoadData) => void;
  readonly onProgress?: (event: OnProgressData) => void;
  readonly onEnd?: () => void;
  readonly onError?: (event: OnVideoErrorData) => void;
  readonly onBuffer?: (event: OnBufferData) => void;
  readonly onSeek?: (event: OnSeekData) => void;
  readonly onReadyForDisplay?: () => void;
  readonly onPlaybackStateChanged?: (event: OnPlaybackStateChangedData) => void;
  readonly onPlaybackRateChange?: (event: { readonly playbackRate: number }) => void;
  readonly onAudioTracks?: (event: { readonly audioTracks: readonly AudioTrack[] }) => void;
  /** Accepted; Roku never reports them. */
  readonly onTextTracks?: (event: { readonly textTracks: readonly TextTrack[] }) => void;
  readonly onVideoTracks?: (event: unknown) => void;
  readonly onBandwidthUpdate?: (event: unknown) => void;
  readonly onTimedMetadata?: (event: unknown) => void;
  readonly onAspectRatio?: (event: unknown) => void;
  readonly onVolumeChange?: (event: unknown) => void;
  readonly onIdle?: () => void;
  readonly onFullscreenPlayerWillPresent?: () => void;
  readonly onFullscreenPlayerDidPresent?: () => void;
  readonly onFullscreenPlayerWillDismiss?: () => void;
  readonly onFullscreenPlayerDidDismiss?: () => void;
  readonly onPictureInPictureStatusChanged?: (event: unknown) => void;
  readonly onControlsVisibilityChange?: (event: unknown) => void;
  readonly onExternalPlaybackChange?: (event: unknown) => void;
  readonly onAudioBecomingNoisy?: () => void;
  /** Decoder readiness even when a growing source has no duration yet. */
  readonly onRokuLoad?: (event: OnLoadData) => void;
  /** Native buffering percentage when SceneGraph reports one. */
  readonly onRokuBufferingProgress?: (percentage: number) => void;
  /** Unfiltered native playhead updates, including updates during a paused seek. */
  readonly onRokuProgress?: (event: OnProgressData) => void;
  /** Native frame and seek acknowledgments tied to the mounted source. */
  readonly onRokuVideoObservation?: (event: VideoObservation) => void;
}

export interface VideoRef {
  seek(time: number, tolerance?: number): void;
  pause(): void;
  resume(): void;
  /** Resolves 0 before the first position of an active source. */
  getCurrentPosition(): Promise<number>;
  /** 0 mutes; any other value unmutes. */
  setVolume(volume: number): void;
  setSource(source?: ReactVideoSource | null): void;
  hasActiveSource(): boolean;
  getDownloadedTimeRanges(): DownloadedVideoRanges | undefined;
  /** Size the video with `style` instead; these only warn in development. */
  presentFullscreenPlayer(): void;
  dismissFullscreenPlayer(): void;
  setFullScreen(fullScreen: boolean): void;
  enterPictureInPicture(): void;
  exitPictureInPicture(): void;
  restoreUserInterfaceForPictureInPictureStopCompleted(restored: boolean): void;
  /** Rejects: Roku cannot save a stream. */
  save(options?: object): Promise<never>;
}

type Resolved =
  | { readonly kind: "empty" }
  | { readonly kind: "error"; readonly error: RokuHostError }
  | {
      readonly kind: "ready";
      readonly source: SceneVideoSource;
      readonly uri: string;
      readonly type: string;
    };
function resolveSource(
  source: ReactVideoSource | null | undefined,
  drm: object | undefined,
): Resolved {
  if (typeof source === "number")
    return {
      kind: "error",
      error: new RokuHostError(
        "C30_VIDEO_URI",
        "A required video file is not packaged on Roku; use { uri: 'pkg:/...' } or an HTTP address",
      ),
    };
  if (source == null) return { kind: "empty" };
  const uri = source.uri;
  if (uri == null || uri === "") return { kind: "empty" };
  if (drm || source.drm)
    return {
      kind: "error",
      error: new RokuHostError(
        "C30_VIDEO_DRM",
        "DRM playback is not available through this adapter",
      ),
    };
  if (typeof uri !== "string" || !/^(https?|pkg):\//i.test(uri))
    return {
      kind: "error",
      error: new RokuHostError(
        "C30_VIDEO_URI",
        "Video requires an HTTP or packaged (pkg:/) address",
      ),
    };
  const format = resolveRokuVideoFormat(uri, source.type);
  if (!format)
    return {
      kind: "error",
      error: new RokuHostError(
        "C30_VIDEO_FORMAT",
        source.type
          ? `Roku cannot play the stream type "${source.type}"; use m3u8, mpd, mp4, mkv or ism`
          : "The stream format is not in the address; set source.type to m3u8, mpd, mp4, mkv or ism",
      ),
    };
  const headerError = videoHeaderError(source.headers);
  if (headerError) return { kind: "error", error: headerError };
  const headers = Object.fromEntries(
    Object.entries(source.headers ?? {})
      .map(([name, value]) => [name.toLowerCase(), value] as const)
      .sort(([a], [b]) => (a === b ? 0 : a < b ? -1 : 1)),
  );
  const start = source.startPosition;
  const bif =
    source.rokuBif &&
    Object.fromEntries(
      (["sd", "hd", "fhd"] as const).flatMap((resolution) => {
        const uri = source.rokuBif?.[resolution];
        return typeof uri === "string" ? [[resolution, uri]] : [];
      }),
    );
  return {
    kind: "ready",
    uri,
    type: source.type ?? "",
    source: {
      uri,
      format,
      ...(Object.keys(headers).length ? { headers } : {}),
      ...(bif && Object.keys(bif).length ? { bif } : {}),
      ...(typeof start === "number" && Number.isFinite(start) && start >= 0
        ? { startPosition: start / 1000 }
        : {}),
    },
  };
}

interface RokuAudioTrack {
  readonly Track?: string;
  readonly Language?: string;
  readonly Name?: string;
  readonly Format?: string;
}
const rokuTracks = (value: unknown): readonly RokuAudioTrack[] =>
  Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : [];
const audioTracks = (tracks: readonly RokuAudioTrack[], current: unknown): AudioTrack[] =>
  tracks.map((track, index) => ({
    index,
    ...(track.Name ? { title: track.Name } : {}),
    ...(track.Language ? { language: track.Language } : {}),
    ...(track.Format ? { type: track.Format } : {}),
    selected: current !== undefined && track.Track === current,
  }));
/** Roku names languages with three letters (`eng`); a two-letter request matches their start. */
function chooseAudioTrack(tracks: readonly RokuAudioTrack[], selected: SelectedTrack | undefined) {
  if (!selected || selected.type === "system" || selected.type === "disabled") return undefined;
  const value = String(selected.value ?? "").toLowerCase();
  const track =
    selected.type === "index"
      ? tracks[Number(selected.value)]
      : selected.type === "title"
        ? tracks.find((item) => item.Name?.toLowerCase() === value)
        : tracks.find((item) => audioLanguageMatches(item.Language, value));
  return track?.Track;
}

function errorEvent(details: NativeVideoErrorDetails | undefined): OnVideoErrorData {
  const code = details?.nativeCode;
  const parts = [
    code === undefined ? undefined : `code ${code}`,
    details?.category,
    details?.internalCode === undefined ? undefined : `internal ${details.internalCode}`,
  ].filter(Boolean);
  return {
    error: {
      errorString: `Roku video playback failed${parts.length ? ` (${parts.join(", ")})` : ""}`,
      ...(code === undefined ? {} : { errorCode: String(code), code }),
      ...(details?.category ? { domain: details.category } : {}),
      ...(details ? { roku: details } : {}),
    },
  };
}
function hostErrorEvent(error: Error): OnVideoErrorData {
  const code = error instanceof RokuHostError ? error.code : undefined;
  return {
    error: {
      errorString: error.message,
      ...(code ? { errorCode: code } : {}),
      domain: "react-native-roku",
    },
  };
}

const fill = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 } as const;
function posterElement(
  poster: PosterProp | undefined,
  fallbackMode: ReactVideoProps["posterResizeMode"],
) {
  if (!poster) return null;
  const object = typeof poster === "string" ? { source: poster } : poster;
  const uri = typeof object.source === "string" ? object.source : object.source?.uri;
  if (!uri) return null;
  const mode = object.resizeMode ?? fallbackMode ?? "contain";
  return createElement(Image, {
    source: { uri },
    resizeMode: mode === "none" ? "center" : mode,
    style: object.style ? [fill, object.style] : fill,
  });
}

function warnUnsupported(props: ReactVideoProps) {
  if (props.resizeMode === "cover" || props.resizeMode === "stretch")
    warnOnce(
      "resize",
      `resizeMode '${props.resizeMode}' is shown as 'contain'; Roku letterboxes video inside the view`,
    );
  if (props.rate !== undefined && props.rate !== 0 && props.rate !== 1)
    warnOnce("rate", "Roku plays at normal speed only; rate is treated as 1");
  if (props.volume !== undefined && props.volume !== 0 && props.volume !== 1)
    warnOnce(
      "volume",
      "Roku has no volume for one video; volume plays at full level unless it is 0",
    );
  if (props.controls && !props.rokuNativeControls)
    warnOnce("controls", "built-in controls are not shown; build them with Pressable and the ref");
  if (props.fullscreen)
    warnOnce("fullscreen", "fullscreen is not available; size the Video with style");
  if (props.textTracks?.length || props.source?.textTracks?.length)
    warnOnce("text-tracks", "side-loaded text tracks are not shown");
}

interface MountedProps extends ReactVideoProps {
  readonly resolved: Resolved;
}

type MountedVideoRef = Omit<VideoRef, "setSource"> & { retire(): void };

const MountedVideo = forwardRef<MountedVideoRef, MountedProps>((props, ref) => {
  const latest = useRef(props);
  latest.current = props;
  const video = useRef<SceneGraphVideoRef>(null);
  const [tracks, setTracks] = useState<readonly RokuAudioTrack[]>([]);
  const currentTrack = useRef<unknown>(undefined);
  const reportedTracks = useRef<readonly RokuAudioTrack[]>([]);
  const [subtitles, setSubtitles] = useState<ReturnType<typeof rokuTextTracks>>();
  const observeCaptions = props.selectedTextTrack !== undefined || props.onTextTracks !== undefined;
  const [currentSubtitle, setCurrentSubtitle] = useState<string>();
  const subtitleTrack = chooseTextTrack(subtitles ?? [], props.selectedTextTrack);
  const useSystemCaptions =
    props.selectedTextTrack?.type === "system" ||
    (props.selectedTextTrack === undefined && props.rokuNativeControls === true);
  const captionsSuppressed = !useSystemCaptions && !subtitleTrack;
  const activeSubtitle = captionsSuppressed ? undefined : currentSubtitle;
  const [framed, setFramed] = useState(false);
  const [volumeMuted, setVolumeMuted] = useState(false);
  const status = useMemo(
    () => ({
      loaded: false,
      rokuLoaded: false,
      ended: false,
      failed: false,
      buffering: false,
      playing: false,
      durationSeen: false,
      seek: undefined as { time: number } | undefined,
      reportedSeeking: false,
      pendingError: undefined as { details?: NativeVideoErrorDetails } | undefined,
      retired: false,
    }),
    [],
  );
  const { resolved } = props;
  useEffect(() => {
    if (resolved.kind === "ready" && !status.retired && subtitles)
      notifyMediaObserver(latest.current.onTextTracks, {
        textTracks: describeTextTracks(subtitles, activeSubtitle),
      });
  }, [resolved, status, subtitles, activeSubtitle]);
  useLayoutEffect(() => {
    status.retired = false;
    if (resolved.kind === "ready")
      notifyMediaObserver(latest.current.onLoadStart, {
        isNetwork: /^https?:/.test(resolved.uri),
        type: resolved.type,
        uri: resolved.uri,
      });
    else if (resolved.kind === "error") {
      if (typeof __DEV__ !== "undefined" && __DEV__)
        console.error(`react-native-video on Roku: ${resolved.error.message}`);
      notifyMediaObserver(latest.current.onError, hostErrorEvent(resolved.error));
    }
    return () => {
      status.retired = true;
    };
  }, [resolved, status]);
  const publishPlayback = (playing: boolean) => {
    if (status.retired) return;
    const seeking = status.seek !== undefined;
    if (playing === status.playing && seeking === status.reportedSeeking) return;
    const rateChanged = playing !== status.playing;
    status.playing = playing;
    status.reportedSeeking = seeking;
    notifyMediaObserver(latest.current.onPlaybackStateChanged, {
      isPlaying: playing,
      isSeeking: seeking,
    });
    if (rateChanged && !status.retired)
      notifyMediaObserver(latest.current.onPlaybackRateChange, { playbackRate: playing ? 1 : 0 });
  };
  useImperativeHandle(
    ref,
    (): MountedVideoRef => ({
      retire() {
        status.retired = true;
        status.seek = undefined;
        video.current?.stop();
      },
      hasActiveSource: () => !status.retired && video.current !== null,
      seek(time) {
        if (status.retired || !video.current || !Number.isFinite(time) || time < 0) return;
        const request = { time };
        const previous = status.seek;
        status.seek = request;
        try {
          video.current.seek(time);
        } catch (error) {
          if (status.seek === request) status.seek = previous;
          throw error;
        }
        publishPlayback(status.playing);
      },
      pause: () => video.current?.pause(),
      resume: () => video.current?.resume(),
      getCurrentPosition: () =>
        video.current ? video.current.getCurrentPosition().catch(() => 0) : Promise.resolve(0),
      getDownloadedTimeRanges: () => video.current?.getDownloadedTimeRanges(),
      setVolume(volume) {
        if (volume !== 0 && volume !== 1)
          warnOnce(
            "volume",
            "Roku has no volume for one video; volume plays at full level unless it is 0",
          );
        setVolumeMuted(volume === 0);
      },
      presentFullscreenPlayer: () =>
        warnOnce("fullscreen", "fullscreen is not available; size the Video with style"),
      dismissFullscreenPlayer: () =>
        warnOnce("fullscreen", "fullscreen is not available; size the Video with style"),
      setFullScreen: () =>
        warnOnce("fullscreen", "fullscreen is not available; size the Video with style"),
      enterPictureInPicture: () => warnOnce("pip", "picture in picture is not available on Roku"),
      exitPictureInPicture: () => warnOnce("pip", "picture in picture is not available on Roku"),
      restoreUserInterfaceForPictureInPictureStopCompleted: () => {},
      save: () =>
        Promise.reject(new RokuHostError("C30_VIDEO_UNSUPPORTED", "Roku cannot save a stream")),
    }),
    [status],
  );
  const load = (event: VideoObservation) => {
    const state = event.snapshot.state;
    const decoderReady = state === "playing" || state === "paused" || event.kind === "frame";
    if (!decoderReady) return;
    const observed = !status.rokuLoaded && latest.current.onRokuLoad;
    const normal =
      !status.loaded &&
      (status.durationSeen || event.kind === "progress" || event.kind === "frame");
    if (!observed && !normal) return;
    const details: OnLoadData = {
      ...(resolved.kind === "ready" && resolved.source.startPosition !== undefined
        ? { startPositionSeconds: resolved.source.startPosition }
        : {}),
      currentTime: event.snapshot.position ?? 0,
      duration: event.snapshot.duration ?? 0,
      naturalSize: { width: 0, height: 0, orientation: "landscape" },
      audioTracks: audioTracks(reportedTracks.current, currentTrack.current),
      textTracks: describeTextTracks(subtitles ?? [], activeSubtitle),
      videoTracks: [],
    };
    if (observed) {
      status.rokuLoaded = true;
      notifyMediaObserver(observed, details);
    }
    if (normal && !status.retired) {
      status.loaded = true;
      notifyMediaObserver(latest.current.onLoad, details);
    }
  };
  const observe = (event: VideoObservation) => {
    const p = latest.current,
      snapshot = event.snapshot;
    const pendingSeek = status.seek;
    if (status.retired || status.failed) return;
    notifyMediaObserver(p.onRokuVideoObservation, event);
    if (status.retired) return;
    switch (event.kind) {
      case "state": {
        const buffering = snapshot.state === "buffering";
        if (buffering !== status.buffering) {
          status.buffering = buffering;
          notifyMediaObserver(p.onBuffer, { isBuffering: buffering });
          if (status.retired) return;
        }
        const playing = snapshot.state === "playing";
        if (snapshot.state === "stopped" || snapshot.state === "finished") status.seek = undefined;
        publishPlayback(playing);
        if (status.retired) return;
        if (playing) status.ended = false;
        if (snapshot.state === "finished" && !status.ended) {
          status.ended = true;
          if (
            resolved.kind === "ready" &&
            snapshot.renderedPosition === undefined &&
            (snapshot.position ?? 0) === 0 &&
            (snapshot.duration ?? 0) > 0
          ) {
            status.failed = true;
            notifyMediaObserver(p.onError, {
              error: {
                errorCode: "ROKU_VIDEO",
                errorString: `Roku ${resolved.source.format.toUpperCase()} ended before playback started`,
              },
            });
          } else notifyMediaObserver(p.onEnd);
        }
        load(event);
        break;
      }
      case "duration":
        status.durationSeen = true;
        load(event);
        break;
      case "progress":
        load(event);
        if (status.retired) return;
        if (snapshot.position !== undefined) {
          const ranges = video.current?.getDownloadedTimeRanges();
          const time = snapshot.position;
          const progress = {
            currentTime: time,
            playableDuration:
              ranges?.find(([start, end]) => start <= time && time <= end)?.[1] ??
              (ranges ? 0 : time),
            seekableDuration: snapshot.duration ?? 0,
            ...(ranges ? { loadedTimeRanges: ranges } : {}),
          };
          notifyMediaObserver(p.onRokuProgress, progress);
          if (!status.retired) notifyMediaObserver(p.onProgress, progress);
        }
        break;
      case "frame":
        load(event);
        if (status.retired) return;
        setFramed(true);
        notifyMediaObserver(p.onReadyForDisplay);
        break;
      case "seek":
        if (status.seek !== pendingSeek || (pendingSeek && pendingSeek.time !== event.seekTime))
          break;
        status.seek = undefined;
        notifyMediaObserver(p.onSeek, {
          currentTime: snapshot.position ?? event.seekTime ?? 0,
          seekTime: event.seekTime ?? 0,
        });
        publishPlayback(status.playing);
        break;
      case "error":
        // A failed load can report finished in the same turn. Keep the raw
        // observations, but do not turn that cleanup into a successful end.
        status.ended = true;
        if (status.pendingError) break;
        status.pendingError = { details: snapshot.error };
        status.seek = undefined;
        publishPlayback(false);
        setTimeout(() => {
          const details = status.pendingError?.details;
          status.pendingError = undefined;
          if (!status.retired) notifyMediaObserver(latest.current.onError, errorEvent(details));
        }, 0);
        break;
      case "error-details":
        // Only error fields can revise the pending report.
        if (status.pendingError) status.pendingError.details = snapshot.error;
        break;
    }
  };
  warnUnsupported(props);
  const loader =
    framed || props.renderLoader === undefined
      ? null
      : typeof props.renderLoader === "function"
        ? props.renderLoader({ source: props.source ?? undefined })
        : props.renderLoader;
  const audioTrack = chooseAudioTrack(tracks, props.selectedAudioTrack);
  return createElement(
    View,
    {
      style: props.style,
      testID: props.testID,
      nativeID: props.nativeID,
      accessible: props.accessible,
      accessibilityLabel: props.accessibilityLabel,
      accessibilityRole: props.accessibilityRole,
      focusable: props.focusable,
      onLayout: props.onLayout,
      pointerEvents: props.pointerEvents,
    },
    resolved.kind === "ready"
      ? createElement(SceneGraphVideo, {
          ref: video,
          source: resolved.source,
          style: fill,
          paused: props.paused === true || props.rate === 0,
          muted:
            props.muted === true ||
            props.volume === 0 ||
            volumeMuted ||
            props.selectedAudioTrack?.type === "disabled",
          repeat: props.repeat === true,
          nativeControls:
            props.rokuNativeControls === true &&
            props.focusable !== false &&
            (framed || (props.poster == null && props.renderLoader == null)),
          ...(props.progressUpdateInterval === undefined
            ? {}
            : { progressUpdateInterval: props.progressUpdateInterval }),
          ...(audioTrack === undefined ? {} : { audioTrack }),
          ...(subtitleTrack === undefined ? {} : { subtitleTrack }),
          suppressCaptions: captionsSuppressed,
          ...(observeCaptions
            ? {
                onSubtitleTracks: (value: unknown) => {
                  if (!status.retired) setSubtitles(rokuTextTracks(value));
                },
                onCurrentSubtitleTrack: (value: unknown) => {
                  if (!status.retired)
                    setCurrentSubtitle(typeof value === "string" ? value : undefined);
                },
              }
            : {}),
          onObservation: observe,
          onBufferingProgress:
            props.onRokuBufferingProgress &&
            ((percentage: number) => {
              if (!status.retired)
                notifyMediaObserver(latest.current.onRokuBufferingProgress, percentage);
            }),
          onAudioTracks: (value: unknown) => {
            const next = rokuTracks(value);
            if (status.retired) return;
            reportedTracks.current = next;
            setTracks(next);
            notifyMediaObserver(latest.current.onAudioTracks, {
              audioTracks: audioTracks(next, currentTrack.current),
            });
          },
          onCurrentAudioTrack: (value: unknown) => {
            if (status.retired || currentTrack.current === value) return;
            currentTrack.current = value;
            if (reportedTracks.current.length)
              notifyMediaObserver(latest.current.onAudioTracks, {
                audioTracks: audioTracks(reportedTracks.current, value),
              });
          },
          onError: (error: Error) => {
            if (!status.retired) notifyMediaObserver(latest.current.onError, hostErrorEvent(error));
          },
        })
      : null,
    framed || props.renderLoader != null
      ? null
      : posterElement(props.poster, props.posterResizeMode),
    loader ?? null,
  );
});

/** A `react-native-video` `Video` that plays through Roku's Video node. */
export const Video = forwardRef<VideoRef, ReactVideoProps>((props, ref) => {
  const [override, setOverride] = useState<{
    declared: string;
    source?: ReactVideoSource | null;
  }>();
  const mounted = useRef<MountedVideoRef>(null);
  const active = useRef<MountedVideoRef | null>(null);
  const [generation, advance] = useState(0);
  const identity = (resolved: Resolved) =>
    resolved.kind === "ready"
      ? JSON.stringify(resolved.source)
      : resolved.kind === "error"
        ? resolved.error.message
        : "";
  const declared = identity(resolveSource(props.source, props.drm));
  const source = override?.declared === declared ? override.source : props.source;
  const next = resolveSource(source, props.drm);
  const playback = identity(next);
  // Updating incidental source metadata leaves the native content and events intact.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const resolved = useMemo(() => next, [playback]);
  const key = JSON.stringify([playback, generation]);

  useLayoutEffect(() => {
    active.current = mounted.current;
    return () => {
      active.current = null;
    };
  }, [key]);
  useEffect(() => {
    if (override && override.declared !== declared)
      setOverride((current) => (current === override ? undefined : current));
  }, [override, declared]);

  useImperativeHandle(ref, () => ({
    seek: (time) => active.current?.seek(time),
    pause: () => active.current?.pause(),
    resume: () => active.current?.resume(),
    setVolume: (volume) => active.current?.setVolume(volume),
    getDownloadedTimeRanges: () => active.current?.getDownloadedTimeRanges(),
    hasActiveSource: () => active.current?.hasActiveSource() ?? false,
    async getCurrentPosition() {
      const media = active.current;
      if (!media?.hasActiveSource())
        throw new RokuHostError("C30_VIDEO_POSITION", "No active video source");
      const position = await media.getCurrentPosition();
      if (active.current !== media)
        throw new RokuHostError(
          "C30_VIDEO_POSITION",
          "The video source changed during the position read",
        );
      return position;
    },
    setSource(source) {
      const replacement = identity(resolveSource(source, props.drm));
      if (replacement === playback && active.current) return;
      const previous = active.current;
      active.current = null;
      previous?.retire();
      setOverride({ declared, source });
      // Even a same-turn clear followed by the old URI retires its content.
      advance((value) => value + 1);
    },
    presentFullscreenPlayer: () => active.current?.presentFullscreenPlayer(),
    dismissFullscreenPlayer: () => active.current?.dismissFullscreenPlayer(),
    setFullScreen: (value) => active.current?.setFullScreen(value),
    enterPictureInPicture: () => active.current?.enterPictureInPicture(),
    exitPictureInPicture: () => active.current?.exitPictureInPicture(),
    restoreUserInterfaceForPictureInPictureStopCompleted: () => {},
    save: () =>
      Promise.reject(new RokuHostError("C30_VIDEO_UNSUPPORTED", "Roku cannot save a stream")),
  }));
  return createElement(MountedVideo, { ...props, source, resolved, ref: mounted, key });
});
Video.displayName = "Video";

export default Video;

export * from "../compatibility/reactNativeVideo";
