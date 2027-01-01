import { SceneVideoContext } from "./SceneVideoObserver";
import { videoReady, videoBufferingStatus, type SceneBufferingStatus } from "./videoReports";
import {
  videoAddress,
  videoContentError,
  videoContentFields,
  type SceneDrmParams,
  type SceneSubtitleTrack,
} from "./videoContent";
import { notifyMediaObserver } from "./mediaObserver";
import { validMediaHeader } from "./mediaRequest";
import { warnOnce } from "../host/degrade";
import {
  createElement,
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { NativeStyle } from "../react-native/styleSheet";
import { useElement } from "../react-native/primitives";
import { useNativeHost } from "../react-native/nativeHostContext";
import type { SceneElementProps } from "../renderer/sceneElements";
import { RokuHostError } from "../scene/sceneGraph.types";
import { createVideoSession, type VideoObservation } from "./videoSession";
import { createDownloadedVideoRanges, type DownloadedVideoRanges } from "./downloadedVideoRanges";
import { resolveSceneMediaControl, type SceneMediaControl } from "./sceneMediaControl";

export interface SceneVideoSource {
  readonly uri: string;
  readonly format: "hls" | "dash" | "mp4" | "mkv" | "ism";
  readonly headers?: Readonly<Record<string, string>>;
  readonly startPosition?: number;
  readonly drmParams?: SceneDrmParams;
  readonly subtitleTracks?: readonly SceneSubtitleTrack[];
  /** Variant selection bounds in kilobits per second. */
  readonly minBandwidth?: number;
  readonly maxBandwidth?: number;
  /** Roku trick-play thumbnail indexes by display resolution. */
  readonly bif?: Readonly<Partial<Record<"sd" | "hd" | "fhd", string>>>;
}
/**
 * The error `SceneGraphVideo` throws for these request headers: a name outside
 * HTTP's token characters, a non-string value, a NUL or a line break. Library adapters
 * report it as a playback error instead of failing the render.
 */
export function videoHeaderError(
  headers: Readonly<Record<string, string>> | undefined,
): RokuHostError | undefined {
  for (const [key, value] of Object.entries(headers ?? {}))
    if (!validMediaHeader(key, value))
      return new RokuHostError("C30_VIDEO_HEADER", "Invalid media request header");
  return undefined;
}
/** Run the same checks before rendering when an invalid request must become an event. */
export function videoSourceError(source: SceneVideoSource): RokuHostError | undefined {
  if (!videoAddress(source.uri))
    return new RokuHostError("C30_VIDEO_URI", "Video requires an HTTP or packaged media URI");
  if (
    source.startPosition !== undefined &&
    (!Number.isFinite(source.startPosition) || source.startPosition < 0)
  )
    return new RokuHostError("C30_VIDEO_START", "Invalid source start position");
  return videoHeaderError(source.headers) ?? videoContentError(source);
}
export interface SceneGraphVideoRef {
  seek(time: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setMuted(muted: boolean): void;
  getCurrentPosition(): Promise<number>;
  getDownloadedTimeRanges(): DownloadedVideoRanges | undefined;
}
export interface SceneGraphVideoProps {
  readonly source: SceneVideoSource;
  readonly style?: NativeStyle;
  readonly paused?: boolean;
  readonly muted?: boolean;
  readonly repeat?: boolean;
  readonly progressUpdateInterval?: number;
  readonly audioTrack?: string;
  readonly subtitleTrack?: string;
  readonly suppressCaptions?: boolean;
  /** Let the native Video own focus and show its controls in full-screen playback. */
  readonly nativeControls?: boolean;
  readonly onObservation?: (event: VideoObservation) => void;
  readonly onBufferingStatus?: (status: SceneBufferingStatus) => void;
  readonly onBufferingProgress?: (percentage: number) => void;
  readonly onAudioTracks?: (tracks: unknown) => void;
  readonly onCurrentAudioTrack?: (id: unknown) => void;
  readonly onSubtitleTracks?: (tracks: unknown) => void;
  readonly onCurrentSubtitleTrack?: (id: unknown) => void;
  readonly onError?: (error: Error) => void;
}

const HEVC_SYNC_FRAME_CATCHUP_MS = 2_500;
const bifFields = { sd: "sdBifUrl", hd: "hdBifUrl", fhd: "fhdBifUrl" } as const;

const MountedSceneGraphVideo = forwardRef<SceneGraphVideoRef, SceneGraphVideoProps>(
  (props, ref) => {
    const nativeControls = props.nativeControls === true;
    const host = useNativeHost(),
      element = useElement({ style: props.style, focusable: nativeControls }, null);
    const {
      id,
      nativeTag,
      layout: { view },
    } = element;
    useLayoutEffect(() => {
      if (!nativeControls || !view) return;
      const input = host.input;
      const previous = input?.focusedID ?? input?.lastFocusedID;
      let active = true;
      const remove = input?.register(id, {
        ...(nativeTag == null ? {} : { tag: nativeTag }),
        enabled: () => {
          const placement = host.placement(view.nativeID);
          return (
            active &&
            placement !== undefined &&
            placement.visible !== false &&
            placement.modalBlocked !== true &&
            placement.focusable !== false
          );
        },
        focus() {},
        pressed() {},
        activate() {},
      });
      // The focused Video handles trick play, Options and instant replay before
      // unhandled keys bubble up to React Native's focus and Back handlers.
      host.requestFocus(id, view, () => active, "preferred");
      return () => {
        active = false;
        const restore =
          previous && previous !== view.nativeID && input?.focusedID === view.nativeID;
        remove?.();
        if (restore) host.requestFocus(previous, undefined, () => !input?.focusedID, "preferred");
      };
    }, [host, id, nativeTag, nativeControls, view]);
    const latest = useRef(props);
    latest.current = props;
    const observe = useRef<(event: VideoObservation) => void>(undefined);
    const session = useMemo(() => createVideoSession((event) => observe.current?.(event)), []);
    const downloaded = useMemo(createDownloadedVideoRanges, []);
    const scope = useContext(SceneVideoContext);
    const detach = useRef<(() => void) | undefined>(undefined);
    const loaded = useRef(false);
    useLayoutEffect(() => {
      detach.current = scope?.attach(downloaded);
      return () => {
        detach.current?.();
        detach.current = undefined;
      };
    }, [scope, downloaded]);
    const alive = useRef(false);
    const generation = useRef(0);
    // Roku's accurate seek can stall MP4 HEVC streams; they use the default
    // (sync frame) seek once the decoder reports the format. The mode is a
    // declared field, so a seek command never overrides it.
    const [hevc, setHevc] = useState(false);
    const reportedHevc = useRef(false);
    const seekMode = props.source.format === "mp4" && hevc ? "default" : "accurate";
    const syncSeek = useRef(false);
    useLayoutEffect(() => {
      syncSeek.current = seekMode === "default";
    });
    const pauseAfterSeek = useRef<"playing" | "presented" | undefined>(undefined);
    const pauseDeadline = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const lastControl = useRef<SceneMediaControl | undefined>(undefined);
    const reportCommandError = (cause: unknown) => {
      if (latest.current.onError) {
        notifyMediaObserver(
          latest.current.onError,
          cause instanceof Error ? cause : new Error(String(cause)),
        );
      } else {
        warnOnce(
          "video-control",
          "C30_VIDEO_CONTROL",
          "Roku could not apply a video control. Playback may continue in its previous state.",
        );
      }
    };
    const command = (
      fields: Readonly<Record<string, string | number | boolean>>,
      rejected?: () => void,
    ) => {
      const owner = generation.current;
      // Retirement must reach the native transaction before the OS freezes JS.
      // Only pre-mount commands need to wait for allocation.
      if (alive.current && host.active && host.placement(element.id)?.handle.nativeRef) {
        host.videoCommand(element.id, fields);
        return;
      }
      void host
        .whenCommitted()
        .then(() => {
          if (alive.current && host.active && owner === generation.current)
            host.videoCommand(element.id, fields);
        })
        .catch((error) => {
          if (alive.current && owner === generation.current) {
            rejected?.();
            reportCommandError(error);
          }
        });
    };
    const clearPauseDeadline = () => {
      clearTimeout(pauseDeadline.current);
      pauseDeadline.current = undefined;
    };
    const submitControl = (control: SceneMediaControl) => {
      const previous = lastControl.current;
      clearPauseDeadline();
      pauseAfterSeek.current = undefined;
      lastControl.current = control;
      try {
        command({ control });
        if (control === "stop") {
          detach.current?.();
          detach.current = undefined;
          downloaded.reset();
        } else if (scope && !detach.current && (control === "play" || control === "resume")) {
          detach.current = scope.attach(downloaded);
        }
      } catch (error) {
        lastControl.current = previous;
        throw error;
      }
    };
    const restorePauseAfterSeek = () => {
      try {
        submitControl("pause");
      } catch (error) {
        // The seek resumed playback, so the previous pause is no longer authoritative.
        lastControl.current = undefined;
        reportCommandError(error);
      }
    };
    const setPaused = (paused: boolean, preload = false) => {
      const control = resolveSceneMediaControl({
        paused,
        preload,
        previous: lastControl.current,
        state: session.snapshot.state,
      });
      if (control) submitControl(control);
    };
    observe.current = (event) => {
      // Roku's sync seek may restart playback at an earlier HEVC frame. Allow
      // a bounded advance to the requested frame before restoring Pause.
      if (pauseAfterSeek.current && event.kind === "seek") pauseAfterSeek.current = "playing";
      if (pauseAfterSeek.current && event.snapshot.state === "playing") {
        if (
          pauseAfterSeek.current === "playing" &&
          (event.kind === "state" || event.kind === "seek")
        )
          restorePauseAfterSeek();
        else if (
          pauseAfterSeek.current === "presented" &&
          event.kind === "state" &&
          pauseDeadline.current === undefined
        )
          pauseDeadline.current = setTimeout(restorePauseAfterSeek, HEVC_SYNC_FRAME_CATCHUP_MS);
      }
      // The scoped consumer receives the raw sample synchronously. Let the
      // mounted view report its state before sending the one-shot load.
      if (scope) notifyMediaObserver(scope.handlers(downloaded)?.onObservation, event);
      notifyMediaObserver(latest.current.onObservation, event);
      if (scope && !loaded.current && videoReady(event)) {
        loaded.current = true;
        const startPosition = latest.current.source.startPosition;
        notifyMediaObserver(scope.handlers(downloaded)?.onLoad, {
          snapshot: event.snapshot,
          ...(startPosition === undefined ? {} : { startPosition }),
        });
      }
    };
    useImperativeHandle(ref, () => ({
      seek(time) {
        const undo = session.seek(time);
        const previous = pauseAfterSeek.current;
        const deadline = pauseDeadline.current;
        const rejected = () => {
          if (undo()) pauseAfterSeek.current = previous;
        };
        pauseAfterSeek.current =
          lastControl.current === "pause" || lastControl.current === "prebuffer"
            ? syncSeek.current
              ? "presented"
              : "playing"
            : undefined;
        try {
          command({ seek: time }, rejected);
        } catch (error) {
          rejected();
          throw error;
        }
        if (deadline !== undefined && deadline === pauseDeadline.current) clearPauseDeadline();
      },
      pause() {
        setPaused(true);
      },
      resume() {
        setPaused(false);
      },
      stop() {
        submitControl("stop");
      },
      setMuted(mute) {
        command({ mute });
      },
      getCurrentPosition: () => session.position(),
      getDownloadedTimeRanges: () => downloaded.snapshot(),
    }));
    useEffect(() => {
      alive.current = true;
      session.activate();
      return () => {
        alive.current = false;
        generation.current++;
        lastControl.current = undefined;
        pauseAfterSeek.current = undefined;
        clearPauseDeadline();
        session.retire();
        downloaded.reset();
      };
    }, [downloaded, session]);
    useEffect(() => {
      setPaused(props.paused === true, true);
    }, [props.paused]);
    const source = props.source;
    const sourceError = videoSourceError(source);
    if (sourceError) throw sourceError;
    const headers = Object.entries(source.headers ?? {}).map(([key, value]) => `${key}: ${value}`);
    const thumbnails: Record<string, string> = {};
    for (const [resolution, field] of Object.entries(bifFields)) {
      const uri = source.bif?.[resolution as keyof typeof bifFields];
      if (uri === undefined) continue;
      if (typeof uri === "string" && /^(?:https?:\/\/|pkg:\/)\S+$/i.test(uri))
        thumbnails[field] = uri;
      else warnOnce("video-bif", "C30_VIDEO_BIF", "Ignoring an invalid trick-play thumbnail URI.");
    }
    return createElement(
      "video",
      {
        fields: {
          ...element.fields,
          focusable: nativeControls,
          enableUI: nativeControls,
          enableTrickPlay: nativeControls,
          seekMode,
          mute: props.muted ?? false,
          loop: props.repeat ?? false,
          suppressCaptions: props.suppressCaptions ?? !nativeControls,
          subtitleTrack: props.subtitleTrack ?? "",
          notificationInterval: Math.max(0.1, (props.progressUpdateInterval ?? 250) / 1000),
          ...(props.audioTrack === undefined ? {} : { audioTrack: props.audioTrack }),
        },
        layout: element.layout,
        events: {
          ...(nativeControls
            ? {
                focusedChild: (value: unknown) => {
                  const placed = view?.nativeID ?? id;
                  // Roku may focus an internal Video control with no ID.
                  host.input?.observeFocus(placed, typeof value === "string");
                },
              }
            : {}),
          state: (value) => {
            if (value === "stopped" || value === "finished" || value === "error") {
              pauseAfterSeek.current = undefined;
              clearPauseDeadline();
              downloaded.reset();
            }
            session.observe("state", value);
          },
          ...(source.format === "hls" ? { downloadedSegment: downloaded.observe } : {}),
          ...(scope || props.onBufferingProgress || props.onBufferingStatus
            ? {
                bufferingStatus: (value: unknown) => {
                  const status = videoBufferingStatus(value);
                  if (!status) return;
                  notifyMediaObserver(latest.current.onBufferingStatus, status);
                  if (session.snapshot.state !== "buffering" || status.percentage === undefined)
                    return;
                  if (scope)
                    notifyMediaObserver(
                      scope.handlers(downloaded)?.onBufferingProgress,
                      status.percentage,
                    );
                  notifyMediaObserver(latest.current.onBufferingProgress, status.percentage);
                },
              }
            : {}),
          duration: (value) => session.observe("duration", value),
          videoFormat: (value) => {
            const next = value === "hevc";
            if (next === reportedHevc.current) return;
            reportedHevc.current = next;
            // Commit the seek mode before a later seek command can use it.
            host.runSync(() => setHevc(next));
          },
          position: (value) => session.observe("position", value),
          positionInfo: (value) => session.observe("positionInfo", value),
          errorCode: (value) => session.observe("errorCode", value),
          errorInfo: (value) => session.observe("errorInfo", value),
          availableAudioTracks: (value) => notifyMediaObserver(latest.current.onAudioTracks, value),
          currentAudioTrack: (value) =>
            notifyMediaObserver(latest.current.onCurrentAudioTrack, value),
          ...(props.onSubtitleTracks
            ? {
                availableSubtitleTracks: (value: unknown) =>
                  notifyMediaObserver(latest.current.onSubtitleTracks, value),
              }
            : {}),
          ...(props.onCurrentSubtitleTrack
            ? {
                currentSubtitleTrack: (value: unknown) =>
                  notifyMediaObserver(latest.current.onCurrentSubtitleTrack, value),
              }
            : {}),
        },
      } satisfies SceneElementProps,
      createElement("contentNode", {
        layout: { resource: true },
        fields: {
          url: source.uri,
          streamFormat: source.format,
          httpHeaders: headers,
          ...(source.startPosition === undefined ? {} : { playStart: source.startPosition }),
          ...thumbnails,
          ...videoContentFields(source),
        },
      }),
    );
  },
);
export const SceneGraphVideo = forwardRef<SceneGraphVideoRef, SceneGraphVideoProps>((props, ref) =>
  createElement(MountedSceneGraphVideo, {
    ...props,
    ref,
    key: JSON.stringify(props.source),
  }),
);
SceneGraphVideo.displayName = "RokuSceneGraphVideo";
