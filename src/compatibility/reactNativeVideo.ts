// Import-compatible fallbacks for upstream APIs that Roku cannot implement.

export const AdEvent = /* @__PURE__ */ Object.freeze({
  AD_BREAK_ENDED: "AD_BREAK_ENDED",
  AD_BREAK_READY: "AD_BREAK_READY",
  AD_BREAK_STARTED: "AD_BREAK_STARTED",
  AD_BUFFERING: "AD_BUFFERING",
  AD_CAN_PLAY: "AD_CAN_PLAY",
  AD_METADATA: "AD_METADATA",
  AD_PERIOD_ENDED: "AD_PERIOD_ENDED",
  AD_PERIOD_STARTED: "AD_PERIOD_STARTED",
  AD_PROGRESS: "AD_PROGRESS",
  ALL_ADS_COMPLETED: "ALL_ADS_COMPLETED",
  CLICK: "CLICK",
  COMPLETED: "COMPLETED",
  CONTENT_PAUSE_REQUESTED: "CONTENT_PAUSE_REQUESTED",
  CONTENT_RESUME_REQUESTED: "CONTENT_RESUME_REQUESTED",
  CUEPOINTS_CHANGED: "CUEPOINTS_CHANGED",
  DURATION_CHANGE: "DURATION_CHANGE",
  ERROR: "ERROR",
  FIRST_QUARTILE: "FIRST_QUARTILE",
  IMPRESSION: "IMPRESSION",
  INTERACTION: "INTERACTION",
  LINEAR_CHANGED: "LINEAR_CHANGED",
  LOADED: "LOADED",
  LOG: "LOG",
  MIDPOINT: "MIDPOINT",
  PAUSED: "PAUSED",
  RESUMED: "RESUMED",
  SKIPPABLE_STATE_CHANGED: "SKIPPABLE_STATE_CHANGED",
  SKIPPED: "SKIPPED",
  STARTED: "STARTED",
  STREAM_LOADED: "STREAM_LOADED",
  TAPPED: "TAPPED",
  THIRD_QUARTILE: "THIRD_QUARTILE",
  UNKNOWN: "UNKNOWN",
  USER_CLOSE: "USER_CLOSE",
  VIDEO_CLICKED: "VIDEO_CLICKED",
  VIDEO_ICON_CLICKED: "VIDEO_ICON_CLICKED",
  VOLUME_CHANGED: "VOLUME_CHANGED",
  VOLUME_MUTED: "VOLUME_MUTED",
});
export const BufferingStrategyType = /* @__PURE__ */ Object.freeze({
  DEFAULT: "Default",
  DISABLE_BUFFERING: "DisableBuffering",
  DEPENDING_ON_MEMORY: "DependingOnMemory",
});
export const CmcdMode = /* @__PURE__ */ Object.freeze({
  MODE_REQUEST_HEADER: 0,
  MODE_QUERY_PARAMETER: 1,
});
export const FilterType = /* @__PURE__ */ Object.freeze({
  NONE: "",
  INVERT: "CIColorInvert",
  MONOCHROME: "CIColorMonochrome",
  POSTERIZE: "CIColorPosterize",
  FALSE: "CIFalseColor",
  MAXIMUMCOMPONENT: "CIMaximumComponent",
  MINIMUMCOMPONENT: "CIMinimumComponent",
  CHROME: "CIPhotoEffectChrome",
  FADE: "CIPhotoEffectFade",
  INSTANT: "CIPhotoEffectInstant",
  MONO: "CIPhotoEffectMono",
  NOIR: "CIPhotoEffectNoir",
  PROCESS: "CIPhotoEffectProcess",
  TONAL: "CIPhotoEffectTonal",
  TRANSFER: "CIPhotoEffectTransfer",
  SEPIA: "CISepiaTone",
});
export const FullscreenOrientationType = /* @__PURE__ */ Object.freeze({
  ALL: "all",
  LANDSCAPE: "landscape",
  PORTRAIT: "portrait",
});
export const IgnoreSilentSwitchType = /* @__PURE__ */ Object.freeze({
  INHERIT: "inherit",
  IGNORE: "ignore",
  OBEY: "obey",
});
export const MixWithOthersType = /* @__PURE__ */ Object.freeze({
  INHERIT: "inherit",
  MIX: "mix",
  DUCK: "duck",
});
export const Orientation = /* @__PURE__ */ Object.freeze({
  PORTRAIT: "portrait",
  LANDSCAPE: "landscape",
});
export const PosterResizeModeType = /* @__PURE__ */ Object.freeze({
  CONTAIN: "contain",
  CENTER: "center",
  COVER: "cover",
  NONE: "none",
  REPEAT: "repeat",
  STRETCH: "stretch",
});
export const VideoDecoderProperties = {
  getWidevineLevel: () => Promise.resolve(0),
  isCodecSupported: () => Promise.resolve(""),
  isHEVCSupported: () => Promise.resolve(""),
};
