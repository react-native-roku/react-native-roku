import { createElement, type ComponentType } from "react";
import { warnOnce } from "../host/degrade";

declare const __DEV__: boolean;

export interface TransitionOptions {
  readonly gestureEnabled?: unknown;
  readonly fullScreenGestureEnabled?: unknown;
  readonly animation?: unknown;
  readonly presentation?: unknown;
}

/** Describe the concrete TV fallback once for each explicit option. */
export function noteTransitionOptions(options: TransitionOptions, nativeStack = false): void {
  if (typeof __DEV__ === "undefined" || !__DEV__) return;
  for (const key of ["gestureEnabled", "fullScreenGestureEnabled"] as const)
    if (options[key] === true)
      warnOnce(
        key,
        "RNR_NAVIGATION_OPTION",
        `${key} enables a touch gesture. Use the remote Back key on Roku.`,
      );
  if (options.animation != null && options.animation !== "none")
    warnOnce(
      "stack-animation",
      "RNR_NAVIGATION_OPTION",
      "The requested navigation animation changes screens immediately on Roku.",
    );
  if (
    options.presentation != null &&
    options.presentation !== "card" &&
    options.presentation !== "push" &&
    (nativeStack || !isTransparentPresentation(options.presentation))
  )
    warnOnce(
      "stack-presentation",
      "RNR_NAVIGATION_OPTION",
      "The requested native presentation uses a full screen on Roku.",
    );
}

export function isTransparentPresentation(presentation: unknown): boolean {
  return presentation === "transparentModal" || presentation === "containedTransparentModal";
}

type StackViewProps = {
  readonly descriptors: Record<string, { readonly options: TransitionOptions }>;
};
type StackView = ComponentType<StackViewProps>;

/** React Navigation 6 exports its view as default. Version 7 exports a named view. */
export function reviewedNativeStackView(views: {
  NativeStackView?: StackView;
  default?: StackView;
}) {
  const View = (views.NativeStackView ?? views.default)!;
  return function RokuNativeStackView(props: StackViewProps) {
    let descriptors = props.descriptors;
    for (const [key, descriptor] of Object.entries(props.descriptors)) {
      noteTransitionOptions(descriptor.options, true);
      // The portable view paints a transparent background without isolating remote
      // focus. An opaque card keeps its covered controls mounted and ineligible.
      if (isTransparentPresentation(descriptor.options.presentation)) {
        if (descriptors === props.descriptors) descriptors = { ...descriptors };
        descriptors[key] = {
          ...descriptor,
          options: { ...descriptor.options, presentation: "card" },
        };
      }
    }
    return createElement(
      View,
      descriptors === props.descriptors ? props : { ...props, descriptors },
    );
  };
}
