import { RokuHostError } from "../scene/sceneGraph.types";
import {
  blankView,
  noRokuEquivalent,
  NO_ROKU_EQUIVALENT,
  type BlankViewProps,
} from "./noRokuEquivalent";

/**
 * `react-native-google-cast` on Roku. A Roku is a cast receiver, not a sender:
 * a channel cannot find Chromecast devices or start a Cast session. Every
 * answer is the "not available, not connected" one: the cast state is
 * `noDevicesAvailable`, the device list is empty, there is no session, remote
 * media client or media status, and the dialogs report that they were not
 * shown. `CastButton` draws an empty view. Actions on a session or client that
 * cannot exist reject. To play on a TV or hand over to a phone, use Roku's own
 * External Control and DIAL protocols from the other device; inside a Roku app,
 * play the video with `react-native-video`.
 */
const ADVICE =
  "A Roku is a cast receiver, not a sender: there are no Cast devices to find or sessions to start. Play the video with react-native-video, and let a phone or tablet start playback on the Roku with DIAL or the External Control API.";
const warn = () => noRokuEquivalent("react-native-google-cast", ADVICE);
const noop = (): { remove(): void } => {
  warn();
  return { remove: () => undefined };
};
const refuse = (what: string) => (): Promise<never> => {
  warn();
  return Promise.reject(
    new RokuHostError(
      NO_ROKU_EQUIVALENT,
      `${what} needs a Cast session, and a Roku cannot start one.`,
    ),
  );
};

export const CastState = Object.freeze({
  NO_DEVICES_AVAILABLE: "noDevicesAvailable",
  NOT_CONNECTED: "notConnected",
  CONNECTING: "connecting",
  CONNECTED: "connected",
} as const);
export type CastState = (typeof CastState)[keyof typeof CastState];
export const PlayServicesState = Object.freeze({
  SUCCESS: "success",
  MISSING: "missing",
  UPDATING: "updating",
  UPDATE_REQUIRED: "updateRequired",
  DISABLED: "disabled",
  INVALID: "invalid",
} as const);
export type PlayServicesState = (typeof PlayServicesState)[keyof typeof PlayServicesState];
export const MediaPlayerState = Object.freeze({
  BUFFERING: "buffering",
  IDLE: "idle",
  LOADING: "loading",
  PAUSED: "paused",
  PLAYING: "playing",
} as const);
export const MediaPlayerIdleReason = Object.freeze({
  CANCELLED: "cancelled",
  ERROR: "error",
  FINISHED: "finished",
  INTERRUPTED: "interrupted",
} as const);
export const MediaRepeatMode = Object.freeze({
  ALL: "all",
  ALL_AND_SHUFFLE: "allAndShuffle",
  OFF: "off",
  SINGLE: "single",
} as const);
export const MediaStreamType = Object.freeze({
  BUFFERED: "buffered",
  LIVE: "live",
  OTHER: "other",
} as const);
export const MediaQueueType = Object.freeze({
  ALBUM: "album",
  AUDIO_BOOK: "audioBook",
  LIVE_TV: "liveTv",
  MOVIE: "movie",
  PLAYLIST: "playlist",
  RADIO_STATION: "radioStation",
  PODCAST_SERIES: "podcastSeries",
  TV_SERIES: "tvSeries",
  VIDEO_PLAYLIST: "videoPlaylist",
} as const);
export const StandbyState = Object.freeze({
  UNKNOWN: "unknown",
  INACTIVE: "inactive",
  ACTIVE: "active",
} as const);
export const ActiveInputState = Object.freeze({
  UNKNOWN: "unknown",
  INACTIVE: "inactive",
  ACTIVE: "active",
} as const);
export const MediaHlsSegmentFormat = Object.freeze({
  AAC: "AAC",
  AC3: "AC3",
  E_AC3: "E-AC3",
  FMP4: "FMP4",
  MP3: "MP3",
  TS: "TS",
  TS_AAC: "TS_AAC",
} as const);
export const MediaHlsVideoSegmentFormat = Object.freeze({
  FMP4: "FMP4",
  MPEG2_TS: "MPEG2-TS",
} as const);

export interface Device {
  capabilities: string[];
  deviceId: string;
  deviceVersion: string;
  friendlyName: string;
  icons: Array<{ url: string; width?: number; height?: number }>;
  ipAddress: string;
  isOnLocalNetwork?: boolean;
  modelName: string;
}
export type MediaStatus = { readonly [field: string]: unknown };
type Subscription = { remove(): void };

export class CastChannel {
  connected = false;
  writable = false;
  constructor(readonly namespace: string) {}
  static add(_namespace: string, _onMessage?: (message: unknown) => void): Promise<CastChannel> {
    return refuse("A custom channel")();
  }
  sendMessage(_message: object | string): Promise<void> {
    return refuse("sendMessage")();
  }
  onMessage(_listener: (message: unknown) => void): void {}
  offMessage(): void {}
  remove(): Promise<void> {
    return Promise.resolve();
  }
}
export class RemoteMediaClient {
  getMediaStatus(): Promise<MediaStatus | null> {
    return Promise.resolve(null);
  }
  getStreamPosition(): Promise<number | null> {
    return Promise.resolve(null);
  }
  loadMedia(_request: object): Promise<void> {
    return refuse("loadMedia")();
  }
  pause(_customData?: object): Promise<void> {
    return refuse("pause")();
  }
  play(_customData?: object): Promise<void> {
    return refuse("play")();
  }
  stop(_customData?: object): Promise<void> {
    return refuse("stop")();
  }
  seek(_options: object): Promise<void> {
    return refuse("seek")();
  }
  queueNext(_customData?: object): Promise<void> {
    return refuse("queueNext")();
  }
  queuePrev(_customData?: object): Promise<void> {
    return refuse("queuePrev")();
  }
  requestStatus(): Promise<void> {
    return refuse("requestStatus")();
  }
  setActiveTrackIds(_trackIds?: number[]): Promise<void> {
    return refuse("setActiveTrackIds")();
  }
  setPlaybackRate(_rate: number, _customData?: object): Promise<void> {
    return refuse("setPlaybackRate")();
  }
  setStreamMuted(_muted: boolean, _customData?: object): Promise<void> {
    return refuse("setStreamMuted")();
  }
  setStreamVolume(_volume: number, _customData?: object): Promise<void> {
    return refuse("setStreamVolume")();
  }
  onMediaStatusUpdated(_handler: (status: MediaStatus | null) => void): Subscription {
    return noop();
  }
  onMediaPlaybackStarted(_handler: (status: MediaStatus | null) => void): Subscription {
    return noop();
  }
  onMediaPlaybackEnded(_handler: (status: MediaStatus | null) => void): Subscription {
    return noop();
  }
  onMediaProgressUpdated(
    _handler: (progress: number, duration: number) => void,
    _interval?: number,
  ): Subscription {
    return noop();
  }
}
export class CastSession {
  readonly id: string = "";
  readonly client: RemoteMediaClient = new RemoteMediaClient();
  getClient(): RemoteMediaClient {
    return this.client;
  }
  addChannel(namespace: string): Promise<CastChannel> {
    return CastChannel.add(namespace);
  }
  getCastDevice(): Promise<Device | null> {
    return Promise.resolve(null);
  }
  getApplicationStatus(): Promise<string> {
    return Promise.resolve("");
  }
  getActiveInputState(): Promise<string> {
    return Promise.resolve(ActiveInputState.UNKNOWN);
  }
  getStandbyState(): Promise<string> {
    return Promise.resolve(StandbyState.UNKNOWN);
  }
  getVolume(): Promise<number> {
    return Promise.resolve(0);
  }
  isMute(): Promise<boolean> {
    return Promise.resolve(false);
  }
  setVolume(_volume: number): void {}
  setMute(_mute: boolean): void {}
  onActiveInputStateChanged(_listener: (state: string) => void): Subscription {
    return noop();
  }
  onStandbyStateChanged(_listener: (state: string) => void): Subscription {
    return noop();
  }
}
export class DiscoveryManager {
  getDevices(): Promise<Device[]> {
    warn();
    return Promise.resolve([]);
  }
  isPassiveScan(): Promise<boolean> {
    return Promise.resolve(false);
  }
  isRunning(): Promise<boolean> {
    return Promise.resolve(false);
  }
  setPassiveScan(_on: boolean): Promise<void> {
    return Promise.resolve();
  }
  startDiscovery(): Promise<void> {
    warn();
    return Promise.resolve();
  }
  stopDiscovery(): Promise<void> {
    return Promise.resolve();
  }
  onDevicesUpdated(_listener: (devices: Device[]) => void): Subscription {
    return noop();
  }
}
export class SessionManager {
  endCurrentSession(_stopCasting?: boolean): Promise<void> {
    return Promise.resolve();
  }
  getCurrentCastSession(): Promise<CastSession | null> {
    warn();
    return Promise.resolve(null);
  }
  startSession(_deviceId: string): Promise<boolean> {
    warn();
    return Promise.resolve(false);
  }
  onSessionStarting(_handler: (session: CastSession) => void): Subscription {
    return noop();
  }
  onSessionStarted(_handler: (session: CastSession) => void): Subscription {
    return noop();
  }
  onSessionStartFailed(_handler: (session: CastSession, error: string) => void): Subscription {
    return noop();
  }
  onSessionSuspended(_handler: (session: CastSession) => void): Subscription {
    return noop();
  }
  onSessionResuming(_handler: (session: CastSession) => void): Subscription {
    return noop();
  }
  onSessionResumed(_handler: (session: CastSession) => void): Subscription {
    return noop();
  }
  onSessionEnding(_handler: (session: CastSession) => void): Subscription {
    return noop();
  }
  onSessionEnded(_handler: (session: CastSession, error?: string) => void): Subscription {
    return noop();
  }
}
export class CastContext {
  static discoveryManager = new DiscoveryManager();
  static sessionManager = new SessionManager();
  static getCastState(): Promise<CastState | null> {
    warn();
    return Promise.resolve(CastState.NO_DEVICES_AVAILABLE);
  }
  static getPlayServicesState(): Promise<PlayServicesState | null> {
    return Promise.resolve(null);
  }
  static getDiscoveryManager(): DiscoveryManager {
    return CastContext.discoveryManager;
  }
  static getSessionManager(): SessionManager {
    return CastContext.sessionManager;
  }
  static showCastDialog(): Promise<boolean> {
    warn();
    return Promise.resolve(false);
  }
  static showExpandedControls(): Promise<boolean> {
    return Promise.resolve(false);
  }
  static showIntroductoryOverlay(_options?: { once?: boolean }): Promise<boolean> {
    return Promise.resolve(false);
  }
  static showPlayServicesErrorDialog(_state: PlayServicesState): Promise<boolean> {
    return Promise.resolve(false);
  }
  static onCastStateChanged(_listener: (state: CastState) => void): Subscription {
    return noop();
  }
}

export function useCastState(): CastState {
  warn();
  return CastState.NO_DEVICES_AVAILABLE;
}
export function useDevices(): Device[] {
  warn();
  return EMPTY_DEVICES;
}
const EMPTY_DEVICES: Device[] = [];
export function useCastSession(_options?: object): CastSession | null {
  warn();
  return null;
}
export function useRemoteMediaClient(_options?: object): RemoteMediaClient | null {
  warn();
  return null;
}
export function useCastDevice(_options?: object): Device | null {
  warn();
  return null;
}
export function useMediaStatus(): MediaStatus | null {
  warn();
  return null;
}
export function useStreamPosition(_interval?: number): number | null {
  warn();
  return null;
}
export function useCastChannel(
  _namespace: string,
  _onMessage?: (message: unknown) => void,
  _options?: object,
): CastChannel | null {
  warn();
  return null;
}
export interface CastButtonProps extends BlankViewProps {
  readonly tintColor?: string;
}
export const CastButton = blankView<CastButtonProps>("react-native-google-cast", ADVICE);
export default CastContext;
