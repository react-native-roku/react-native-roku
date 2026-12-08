import { createElement, forwardRef } from "react";
import { warnOnce } from "../host/degrade";
import type { NativeViewHandle } from "./nativeViewHandle";
import { Pressable, View, type NativePressableProps } from "./primitives";
import type { NativeStyle } from "./styleSheet";

type PressEvent = Parameters<NonNullable<NativePressableProps["onPress"]>>[0];
type Color = string | number | null | undefined;

/** What `onChange` receives: the same shape as the upstream Switch event. */
export interface SwitchChangeEvent {
  readonly nativeEvent: {
    readonly target: number | undefined;
    readonly value: boolean;
    readonly timestamp: number;
  };
}

export interface SwitchProps extends Omit<
  NativePressableProps,
  "style" | "children" | "onPress" | "onLongPress" | "delayLongPress"
> {
  readonly children?: import("react").ReactNode;
  /** Deprecated RN names. Upstream derives native colors only from the modern props. */
  readonly onTintColor?: Color;
  readonly tintColor?: Color;
  readonly thumbTintColor?: Color;
  readonly removeClippedSubviews?: boolean;
  /** Whether the switch is on. The switch is controlled: it shows this value. */
  readonly value?: boolean | null;
  /** Called with the new value when the user presses Select. */
  readonly onValueChange?: ((value: boolean) => unknown) | null;
  /** Called with a change event before `onValueChange`. */
  readonly onChange?: ((event: SwitchChangeEvent) => unknown) | null;
  /** Track color for each value. */
  readonly trackColor?: { readonly false?: Color; readonly true?: Color } | null;
  readonly thumbColor?: Color;
  /** Used as the off-track color when `trackColor.false` is not set. */
  readonly ios_backgroundColor?: Color;
  /** Style of the wrapper around the track (margins, alignment). The track
   * itself is fixed at 64x32 with a 28x28 thumb. */
  readonly style?: NativeStyle;
}

const defaults = {
  trackOff: "#767577",
  trackOn: "#81b0ff",
  thumb: "#f4f3f4",
};
const trackWidth = 64,
  trackHeight = 32,
  thumbSize = 28,
  inset = (trackHeight - thumbSize) / 2;

const warnSwitchObserver = () =>
  warnOnce(
    "switch-observer",
    "C07_SWITCH_CALLBACK",
    "A Switch change callback failed. Other change notifications still run.",
  );

function notifySwitchObserver<Value>(
  callback: ((value: Value) => unknown) | null | undefined,
  value: Value,
): void {
  if (!callback) return;
  try {
    const result = callback(value);
    if (result != null && (typeof result === "object" || typeof result === "function"))
      void Promise.resolve(result).catch(warnSwitchObserver);
  } catch {
    warnSwitchObserver();
  }
}

/** A focusable on/off control. The ring is always laid out (transparent when
 * unfocused) so a focus move never shifts siblings. All surfaces are square:
 * rounded surfaces need an OS 16 effect capability that not every host has. */
export const Switch = forwardRef<NativeViewHandle, SwitchProps>((props, ref) => {
  const {
    value,
    onValueChange,
    onChange,
    trackColor,
    thumbColor,
    ios_backgroundColor,
    style,
    ...rest
  } = props;
  const on = value === true,
    disabled = props.disabled ?? props["aria-disabled"] ?? props.accessibilityState?.disabled,
    track = on
      ? (trackColor?.true ?? defaults.trackOn)
      : (trackColor?.false ?? ios_backgroundColor ?? defaults.trackOff);
  return createElement(
    Pressable,
    {
      ...rest,
      ref,
      disabled,
      accessibilityRole: props.accessibilityRole ?? "switch",
      accessibilityState: { ...props.accessibilityState, checked: on, disabled },
      onPress: (event: PressEvent) => {
        const next = !on;
        notifySwitchObserver(onChange, { nativeEvent: { ...event.nativeEvent, value: next } });
        notifySwitchObserver(onValueChange, next);
      },
      style: ({ focused }: { focused: boolean }) => [
        { alignSelf: "flex-start" },
        style,
        {
          borderWidth: 3,
          borderColor: focused && !disabled ? "white" : "transparent",
          opacity: disabled ? 0.5 : 1,
        },
      ],
    },
    createElement(
      View,
      {
        style: {
          width: trackWidth,
          height: trackHeight,
          backgroundColor: track,
          flexDirection: "row",
          justifyContent: on ? "flex-end" : "flex-start",
          alignItems: "center",
          paddingHorizontal: inset,
        },
      },
      createElement(View, {
        style: {
          width: thumbSize,
          height: thumbSize,
          backgroundColor: thumbColor ?? defaults.thumb,
        },
      }),
    ),
  );
});
Switch.displayName = "RokuSwitch";
