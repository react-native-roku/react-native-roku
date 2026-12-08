import {
  createElement,
  forwardRef,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { degraded } from "../host/degrade";
import { Image, type ImageSourcePropType } from "./image";
import { Pressable, View, type NativeElementProps } from "./primitives";
import { useNativeHost } from "./nativeHostContext";
import { findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { TVFocusGuideView } from "./tvFocusGuide";

export interface SliderRef {
  updateValue(value: number): void;
}

type MarkerProps = {
  stepMarked: boolean;
  currentValue: number;
  index: number;
  min: number;
  max: number;
};

export interface SliderProps extends Omit<NativeElementProps, "children"> {
  readonly minimumValue?: number;
  readonly maximumValue?: number;
  readonly lowerLimit?: number;
  readonly upperLimit?: number;
  readonly value?: number;
  readonly step?: number;
  readonly disabled?: boolean;
  readonly inverted?: boolean;
  readonly vertical?: boolean;
  readonly hasTVPreferredFocus?: boolean;
  readonly minimumTrackTintColor?: string;
  readonly maximumTrackTintColor?: string;
  readonly thumbTintColor?: string;
  readonly thumbSize?: number;
  readonly thumbImage?: ImageSourcePropType;
  readonly trackImage?: ImageSourcePropType;
  readonly minimumTrackImage?: ImageSourcePropType;
  readonly maximumTrackImage?: ImageSourcePropType;
  readonly tapToSeek?: boolean;
  readonly StepMarker?: ComponentType<MarkerProps>;
  readonly renderStepNumber?: boolean;
  readonly accessibilityUnits?: string;
  readonly accessibilityIncrements?: readonly string[];
  readonly onSlidingStart?: (value: number) => void;
  readonly onValueChange?: (value: number) => void;
  readonly onSlidingComplete?: (value: number) => void;
}

const finite = (value: number | undefined, fallback: number) =>
  value != null && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const Slider = forwardRef<SliderRef, SliderProps>((props, ref) => {
  const {
    minimumValue,
    maximumValue,
    lowerLimit,
    upperLimit,
    value,
    step,
    disabled,
    inverted,
    vertical,
    thumbSize,
    thumbTintColor,
    thumbImage,
    trackImage,
    minimumTrackImage,
    maximumTrackImage,
    minimumTrackTintColor,
    maximumTrackTintColor,
    tapToSeek,
    StepMarker,
    renderStepNumber,
    accessibilityUnits,
    accessibilityIncrements,
    accessible,
    accessibilityValue,
    accessibilityState,
    style,
    onSlidingStart,
    onSlidingComplete,
    onValueChange,
    onBlur,
    ...viewProps
  } = props;
  const min = finite(minimumValue, 0);
  const max = Math.max(min, finite(maximumValue, 1));
  const low = clamp(finite(lowerLimit, min), min, max);
  const high = clamp(finite(upperLimit, max), low, max);
  const tick = finite(step, 0) > 0 ? Math.min(step!, max - min) : (max - min) / 20;
  const host = useNativeHost();
  const view = useRef<NativeViewHandle>(null);
  const nativeValue = useRef(clamp(finite(value, 0), low, high));
  const sourceValue = useRef(value);
  const adjusting = useRef(false);
  const [shownValue, showValue] = useState(nativeValue.current);
  const [editing, showEditing] = useState(false);

  function write(next: number): void {
    const bounded = clamp(finite(next, nativeValue.current), low, high);
    nativeValue.current = bounded;
    showValue(bounded);
  }

  function edit(active: boolean): void {
    if (adjusting.current === active) return;
    adjusting.current = active;
    showEditing(active);
    (active ? onSlidingStart : onSlidingComplete)?.(nativeValue.current);
  }

  function remote(direction: number): void {
    if (!tick) return;
    const current = nativeValue.current;
    const index = (current - min) / tick;
    const nextIndex = direction > 0 ? Math.floor(index + 1e-9) + 1 : Math.ceil(index - 1e-9) - 1;
    write(min + nextIndex * tick);
    if (current !== nativeValue.current) onValueChange?.(nativeValue.current);
  }

  const latest = useRef({ edit, remote, disabled, inverted, vertical });
  useInsertionEffect(() => {
    latest.current = { edit, remote, disabled, inverted, vertical };
  });
  useImperativeHandle(ref, () => ({ updateValue: write }), [low, high]);
  useLayoutEffect(() => {
    const changed = !Object.is(sourceValue.current, value);
    sourceValue.current = value;
    write(changed ? finite(value, 0) : nativeValue.current);
  }, [value, low, high]);
  useLayoutEffect(() => {
    if (disabled) latest.current.edit(false);
  }, [disabled]);
  useLayoutEffect(() => {
    host.focusTopologyChanged?.();
  }, [host, editing, vertical]);
  useLayoutEffect(
    () =>
      host.input?.subscribe((event) => {
        const control = latest.current;
        if (!adjusting.current || control.disabled) return;
        if (event.eventType === "cancel") {
          control.edit(false);
          return;
        }
        const tag = findNodeHandle(view.current);
        if (tag == null || event.tag !== tag || event.eventKeyAction !== 0) return;
        if (event.eventType === "back") {
          control.edit(false);
          return true;
        }
        const increase = control.vertical ? "up" : "right";
        const decrease = control.vertical ? "down" : "left";
        if (event.eventType !== increase && event.eventType !== decrease) return;
        control.remote((event.eventType === increase ? 1 : -1) * (control.inverted ? -1 : 1));
        return true;
      }),
    [host],
  );

  if (tapToSeek || StepMarker || renderStepNumber || minimumTrackImage || maximumTrackImage)
    degraded(
      "C32_PLATFORM_API",
      "The Roku slider uses remote input and a single track. Tap-to-seek, separate track images and step markers are ignored.",
      "slider.track",
    );
  const span = max - min;
  const fraction = span ? (clamp(shownValue, low, high) - min) / span : 0;
  const offset = (inverted ? 1 - fraction : fraction) * 100;
  const size = clamp(finite(thumbSize, 14), 2, 128);
  const fill = `${fraction * 100}%` as const;
  const position = `${vertical ? 100 - offset : offset}%` as const;
  const trackSize = vertical ? { width: 4, height: "100%" } : { width: "100%", height: 4 };
  const trackBounds = vertical
    ? { top: size / 2, bottom: size / 2, left: "50%" as const, width: 4 }
    : { left: size / 2, right: size / 2, top: "50%" as const, height: 4 };
  const thumbPosition = vertical
    ? { top: position, left: 2 - size / 2, marginTop: -size / 2 }
    : { left: position, top: 2 - size / 2, marginLeft: -size / 2 };
  const progress = vertical
    ? { height: fill, width: 4, ...(inverted ? { top: 0 } : { bottom: 0 }) }
    : { width: fill, height: 4, ...(inverted ? { right: 0 } : { left: 0 }) };
  const track = createElement(
    View,
    { pointerEvents: "none", style: { position: "absolute", ...trackBounds } },
    trackImage
      ? createElement(Image, { source: trackImage, resizeMode: "stretch", style: trackSize })
      : createElement(View, {
          style: { ...trackSize, backgroundColor: maximumTrackTintColor ?? "#585858" },
        }),
    createElement(View, {
      style: {
        position: "absolute",
        ...progress,
        backgroundColor: minimumTrackTintColor ?? "#4c98f7",
      },
    }),
    createElement(
      View,
      {
        style: {
          position: "absolute",
          ...thumbPosition,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: thumbTintColor ?? "#ffffff",
        },
      },
      thumbImage ? createElement(Image, { source: thumbImage, width: size, height: size }) : null,
    ),
  );
  const count = accessibilityIncrements?.length ?? 0;
  const labelIndex = tick && fraction ? Math.round((shownValue - min) / tick) : 0;
  const label =
    labelIndex >= 0 && labelIndex < count ? accessibilityIncrements?.[labelIndex] : undefined;
  const nativeProps: NativeElementProps = {
    ...viewProps,
    ...(!vertical && editing && { nextFocusLeft: null, nextFocusRight: null }),
    ...(vertical && editing && { nextFocusUp: null, nextFocusDown: null }),
    accessible: accessible ?? true,
    accessibilityRole: viewProps.accessibilityRole ?? "adjustable",
    accessibilityState: { ...accessibilityState, disabled: Boolean(disabled) },
    accessibilityValue: {
      min,
      max,
      now: clamp(shownValue, low, high),
      ...(label !== undefined && {
        text: accessibilityUnits ? `${label} ${accessibilityUnits}` : label,
      }),
      ...accessibilityValue,
    },
    onBlur(event) {
      edit(false);
      onBlur?.(event);
    },
  };
  const control = host.input
    ? createElement(
        Pressable,
        {
          ...nativeProps,
          ref: view,
          disabled,
          onPress: () => edit(!adjusting.current),
          style: ({ focused }) => ({
            flex: 1,
            backgroundColor: editing ? "#19518b" : focused ? "#30343a" : "transparent",
          }),
        },
        track,
      )
    : createElement(View, { ...nativeProps, style: { flex: 1 } }, track);
  return createElement(
    TVFocusGuideView,
    {
      style: [vertical ? { width: 36, height: 160 } : { width: 160, height: 36 }, style],
      trapFocusLeft: editing && !vertical,
      trapFocusRight: editing && !vertical,
      trapFocusUp: editing && vertical,
      trapFocusDown: editing && vertical,
    },
    control,
  );
});

Slider.displayName = "RokuSlider";
export default Slider;
