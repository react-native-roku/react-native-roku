import { degraded } from "../host/degrade";
import type { NativeViewHandle } from "./nativeViewHandle";
import {
  createElement,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { View, type NativeElementProps, type NativeRemotePressHandlers } from "./primitives";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "../animation/reanimated";
import { useNativeHost } from "./nativeHostContext";
import { styleComponent } from "./styleInterop";
export interface ActivityIndicatorProps extends NativeElementProps, NativeRemotePressHandlers {
  readonly ref?: Ref<NativeViewHandle>;
  readonly animating?: boolean;
  readonly hidesWhenStopped?: boolean;
  readonly color?: string;
  readonly size?: "small" | "large" | number;
}

const rotationDurationMs = 900;
interface RotationProps {
  readonly extent: number;
  readonly animating: boolean;
  readonly children?: ReactNode;
}

function SpinnerRotation({ extent, animating, children }: RotationProps) {
  const phase = useSharedValue(0);
  useLayoutEffect(() => {
    if (animating)
      phase.value = withRepeat(
        withTiming(360, { duration: rotationDurationMs, easing: Easing.linear }),
        -1,
      );
    else phase.value = 0;
    return () => phase.cancel();
  }, [animating, phase]);
  // Only the rotating view subscribes to frame updates. The bars keep their
  // React elements until the indicator's props change.
  const rotation = useAnimatedStyle(() => ({
    width: extent,
    height: extent,
    transform: [{ rotate: `${phase.value}deg` }],
  }));
  return createElement(Animated.View, { style: rotation }, children);
}

function NativeSpinnerRotation({ extent, children }: RotationProps) {
  const host = useNativeHost();
  const id = `rnrSpinner${useId().replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const view = useRef<NativeViewHandle | null>(null);
  const [fallback, setFallback] = useState(false);
  useLayoutEffect(() => {
    let mounted = true;
    let stop: (() => void) | undefined;
    const useTimedRotation = () => {
      if (!mounted) return;
      degraded(
        "C03_SPINNER_ANIMATION",
        "The SceneGraph spinner could not start; using timed rotation.",
      );
      setFallback(true);
    };
    // The first commit places the rotation target and its center point.
    void host.whenCommitted().then(() => {
      if (!mounted) return;
      try {
        if (view.current) stop = host.startSpinner?.(view.current, rotationDurationMs / 1000);
      } catch {
        useTimedRotation();
        return;
      }
      if (!stop) useTimedRotation();
    }, useTimedRotation);
    return () => {
      mounted = false;
      stop?.();
    };
  }, [host, extent]);
  if (fallback) return createElement(SpinnerRotation, { extent, animating: true }, children);
  return createElement(
    View,
    { ref: view, nativeID: id, style: { width: extent, height: extent } },
    children,
  );
}

export function ActivityIndicator({
  animating = true,
  hidesWhenStopped = true,
  color = "#999999",
  size = "small",
  style,
  ...props
}: ActivityIndicatorProps) {
  const host = useNativeHost();
  const requested = typeof size === "number" ? size : size === "large" ? 36 : 20;
  // React Native draws any size it is given. Roku's spinner is a rotated View
  // within (0, 512], so a size outside that is kept inside it.
  const extent = Number.isFinite(requested) ? Math.min(512, Math.max(1, requested)) : 20;
  if (extent !== requested)
    degraded(
      "C03_SPINNER_SIZE",
      `ActivityIndicator size ${String(requested)} is outside (0, 512]; the spinner is drawn at ${extent}.`,
    );
  return createElement(
    styleComponent(View),
    {
      ...props,
      style: [{ alignItems: "center", justifyContent: "center" }, style],
    },
    animating || !hidesWhenStopped
      ? createElement(
          animating && host.startSpinner ? NativeSpinnerRotation : SpinnerRotation,
          { extent, animating },
          ...Array.from({ length: 12 }, (_, index) => {
            const angle = (index * Math.PI) / 6,
              radius = extent * 0.34;
            return createElement(View, {
              key: index,
              style: {
                position: "absolute",
                width: extent / 12,
                height: extent / 4,
                left: extent / 2 + Math.sin(angle) * radius - extent / 24,
                top: extent / 2 - Math.cos(angle) * radius - extent / 8,
                backgroundColor: color,
                opacity: (index + 1) / 12,
                transform: [{ rotate: `${index * 30}deg` }],
              },
            });
          }),
        )
      : null,
  );
}
