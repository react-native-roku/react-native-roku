/**
 * What react-native-video 6.20.0's native boundary does on Roku.
 *
 * Every native prop, event and VideoManager command the library declares in
 * src/specs/VideoNativeComponent.ts and src/specs/NativeVideoManager.ts is
 * listed here as:
 *
 *   works        does what the library documents
 *   partial      does part of it; the note says what is missing
 *   not-on-roku  does nothing on Roku; the note says why
 *
 * coverage.test.mjs parses the two spec files and fails when a name is missing
 * here, so a new upstream prop shows up as a failing test instead of silently
 * doing nothing. The counts are the library's Roku health number.
 */
export type Status = "works" | "partial" | "not-on-roku";
export interface Entry {
  readonly status: Status;
  /** Required for "partial" and "not-on-roku". */
  readonly note?: string;
}

const works: Entry = { status: "works" };
const partial = (note: string): Entry => ({ status: "partial", note });
const no = (note: string): Entry => ({ status: "not-on-roku", note });

const iosOnly = no("an iOS-only feature");
const androidOnly = no("an Android-only feature");

/** Props of `VideoNativeProps` (the ViewProps it extends are passed to the view as usual). */
export const props: Readonly<Record<string, Entry>> = {
  src: partial(
    "plays the address, type, headers and start position; DRM reports onVideoError; ads, side-loaded text tracks and cropping are ignored (see src fields)",
  ),
  allowsExternalPlayback: no("AirPlay is an Apple feature"),
  disableFocus: androidOnly,
  maxBitRate: no("the Roku Video node has no bitrate cap"),
  resizeMode: partial(
    "Roku fits video inside the view, which is 'contain'; cover and stretch show as contain",
  ),
  repeat: works,
  automaticallyWaitsToMinimizeStalling: iosOnly,
  shutterColor: no("the Roku Video node has no shutter"),
  audioOutput: no("Roku does not choose between speaker and earpiece"),
  selectedTextTrack: partial(
    "chooses among text tracks inside the stream by language, title or index; system uses Roku's caption setting; side-loaded tracks are not available",
  ),
  selectedAudioTrack: works,
  selectedVideoTrack: no("Roku chooses the video quality by itself"),
  paused: works,
  muted: works,
  controls: partial(
    "turns on Roku's own playback controls, which take focus; use it when the video fills the screen; controlsStyles are ignored",
  ),
  filter: iosOnly,
  filterEnabled: iosOnly,
  volume: partial(
    "0 mutes this video; any other value plays at full volume, because Roku has no volume level for one video",
  ),
  playInBackground: no("a Roku channel does not play while it is in the background"),
  preventsDisplaySleepDuringVideoPlayback: no("Roku manages the screensaver itself"),
  preferredForwardBufferDuration: iosOnly,
  playWhenInactive: iosOnly,
  enterPictureInPictureOnLeave: no("Roku has no picture in picture"),
  ignoreSilentSwitch: iosOnly,
  mixWithOthers: iosOnly,
  rate: partial("0 pauses and 1 plays; Roku plays at normal speed only"),
  fullscreen: no("Roku has no separate full screen; size the Video with style"),
  fullscreenAutorotate: no("TV screens do not rotate"),
  fullscreenOrientation: no("TV screens do not rotate"),
  progressUpdateInterval: works,
  restoreUserInterfaceForPIPStopCompletionHandler: no("Roku has no picture in picture"),
  debug: no("there is no native debug overlay"),
  showNotificationControls: no("Roku has no notification controls"),
  disableDisconnectError: androidOnly,
  focusable: partial(
    "false keeps Roku's own controls from taking focus; the view is otherwise focusable like any View",
  ),
  hideShutterView: androidOnly,
  reportBandwidth: no("the Roku Video node does not report bandwidth"),
  subtitleStyle: no("Roku draws captions with the user's caption settings"),
  viewType: androidOnly,
  bufferingStrategy: androidOnly,
  controlsStyles: no("Roku's own controls have a fixed look"),
  disableAudioSessionManagement: iosOnly,
};

/** Fields of the `src` object (`VideoSrc`). */
export const srcFields: Readonly<Record<string, Entry>> = {
  uri: works,
  isNetwork: no("not needed; Roku decides from the address"),
  isAsset: no("not needed; Roku decides from the address"),
  isLocalAssetFile: no("bundled files are reached with a pkg:/ address"),
  shouldCache: no("the Roku Video node has no cache option"),
  type: works,
  mainVer: androidOnly,
  patchVer: androidOnly,
  requestHeaders: works,
  startPosition: works,
  cropStart: no("the Roku Video node cannot play a part of a stream; the whole stream plays"),
  cropEnd: no("the Roku Video node cannot play a part of a stream; the whole stream plays"),
  contentStartTime: androidOnly,
  metadata: no("Roku has no media session to show it in"),
  drm: no("DRM content cannot play through this library on Roku; onVideoError reports it"),
  cmcd: androidOnly,
  textTracksAllowChunklessPreparation: androidOnly,
  textTracks: no("side-loaded text tracks are not shown; tracks inside the stream are"),
  ad: no("ad insertion is not available; the stream plays without ads"),
  minLoadRetryCount: androidOnly,
  bufferConfig: androidOnly,
};

/** Native events: the `on...` members of `VideoNativeProps`. */
export const events: Readonly<Record<string, Entry>> = {
  onControlsVisibilityChange: no("Roku's own controls do not report when they show"),
  onVideoLoad: works,
  onVideoLoadStart: works,
  onVideoAspectRatio: no("the Roku Video node does not report the decoded size"),
  onVideoBuffer: works,
  onVideoError: works,
  onVideoProgress: works,
  onVideoBandwidthUpdate: no("the Roku Video node does not report bandwidth"),
  onVideoSeek: works,
  onVideoEnd: works,
  onVideoAudioBecomingNoisy: no("Roku has no headphone unplug"),
  onVideoFullscreenPlayerWillPresent: no("there is no separate full screen"),
  onVideoFullscreenPlayerDidPresent: no("there is no separate full screen"),
  onVideoFullscreenPlayerWillDismiss: no("there is no separate full screen"),
  onVideoFullscreenPlayerDidDismiss: no("there is no separate full screen"),
  onReadyForDisplay: works,
  onPlaybackRateChange: partial(
    "reports 1 while playing and 0 otherwise; Roku has no other speeds",
  ),
  onVolumeChange: partial("reports 0 or 1 when the volume changes between muted and full"),
  onVideoExternalPlaybackChange: no("AirPlay is an Apple feature"),
  onGetLicense: no("DRM content cannot play through this library on Roku"),
  onPictureInPictureStatusChanged: no("Roku has no picture in picture"),
  onRestoreUserInterfaceForPictureInPictureStop: no("Roku has no picture in picture"),
  onReceiveAdEvent: no("ad insertion is not available"),
  onVideoPlaybackStateChanged: works,
  onVideoIdle: no("an Android player state Roku does not have"),
  onAudioFocusChanged: androidOnly,
  onTimedMetadata: no("the Roku Video node does not report timed metadata"),
  onAudioTracks: works,
  onTextTracks: partial(
    "lists the text tracks inside the stream; side-loaded tracks are not available",
  ),
  onTextTrackDataChanged: iosOnly,
  onVideoTracks: no("Roku does not list video qualities"),
};

/** The commands of `VideoManagerType`. */
export const commands: Readonly<Record<string, Entry>> = {
  seekCmd: partial("seeks to the exact time; the tolerance is not used"),
  setPlayerPauseStateCmd: works,
  setLicenseResultCmd: no("DRM content cannot play through this library on Roku"),
  setLicenseResultErrorCmd: no("DRM content cannot play through this library on Roku"),
  setFullScreenCmd: no("there is no separate full screen; size the Video with style"),
  setSourceCmd: works,
  setVolumeCmd: partial("0 mutes this video; any other value plays at full volume"),
  enterPictureInPictureCmd: no("Roku has no picture in picture"),
  exitPictureInPictureCmd: no("Roku has no picture in picture"),
  save: no("Roku cannot save a stream; the promise rejects (the library only calls it on iOS)"),
  getCurrentPosition: works,
};

/** Ways in to the native view that are not spec props: listed so they are not forgotten. */
export const extras: Readonly<Record<string, Entry>> = {
  "setNativeProps({ seek })": works,
};

export interface Counts {
  readonly works: number;
  readonly partial: number;
  readonly "not-on-roku": number;
  readonly total: number;
}

export function count(table: Readonly<Record<string, Entry>>): Counts {
  const result = { works: 0, partial: 0, "not-on-roku": 0, total: 0 };
  for (const entry of Object.values(table)) {
    result[entry.status] += 1;
    result.total += 1;
  }
  return result;
}
