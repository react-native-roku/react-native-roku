import { blankView, type BlankViewProps } from "./noRokuEquivalent";

/**
 * `react-native-youtube-iframe` on Roku. The package draws YouTube's player in
 * a web view, which a Roku channel does not have, so the player is an empty
 * view of `height` and `width`. It never becomes ready: `onReady`,
 * `onChangeState` and `onError` do not fire, and the ref's getters answer 0,
 * `false` and empty. Play the video with `react-native-video` from a stream
 * address the app has, or hand the viewer a QR code for the video.
 * `getYoutubeMeta` still works: it asks YouTube's oEmbed endpoint over the
 * network, as the package does.
 */
export const PLAYER_STATES = Object.freeze({
  UNSTARTED: "unstarted",
  ENDED: "ended",
  PLAYING: "playing",
  PAUSED: "paused",
  BUFFERING: "buffering",
  VIDEO_CUED: "video cued",
} as const);
export const PLAYER_ERRORS = Object.freeze({
  INVALID_PARAMETER: "invalid_parameter",
  HTML5_ERROR: "HTML5_error",
  VIDEO_NOT_FOUND: "video_not_found",
  EMBED_NOT_ALLOWED: "embed_not_allowed",
} as const);
export interface YoutubeIframeRef {
  getDuration(): Promise<number>;
  getVideoUrl(): Promise<string>;
  getCurrentTime(): Promise<number>;
  isMuted(): Promise<boolean>;
  getVolume(): Promise<number>;
  getPlaybackRate(): Promise<number>;
  getAvailablePlaybackRates(): Promise<number[]>;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
}
export interface YoutubeIframeProps extends BlankViewProps {
  readonly height: number;
  readonly width?: number;
  readonly videoId?: string;
  readonly play?: boolean;
  readonly viewContainerStyle?: unknown;
  readonly webViewStyle?: unknown;
  readonly onReady?: () => void;
  readonly onChangeState?: (state: string) => void;
  readonly onError?: (error: string) => void;
  readonly [prop: string]: unknown;
}
const YoutubeIframe = blankView<YoutubeIframeProps>(
  "react-native-youtube-iframe",
  "Roku has no web view for YouTube's player: play a stream with react-native-video, or show a QR code that opens the video on a phone.",
  {
    style: (props) => [
      props.viewContainerStyle,
      props.width === undefined
        ? { height: props.height }
        : { height: props.height, width: props.width },
    ],
    methods: (): YoutubeIframeRef => ({
      getDuration: async () => 0,
      getVideoUrl: async () => "",
      getCurrentTime: async () => 0,
      isMuted: async () => false,
      getVolume: async () => 0,
      getPlaybackRate: async () => 1,
      getAvailablePlaybackRates: async () => [1],
      seekTo: () => undefined,
    }),
  },
);
export interface YoutubeMeta {
  readonly title: string;
  readonly author_name: string;
  readonly author_url: string;
  readonly thumbnail_url: string;
  readonly [field: string]: unknown;
}
/** The video's oEmbed metadata, fetched from YouTube. */
export async function getYoutubeMeta(videoId: string): Promise<YoutubeMeta> {
  const response = await fetch(
    `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
  );
  return (await response.json()) as YoutubeMeta;
}
export default YoutubeIframe;
