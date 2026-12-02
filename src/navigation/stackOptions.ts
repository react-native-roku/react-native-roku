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
export function noteTransitionOptions(options: TransitionOptions): void {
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
    !["card", "push", "transparentModal", "containedTransparentModal"].includes(
      String(options.presentation),
    )
  )
    warnOnce(
      "stack-presentation",
      "RNR_NAVIGATION_OPTION",
      "The requested native presentation uses a full screen on Roku.",
    );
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
  if (typeof __DEV__ === "undefined" || !__DEV__) return View;
  return function RokuNativeStackView(props: StackViewProps) {
    for (const descriptor of Object.values(props.descriptors))
      noteTransitionOptions(descriptor.options);
    return createElement(View, props);
  };
}
