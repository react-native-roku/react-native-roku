import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { degraded } from "../host/degrade";
import { nativeDeviceServices } from "../react-native/environment";
import { useNativeHost } from "../react-native/nativeHostContext";
import { View, type NativeElementProps } from "../react-native/primitives";
import type { NativeStyle } from "../react-native/styleSheet";
import {
  generatedSceneFields,
  plainImageLayout,
  type SceneElementProps,
} from "../renderer/sceneElements";
import { encodeBase64 } from "../services/base64";
import { encodeUtf8 } from "../services/utf8";

export interface AnimationObject {
  v: string;
  fr: number;
  ip: number;
  op: number;
  w: number;
  h: number;
  assets: unknown[];
  layers: unknown[];
}

export interface LottieViewProps extends Pick<
  NativeElementProps,
  "style" | "onLayout" | "testID" | "accessibilityLabel"
> {
  source?: string | AnimationObject | { uri: string } | number;
  containerStyle?: NativeStyle;
  autoPlay?: boolean;
  loop?: boolean;
  resizeMode?: "contain" | "cover" | "center";
  progress?: number;
  speed?: number;
  duration?: number;
  colorFilters?: readonly { keypath: string; color: string }[];
  onAnimationLoaded?: () => void;
  onAnimationFinish?: (isCancelled: boolean) => void;
  onAnimationFailure?: (error: string) => void;
}

export interface LottieViewRef {
  play(startFrame?: number, endFrame?: number): void;
  reset(): void;
  pause(): void;
  resume(): void;
}

function unsupportedControls() {
  degraded(
    "C32_PLATFORM_API",
    "Roku plays the original Lottie animation at its authored speed. Frame ranges, controlled progress, duration overrides and color filters are unavailable.",
    "lottie-controls",
  );
}

function sourceOf(value: LottieViewProps["source"]): {
  uri?: string;
  contents?: string;
  error?: string;
} {
  if (value == null) return {};
  const uri =
    typeof value === "string"
      ? value
      : typeof value === "object" && "uri" in value
        ? value.uri
        : undefined;
  if (uri !== undefined) {
    if (typeof uri === "string" && /^(?:https?:\/\/|(?:pkg|tmp|cachefs):\/)[^\s]+$/.test(uri))
      return { uri };
    return { error: "Lottie needs a packaged or HTTP animation URI." };
  }
  if (typeof value !== "object" || !("layers" in value) || !Array.isArray(value.layers))
    return { error: "Lottie needs a resolved URI or animation JSON." };
  try {
    const contents = JSON.stringify(value);
    if (contents.length <= 1_000_000) return { contents };
  } catch {}
  return {
    error: "Lottie animation JSON must be serializable and no larger than one million characters.",
  };
}

type Control = "play" | "pause" | "loop";
const resizeModes = { contain: "scaleToFit", cover: "scaleToZoom", center: "noScale" } as const;

function AnimationSurface({
  props,
  uri,
  control,
  failed,
  complete,
}: {
  props: LottieViewProps;
  uri: string;
  control: Control;
  failed: (message: string) => void;
  complete: () => void;
}) {
  const ready = useRef(false),
    decoded = useRef(false),
    ended = useRef(false);
  const error = useRef(false);
  return createElement("RNRAnimatedImage", {
    layout: plainImageLayout,
    fields: generatedSceneFields({
      loadDisplayMode: resizeModes[props.resizeMode ?? "contain"],
      control,
      uri,
    }),
    events: {
      animationState(value: unknown) {
        if (error.current || typeof value !== "string") return;
        if (value.startsWith("error:")) {
          error.current = true;
          failed(value.slice("error:".length));
          return;
        }
        if (value === "decode") decoded.current = true;
        if ((value === "first" || value === "decode") && !ready.current) {
          ready.current = true;
          props.onAnimationLoaded?.();
        }
        if (value === "stop" && decoded.current && control === "play" && !ended.current) {
          ended.current = true;
          complete();
        }
      },
    },
  } satisfies SceneElementProps);
}

const LottieView = forwardRef<LottieViewRef, LottieViewProps>((props, ref) => {
  const host = useNativeHost();
  const available = host.graphics?.animatedImage === true;
  const { uri, contents, error } = useMemo(() => sourceOf(props.source), [props.source]);
  const [staged, setStaged] = useState<{ contents: string; uri: string }>();
  const [playing, setPlaying] = useState<boolean>();
  const [generation, restart] = useState(0);
  const finished = useRef(false);
  const callbacks = useRef(props);
  useInsertionEffect(() => {
    callbacks.current = props;
  }, [props]);
  const fail = (message: string) => {
    degraded("C32_PLATFORM_API", `The Lottie view shows no animation. ${message}`, "lottie-load");
    callbacks.current.onAnimationFailure?.(message);
  };

  useEffect(() => {
    if (!uri && !contents && !error) return;
    if (!available || error) {
      fail(error ?? "This host does not provide Roku AnimatedImage.");
      return;
    }
    if (contents === undefined) return;
    let device: ReturnType<typeof nativeDeviceServices> | undefined;
    try {
      device = nativeDeviceServices();
    } catch {
      // Custom hosts may provide a decoder without local file services.
    }
    const files = device?.files;
    if (!device || !files) {
      fail("This host cannot stage animation files.");
      return;
    }
    const temporary = "tmp:/rnr-" + device.randomUUID() + ".json";
    let retired = false;
    let ready = false;
    const remove = async () => {
      try {
        await files.request({ op: "delete", uri: temporary });
      } catch {}
    };
    void (async () => {
      try {
        await files.request({
          op: "write",
          uri: temporary,
          base64: encodeBase64(encodeUtf8(contents)),
        });
        if (retired) await remove();
        else {
          ready = true;
          setStaged({ contents, uri: temporary });
        }
      } catch {
        if (!retired) fail("The host could not stage animation JSON.");
      }
    })();
    return () => {
      retired = true;
      if (ready) void remove();
    };
  }, [available, contents, error, uri]);

  useImperativeHandle(ref, () => ({
    play(first, last) {
      if ((first ?? -1) !== -1 || (last ?? -1) !== -1) unsupportedControls();
      if (finished.current) {
        finished.current = false;
        restart((value) => value + 1);
      }
      setPlaying(true);
    },
    reset() {
      finished.current = false;
      setPlaying(false);
      restart((value) => value + 1);
    },
    pause() {
      setPlaying(false);
    },
    resume() {
      setPlaying(true);
    },
  }));

  if (
    (props.progress != null && props.progress !== 0) ||
    (props.speed != null && props.speed !== 1) ||
    props.duration != null ||
    props.colorFilters?.length
  )
    unsupportedControls();

  const preparedUri = uri ?? (staged?.contents === contents ? staged?.uri : undefined);
  const control: Control =
    (playing ?? props.autoPlay) ? (props.loop === false ? "play" : "loop") : "pause";
  const content = createElement(
    View,
    {
      style: props.style,
      onLayout: props.onLayout,
      testID: props.testID,
      accessibilityLabel: props.accessibilityLabel,
    },
    available && preparedUri
      ? createElement(AnimationSurface, {
          key: preparedUri + ":" + generation,
          props,
          uri: preparedUri,
          control,
          failed: fail,
          complete: () => {
            finished.current = true;
            props.onAnimationFinish?.(false);
          },
        })
      : null,
  );
  return props.containerStyle === undefined
    ? content
    : createElement(View, { style: props.containerStyle }, content);
});
LottieView.displayName = "LottieView";
export default LottieView;
