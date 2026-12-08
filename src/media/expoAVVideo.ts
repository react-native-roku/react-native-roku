import { warnOnce } from "../host/degrade";
import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { View } from "../react-native/primitives";
import { findNodeHandle, type NativeViewHandle } from "../react-native/nativeViewHandle";
import type { NativeStyle } from "../react-native/styleSheet";
import { notifyMediaObserver } from "./mediaObserver";
import { Video, type ReactVideoSource, type VideoRef, type OnLoadData } from "./reactNativeVideo";
import { RokuHostError } from "../scene/sceneGraph.types";

interface Intent {
  shouldPlay?: boolean;
  positionMillis?: number;
  rate?: number;
  volume?: number;
  isMuted?: boolean;
  isLooping?: boolean;
  shouldCorrectPitch?: boolean;
  progressUpdateIntervalMillis?: number;
}
type Source = ReactVideoSource & { overrideFileExtensionAndroid?: string };
type Status =
  | { isLoaded: false }
  | {
      isLoaded: true;
      uri: string;
      isPlaying: boolean;
      isBuffering: boolean;
      didJustFinish: boolean;
      durationMillis: number;
      positionMillis: number;
      shouldPlay: boolean;
      volume: number;
      isMuted: boolean;
      rate: number;
      isLooping: boolean;
      shouldCorrectPitch: boolean;
      progressUpdateIntervalMillis: number;
    };
type NativeEvent<T> = (event: { nativeEvent: T }) => void;
interface Props {
  source?: Source;
  status?: Intent;
  style?: NativeStyle;
  useNativeControls?: boolean;
  resizeMode?: "contain" | "cover" | "stretch" | "none";
  onLoadStart?: () => void;
  onLoad?: NativeEvent<Status>;
  onStatusUpdate?: NativeEvent<Status>;
  onReadyForDisplay?: NativeEvent<{ status: Status; naturalSize: OnLoadData["naturalSize"] }>;
  onError?: NativeEvent<{ error: string }>;
}
interface Attachment {
  status(): Status;
  update(intent: Intent): Status;
  load(source: Source, intent: Intent): Promise<Status>;
  unload(): Status;
  fullscreen(value: boolean): Status;
}
const views = new Map<number, Attachment>();
function view(tag: number) {
  const player = views.get(tag);
  if (!player)
    throw new RokuHostError("C30_VIDEO_RETIRED", "The Expo video view is no longer mounted");
  return player;
}
export const expoVideoCommands = {
  async getStatusForVideo(tag: number) {
    return view(tag).status();
  },
  async setStatusForVideo(tag: number, intent: Intent) {
    return view(tag).update(intent);
  },
  async replayVideo(tag: number, intent: Intent) {
    return view(tag).update({ ...intent, positionMillis: 0, shouldPlay: true });
  },
  async loadForVideo(tag: number, source: Source, intent: Intent) {
    return view(tag).load(source, intent);
  },
  async unloadForVideo(tag: number) {
    return view(tag).unload();
  },
};
export const expoVideoManager = {
  ScaleNone: "none",
  ScaleToFill: "stretch",
  ScaleAspectFit: "contain",
  ScaleAspectFill: "cover",
  async setFullscreen(tag: number, value: boolean) {
    return view(tag).fullscreen(value);
  },
};

/** Native view used by the upstream expo-av Video class, including its numeric handle operations. */
export const ExpoAVVideo = forwardRef<NativeViewHandle, Props>((props, ref) => {
  const outer = useRef<NativeViewHandle>(null),
    video = useRef<VideoRef>(null);
  const generation = useRef(0);
  // This position is part of the decoder's content identity. Later positions are seek commands.
  const startPosition = useRef(props.status?.positionMillis);
  const dimensions = useRef<OnLoadData["naturalSize"]>({
    width: 0,
    height: 0,
    orientation: "landscape",
  });
  const [override, setOverride] = useState<{ source: Source | null; intent: Intent } | undefined>(
    undefined,
  );
  const [commands, setCommands] = useState<Intent>({});
  const source = override ? override.source : props.source;
  const signature = JSON.stringify(props.source ?? null);
  const previous = useRef(signature);
  const intent = { ...(override ? override.intent : props.status), ...commands };
  const sample = useRef({
    loaded: false,
    playing: false,
    buffering: false,
    position: 0,
    duration: 0,
  });
  const wait = useRef<{ resolve: (s: Status) => void; reject: (e: Error) => void } | undefined>(
    undefined,
  );
  const status = (finish = false, desired = intent): Status =>
    source && sample.current.loaded
      ? {
          isLoaded: true,
          uri: source.uri ?? "",
          isPlaying: sample.current.playing,
          isBuffering: sample.current.buffering,
          didJustFinish: finish,
          durationMillis: sample.current.duration,
          positionMillis: sample.current.position,
          shouldPlay: desired.shouldPlay === true,
          isMuted: desired.isMuted === true,
          volume: desired.isMuted || desired.volume === 0 ? 0 : 1,
          rate: 1,
          isLooping: desired.isLooping === true,
          shouldCorrectPitch: desired.shouldCorrectPitch ?? true,
          progressUpdateIntervalMillis: desired.progressUpdateIntervalMillis ?? 500,
        }
      : { isLoaded: false };
  const reset = () => {
    sample.current = { loaded: false, playing: false, buffering: false, position: 0, duration: 0 };
  };
  const interrupt = () => {
    wait.current?.reject(new Error("Video load was interrupted"));
    wait.current = undefined;
  };
  if (signature !== previous.current) {
    previous.current = signature;
    startPosition.current = props.status?.positionMillis;
    generation.current++;
    interrupt();
    reset();
    setOverride(undefined);
    setCommands({});
  }
  const revision = generation.current;
  const attachment = useRef<Attachment>(undefined);
  attachment.current = {
    status,
    update(patch) {
      setCommands((current) => ({ ...current, ...patch }));
      if (patch.positionMillis !== undefined) video.current?.seek(patch.positionMillis / 1000);
      if (patch.shouldPlay === true) video.current?.resume();
      if (patch.shouldPlay === false) video.current?.pause();
      return status(false, { ...intent, ...patch });
    },
    load(next, settings) {
      interrupt();
      reset();
      generation.current++;
      if (!next?.uri) return Promise.reject(new Error("Expo video load needs a source URI"));
      startPosition.current = settings.positionMillis ?? props.status?.positionMillis;
      setOverride({ source: next, intent: settings });
      setCommands({});
      return new Promise<Status>((resolve, reject) => {
        const timer = setTimeout(() => {
          wait.current = undefined;
          reject(new Error("Roku video decoder did not report readiness"));
        }, 30000);
        wait.current = {
          resolve(value) {
            clearTimeout(timer);
            resolve(value);
          },
          reject(error) {
            clearTimeout(timer);
            reject(error);
          },
        };
      });
    },
    unload() {
      interrupt();
      reset();
      generation.current++;
      setOverride({ source: null, intent: {} });
      return { isLoaded: false };
    },
    fullscreen(value) {
      video.current?.setFullScreen(value);
      return status();
    },
  };
  useImperativeHandle(ref, () => outer.current!, []);
  useLayoutEffect(() => {
    const tag = findNodeHandle(outer.current);
    if (!tag) return;
    const command: Attachment = {
      status: () => attachment.current!.status(),
      update: (i) => attachment.current!.update(i),
      load: (s, i) => attachment.current!.load(s, i),
      unload: () => attachment.current!.unload(),
      fullscreen: (v) => attachment.current!.fullscreen(v),
    };
    views.set(tag, command);
    return () => {
      views.delete(tag);
      interrupt();
    };
  }, []);
  useEffect(() => {
    if (props.status?.positionMillis === undefined) return;
    try {
      video.current?.seek(props.status.positionMillis / 1000);
    } catch (error) {
      if (error instanceof RokuHostError && error.code === "C30_VIDEO_SEEK") throw error;
      if (props.onError) {
        notifyMediaObserver(props.onError, {
          nativeEvent: { error: error instanceof Error ? error.message : String(error) },
        });
      } else {
        warnOnce(
          "video-control",
          "C30_VIDEO_CONTROL",
          "Roku could not apply a video control. Playback may continue in its previous state.",
        );
      }
    }
  }, [props.status?.positionMillis]);
  const notify = () => props.onStatusUpdate?.({ nativeEvent: status() });
  return createElement(
    View,
    { ref: outer, style: props.style },
    source &&
      createElement(Video, {
        key: revision,
        ref: video,
        source: {
          ...source,
          type: source.overrideFileExtensionAndroid ?? source.type,
          startPosition: startPosition.current,
        },
        style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
        paused: !intent.shouldPlay,
        muted: intent.isMuted,
        repeat: intent.isLooping,
        rate: intent.rate,
        volume: intent.volume,
        progressUpdateInterval: intent.progressUpdateIntervalMillis ?? 500,
        controls: props.useNativeControls,
        resizeMode: props.resizeMode,
        onLoadStart: () => {
          reset();
          return props.onLoadStart?.();
        },
        onLoad: (e) => {
          if (generation.current !== revision) return;
          dimensions.current = e.naturalSize;
          sample.current.loaded = true;
          sample.current.duration = Math.round(e.duration * 1000);
          sample.current.position = Math.round(e.currentTime * 1000);
          const loaded = status();
          wait.current?.resolve(loaded);
          wait.current = undefined;
          return props.onLoad?.({ nativeEvent: loaded });
        },
        onBuffer: (e) => {
          sample.current.buffering = e.isBuffering;
          return notify();
        },
        onPlaybackStateChanged: (e) => {
          sample.current.playing = e.isPlaying;
          return notify();
        },
        onProgress: (e) => {
          sample.current.position = Math.round(e.currentTime * 1000);
          return notify();
        },
        onReadyForDisplay: () =>
          props.onReadyForDisplay?.({
            nativeEvent: { status: status(), naturalSize: dimensions.current },
          }),
        onEnd: () => {
          sample.current.playing = false;
          return props.onStatusUpdate?.({ nativeEvent: status(true) });
        },
        onError: (e) => {
          if (generation.current !== revision) return;
          reset();
          wait.current?.reject(new Error(e.error.errorString));
          wait.current = undefined;
          return props.onError?.({ nativeEvent: { error: e.error.errorString } });
        },
      }),
  );
});
ExpoAVVideo.displayName = "ExpoAVVideo";
