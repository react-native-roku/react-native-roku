/**
 * Roku implementation of the `RCTVideo` native component.
 *
 * react-native-roku finds this file through the "react-native-roku" entry in
 * package.json and calls the default export once, the first time the library
 * asks for `requireNativeComponent('RCTVideo')`. The result is the component
 * src/Video.tsx renders with the native props and a ref.
 *
 * The video plays through the platform's `SceneGraphVideo` (a Roku Video node).
 * What Roku reports is turned into the library's native events by playback.ts.
 * The commands the library sends through `VideoManager` reach this view through
 * the table in players.ts, keyed by the view's node handle.
 *
 * Structure: the outer component owns the view, the handle, the table entry and
 * the current source. The inner one (`Mounted`) is keyed by the source, so a
 * source change starts a fresh playback with fresh event state.
 */
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { View, findNodeHandle } from "react-native";
import { SceneGraphVideo, type SceneGraphVideoRef } from "react-native-roku/media";
import { chooseAudioTrack, chooseTextTrack, type SelectedTrack } from "./events.ts";
import { createPlayback, type DownloadedRanges, type Handlers } from "./playback.ts";
import { registerPlayer, type RokuPlayer } from "./players.ts";
import {
  effectiveSrc,
  resolveSource,
  sourceIdentity,
  type NativeSrc,
  type ResolvedSource,
  type SourceOverride,
} from "./source.ts";
import { warnOnce } from "./warn.ts";

/** The part of react-native-roku's platform object this view uses. */
interface RokuPlatform {
  viewHandle(root: { readonly current: unknown }, methods: Record<string, unknown>): object;
}

/** The native props this view reads (see src/specs/VideoNativeComponent.ts). */
interface RCTVideoProps extends Handlers {
  readonly src?: NativeSrc;
  readonly style?: unknown;
  readonly paused?: boolean;
  readonly muted?: boolean;
  readonly repeat?: boolean;
  readonly volume?: number;
  readonly rate?: number;
  readonly controls?: boolean;
  readonly focusable?: boolean;
  readonly progressUpdateInterval?: number;
  readonly resizeMode?: string;
  readonly fullscreen?: boolean;
  readonly selectedAudioTrack?: SelectedTrack;
  readonly selectedTextTrack?: SelectedTrack;
  readonly testID?: string;
  readonly nativeID?: string;
  readonly accessible?: boolean;
  readonly accessibilityLabel?: string;
  readonly accessibilityRole?: string;
  readonly onLayout?: unknown;
  readonly pointerEvents?: unknown;
}

interface MountedHandle {
  seek(time: number): void;
  pause(): void;
  resume(): void;
  position(): Promise<number>;
  active(): boolean;
  retire(): void;
}

const fill = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 } as const;

/** Tells the developer, once, about props that have no effect or a reduced one. */
function warnUnsupported(props: RCTVideoProps): void {
  if (props.resizeMode === "cover" || props.resizeMode === "stretch")
    warnOnce(
      "resize",
      `resizeMode '${props.resizeMode}' is shown as 'contain'; Roku fits video inside the view`,
    );
  if (props.rate !== undefined && props.rate !== 0 && props.rate !== 1)
    warnOnce("rate", "Roku plays at normal speed only; rate is treated as 1");
  if (props.volume !== undefined && props.volume !== 0 && props.volume !== 1)
    warnOnce("volume", "Roku has no volume level for one video; volume is full unless it is 0");
  if (props.fullscreen)
    warnOnce("fullscreen", "fullscreen is not available; size the Video with style");
}

interface MountedProps {
  readonly resolved: ResolvedSource;
  readonly native: RCTVideoProps;
  readonly volume: number | undefined;
}

const Mounted = forwardRef<MountedHandle, MountedProps>(({ resolved, native, volume }, ref) => {
  const latest = useRef(native);
  latest.current = native;
  const video = useRef<SceneGraphVideoRef>(null);
  const [, refresh] = useState(0);
  const captionsOn = useRef(true);
  const playback = useMemo(
    () =>
      createPlayback({
        resolved,
        handlers: () => latest.current,
        downloadedRanges: () =>
          video.current?.getDownloadedTimeRanges() as DownloadedRanges | undefined,
        captionsOn: () => captionsOn.current,
        changed: () => refresh((value) => value + 1),
      }),
    [resolved],
  );
  useLayoutEffect(() => {
    playback.start();
    return () => playback.retire();
  }, [playback]);
  useImperativeHandle(
    ref,
    (): MountedHandle => ({
      seek: (time) => playback.seek(time, (to) => video.current?.seek(to)),
      pause: () => video.current?.pause(),
      resume: () => video.current?.resume(),
      position: () =>
        video.current ? video.current.getCurrentPosition().catch(() => 0) : Promise.resolve(0),
      active: () => !playback.retired && video.current !== null,
      retire() {
        playback.retire();
        video.current?.stop();
      },
    }),
    [playback],
  );

  // Roku has one volume for the device: 0 mutes this video, anything else is full.
  const level = volume === 0 ? 0 : 1;
  const lastLevel = useRef(level);
  useEffect(() => {
    if (lastLevel.current === level) return;
    lastLevel.current = level;
    playback.volume(level);
  }, [playback, level]);

  const subtitleTrack = chooseTextTrack(playback.subtitles, native.selectedTextTrack);
  const nativeControls = native.controls === true && native.focusable !== false;
  // Roku draws captions itself. They show when the app asks for "system" captions,
  // when Roku's own controls are on and the app said nothing, or for a chosen track.
  const useSystemCaptions =
    native.selectedTextTrack?.type === "system" ||
    (native.selectedTextTrack === undefined && nativeControls);
  const suppressCaptions = !useSystemCaptions && !subtitleTrack;
  captionsOn.current = !suppressCaptions;
  const shown = playback.currentSubtitle;
  useEffect(() => {
    playback.textTracks();
  }, [playback, playback.subtitles, shown, suppressCaptions]);
  warnUnsupported(native);

  if (resolved.kind !== "ready") return null;
  const audioTrack = chooseAudioTrack(playback.audio, native.selectedAudioTrack);
  const observeCaptions =
    native.selectedTextTrack !== undefined ||
    native.onTextTracks !== undefined ||
    native.onVideoLoad !== undefined;
  return (
    <SceneGraphVideo
      ref={video}
      source={resolved.source}
      style={fill as never}
      paused={native.paused === true || native.rate === 0}
      muted={
        native.muted === true || volume === 0 || native.selectedAudioTrack?.type === "disabled"
      }
      repeat={native.repeat === true}
      nativeControls={nativeControls}
      {...(native.progressUpdateInterval === undefined
        ? {}
        : { progressUpdateInterval: native.progressUpdateInterval })}
      {...(audioTrack === undefined ? {} : { audioTrack })}
      {...(subtitleTrack === undefined ? {} : { subtitleTrack })}
      suppressCaptions={suppressCaptions}
      {...(observeCaptions
        ? {
            onSubtitleTracks: (value: unknown) => playback.subtitleTracks(value),
            onCurrentSubtitleTrack: (value: unknown) => playback.currentSubtitleTrack(value),
          }
        : {})}
      onObservation={(event) => playback.observe(event as never)}
      onAudioTracks={(value) => playback.audioTracks(value)}
      onCurrentAudioTrack={(value) => playback.currentAudioTrack(value)}
      onError={(error) => playback.hostError(error)}
    />
  );
});

export default function createRCTVideo(platform: RokuPlatform) {
  const RCTVideo = forwardRef<unknown, RCTVideoProps>((props, ref) => {
    const root = useRef<unknown>(null);
    const mounted = useRef<MountedHandle>(null);
    const active = useRef<MountedHandle | null>(null);
    const [override, setOverride] = useState<SourceOverride>();
    const [generation, advance] = useState(0);
    const [volumeOverride, setVolumeOverride] = useState<number>();

    const declared = sourceIdentity(resolveSource(props.src));
    const src = effectiveSrc(props.src, override);
    const next = resolveSource(src);
    const playbackId = sourceIdentity(next);
    // Changing only incidental source fields keeps the playing content and its events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const resolved = useMemo(() => next, [playbackId]);
    const key = JSON.stringify([playbackId, generation]);
    const live = useRef({ declared, playbackId });
    live.current = { declared, playbackId };

    useLayoutEffect(() => {
      active.current = mounted.current;
      return () => {
        active.current = null;
      };
    }, [key]);
    // An override lasts until the app's own source changes.
    useEffect(() => {
      if (override && override.declared !== declared)
        setOverride((current) => (current === override ? undefined : current));
    }, [override, declared]);
    // An app-set volume lasts until the volume prop changes.
    useEffect(() => setVolumeOverride(undefined), [props.volume]);

    const player = useMemo<RokuPlayer>(
      () => ({
        seek: (time) => active.current?.seek(time),
        setPaused: (paused) => (paused ? active.current?.pause() : active.current?.resume()),
        setVolume(volume) {
          if (volume !== 0 && volume !== 1)
            warnOnce(
              "volume",
              "Roku has no volume level for one video; volume is full unless it is 0",
            );
          setVolumeOverride(volume);
        },
        setSource(source) {
          const replacement = sourceIdentity(resolveSource(source as NativeSrc | undefined));
          if (replacement === live.current.playbackId && active.current) return;
          const previous = active.current;
          active.current = null;
          previous?.retire();
          setOverride({ declared: live.current.declared, src: source as NativeSrc | undefined });
          // Even a same-turn clear followed by the old address starts a fresh playback.
          advance((value) => value + 1);
        },
        getCurrentPosition() {
          const media = active.current;
          return media?.active()
            ? media.position()
            : Promise.reject(new Error("No active video source"));
        },
      }),
      [],
    );

    const handle = useMemo(
      () =>
        platform.viewHandle(root, {
          // The library seeks with setNativeProps({ seek }) on platforms other than iOS and Android.
          setNativeProps(nativeProps?: { seek?: unknown }) {
            if (typeof nativeProps?.seek === "number") player.seek(nativeProps.seek);
            else warnOnce("native-props", "setNativeProps supports only { seek } on Roku");
          },
        }),
      [player],
    );
    useImperativeHandle(ref, () => handle, [handle]);
    useLayoutEffect(() => {
      const tag = findNodeHandle(handle as never) ?? findNodeHandle(root.current as never);
      if (tag == null) {
        warnOnce("no-tag", "the video view has no node handle, so ref commands cannot reach it");
        return;
      }
      return registerPlayer(tag, player);
    }, [handle, player]);

    return (
      <View
        ref={root as never}
        style={props.style as never}
        testID={props.testID}
        nativeID={props.nativeID}
        accessible={props.accessible}
        accessibilityLabel={props.accessibilityLabel}
        accessibilityRole={props.accessibilityRole as never}
        focusable={props.focusable}
        onLayout={props.onLayout as never}
        pointerEvents={props.pointerEvents as never}
      >
        <Mounted
          key={key}
          ref={mounted}
          resolved={resolved}
          native={props}
          volume={volumeOverride ?? props.volume}
        />
      </View>
    );
  });
  RCTVideo.displayName = "RCTVideo";
  return RCTVideo;
}
