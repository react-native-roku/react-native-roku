import { degraded } from "../host/degrade";
import type { NativeViewHandle } from "./nativeViewHandle";
import { createElement, useLayoutEffect, type ReactNode, type Ref } from "react";
import { View, type NativeElementProps, type NativeRemotePressHandlers } from "./primitives";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "../animation/reanimated";
import type { MutableValue } from "../animation/sharedValue";
import { styleComponent } from "./styleInterop";
export interface ActivityIndicatorProps extends NativeElementProps, NativeRemotePressHandlers {
  readonly ref?: Ref<NativeViewHandle>;
  readonly animating?: boolean;
  readonly hidesWhenStopped?: boolean;
  readonly color?: string;
  readonly size?: "small" | "large" | number;
}

function SpinnerRotation({
  extent,
  phase,
  children,
}: {
  readonly extent: number;
  readonly phase: MutableValue<number>;
  readonly children?: ReactNode;
}) {
  // Only the rotating view subscribes to frame updates. The bars keep their
  // React elements until the indicator's props change.
  const rotation = useAnimatedStyle(() => ({
    width: extent,
    height: extent,
    transform: [{ rotate: `${phase.value}deg` }],
  }));
  return createElement(Animated.View, { style: rotation }, children);
}

/** Timed JS spinner with one owned animation; no decoder or native-thread progress claim. */
export function ActivityIndicator({
  animating = true,
  hidesWhenStopped = true,
  color = "#999999",
  size = "small",
  style,
  ...props
}: ActivityIndicatorProps) {
  const requested = typeof size === "number" ? size : size === "large" ? 36 : 20;
  // React Native draws any size it is given. Roku's spinner is a rotated View
  // within (0, 512], so a size outside that is kept inside it.
  const extent = Number.isFinite(requested) ? Math.min(512, Math.max(1, requested)) : 20;
  if (extent !== requested)
    degraded(
      "C03_SPINNER_SIZE",
      `ActivityIndicator size ${String(requested)} is outside (0, 512]; the spinner is drawn at ${extent}.`,
    );
  const phase = useSharedValue(0);
  useLayoutEffect(() => {
    if (animating)
      phase.value = withRepeat(withTiming(360, { duration: 900, easing: Easing.linear }), -1);
    else phase.value = 0;
    return () => phase.cancel();
  }, [animating, phase]);
  return createElement(
    styleComponent(View),
    {
      ...props,
      style: [{ alignItems: "center", justifyContent: "center" }, style],
    },
    animating || !hidesWhenStopped
      ? createElement(
          SpinnerRotation,
          { extent, phase },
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
