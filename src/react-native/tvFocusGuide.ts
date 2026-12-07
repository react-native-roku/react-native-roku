import {
  createElement,
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { View, type NativeElementProps, type NativeRemotePressHandlers } from "./primitives";
import { useNativeHost } from "./nativeHostContext";
import { nativeViewFocusRequest, type NativeViewHandle } from "./nativeViewHandle";
import type { NativeFocusEvent } from "./focusEvents";
import type { FocusDirection } from "./root/nativeOverrides";

/** A destination: a mounted component's handle, a ref to one, or the number
 * `findNodeHandle` gave (what react-native-tvos documents and apps pass). */
type Destination =
  NativeViewHandle | { readonly current: NativeViewHandle | null } | number | null | undefined;

export interface TVFocusGuideViewProps extends NativeElementProps, NativeRemotePressHandlers {
  readonly children?: ReactNode;
  /** Where focus entering the guide goes; the first mounted, focusable one wins. */
  readonly enabled?: boolean;
  readonly destinations?: readonly Destination[];
  /** Focus entering the guide returns to the descendant that last had it. */
  readonly autoFocus?: boolean;
  readonly trapFocusUp?: boolean;
  readonly trapFocusDown?: boolean;
  readonly trapFocusLeft?: boolean;
  readonly trapFocusRight?: boolean;
  /** tvOS only; accepted and ignored. */
  readonly safePadding?: "vertical" | "horizontal" | "both" | null;
}

export interface TVFocusGuideViewHandle extends NativeViewHandle {
  setDestinations(destinations: readonly Destination[]): void;
}

const nativeIDOf = (
  destination: Destination,
  host: Parameters<typeof nativeViewFocusRequest>[1],
): string | undefined => {
  if (typeof destination === "number") return nativeViewFocusRequest(destination, host)?.id;
  if (!destination || typeof destination !== "object") return undefined;
  const handle =
    "current" in destination && !("nativeID" in destination)
      ? destination.current
      : (destination as NativeViewHandle);
  return handle?.nativeID ?? undefined;
};
const traps: Record<FocusDirection, keyof TVFocusGuideViewProps> = {
  up: "trapFocusUp",
  down: "trapFocusDown",
  left: "trapFocusLeft",
  right: "trapFocusRight",
};

/**
 * react-native-tvos's focus guide for Roku's JavaScript directional
 * navigation: focus moving into the guide's region goes to `destinations`, or
 * with `autoFocus` back to the descendant that last had it, and `trapFocus*`
 * keeps it from leaving in that direction. An empty guide with destinations
 * catches moves into its area. Explicit `nextFocus*` targets are not changed.
 */
export const TVFocusGuideView = forwardRef<TVFocusGuideViewHandle, TVFocusGuideViewProps>(
  (props, forwardedRef) => {
    const host = useNativeHost(),
      view = useRef<NativeViewHandle>(null),
      latest = useRef(props),
      assigned = useRef<readonly Destination[] | null>(null),
      lastFocused = useRef<string | undefined>(undefined);
    latest.current = props;
    // Created once, so a render does not hand the native view a new handler.
    const [trackFocus] = useState(() => (event: NativeFocusEvent) => {
      lastFocused.current = event.target.nativeID;
      return latest.current.onFocusCapture?.(event);
    });
    useLayoutEffect(() => {
      const id = view.current?.nativeID;
      if (!id || props.enabled === false || !host.registerFocusGuide) return;
      return host.registerFocusGuide(id, {
        destinations: () =>
          (assigned.current ?? latest.current.destinations ?? [])
            .map((destination) => nativeIDOf(destination, host))
            .filter((value): value is string => value !== undefined),
        get autoFocus() {
          return latest.current.autoFocus === true;
        },
        trapped: (direction) => latest.current[traps[direction]] === true,
        lastFocused: () => lastFocused.current,
      });
    }, [host, props.enabled]);
    useImperativeHandle(forwardedRef, () =>
      Object.assign(view.current!, {
        setDestinations(destinations: readonly Destination[]) {
          assigned.current = [...destinations];
          host.focusTopologyChanged?.();
        },
      }),
    );
    const {
      enabled,
      destinations: _destinations,
      autoFocus: _autoFocus,
      trapFocusUp: _up,
      trapFocusDown: _down,
      trapFocusLeft: _left,
      trapFocusRight: _right,
      safePadding: _padding,
      ...rest
    } = props;
    return createElement(View, {
      ...rest,
      ref: view,
      onFocusCapture: trackFocus,
      style: enabled === false ? [rest.style, { display: "none" }] : rest.style,
    });
  },
);
TVFocusGuideView.displayName = "TVFocusGuideView";
