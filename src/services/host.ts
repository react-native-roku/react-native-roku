/** Low-level host capabilities for components maintained outside the renderer. */
export { useNativeHost } from "../react-native/nativeHostContext";
export { useElement, type NativeElementProps } from "../react-native/primitives";
export type { NativeViewHandle } from "../react-native/nativeViewHandle";
export { flattenStyle, type NativeStyle } from "../react-native/styleSheet";
export { nativeLinkingSystem } from "../react-native/environment";
export { holdLaunchComplete, releaseLaunchComplete } from "../application/launchComplete";
export {
  unavailableClass,
  unavailableComponent,
  unavailableFunction,
  unavailableHook,
} from "../host/adapterFallbacks";
export { installStyleInterop } from "../react-native/styleInterop";
export type { NativePressableProps } from "../react-native/primitives";
// Binding level 1 exposes only the device operations and views required by
// native factories. The broader service modules have their own stability policy.
export { LinearGradient } from "../react-native/linearGradient";
export {
  SceneVideoObserver,
  type SceneVideoObserverRef,
  type SceneVideoObserverProps,
  type SceneVideoLoad,
} from "../media/SceneVideoObserver";
export type { VideoSnapshot, VideoObservation, VideoState } from "../media/videoSession";
export type { DownloadedVideoRanges } from "../media/downloadedVideoRanges";
export type { NativeVideoErrorDetails } from "../media/videoErrorDetails";
export {
  videoReady,
  videoEndedBeforePlayback,
  videoTracks,
  createVideoFailureReporter,
  createVideoStateTracker,
  type SceneVideoTrack,
  type SceneBufferingStatus,
} from "../media/videoReports";
export { dispatchMediaEvent } from "../media/mediaObserver";
export { resolveVideoFormat } from "../media/videoFormat";
export type { SceneDrmParams, SceneSubtitleTrack } from "../media/videoContent";
export {
  SceneGraphVideo,
  videoSourceError,
  type SceneGraphVideoRef,
  type SceneVideoSource,
} from "../media/SceneGraphVideo";
export { getRandomBytes, getRandomValues, randomUUID, digest, digestStringAsync } from "./crypto";
