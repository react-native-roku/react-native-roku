import { createElement, forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { TVEvent } from "./NativeInput";
import type { NativeFocusEvent } from "./focusEvents";
import { useNativeHost } from "./nativeHostContext";
import { Pressable } from "./primitives";
import {
  ScrollView,
  type ScrollEvent,
  type ScrollViewHandle,
  type ScrollViewProps,
} from "./scrollView";

export interface TVTextScrollViewProps extends Omit<ScrollViewProps, "onFocus" | "onBlur"> {
  /** Accepted and ignored: a page scrolls with the ScrollView's own short animation. */
  readonly scrollDuration?: number;
  /** How far one press scrolls; half the visible length when absent. */
  readonly pageSize?: number;
  /** Accepted; the scroller always reaches the start before focus leaves it. */
  readonly snapToStart?: boolean;
  /** Accepted; the scroller always reaches the end before focus leaves it. */
  readonly snapToEnd?: boolean;
  readonly hasTVPreferredFocus?: boolean;
  readonly onFocus?: (event: { readonly eventType: "focus"; readonly target: unknown }) => void;
  readonly onBlur?: (event: { readonly eventType: "blur"; readonly target: unknown }) => void;
}

const ownProps = [
  "scrollDuration",
  "pageSize",
  "snapToStart",
  "snapToEnd",
  "hasTVPreferredFocus",
  "onFocus",
  "onBlur",
  "style",
  "nativeID",
  "testID",
  "focusable",
  "nextFocusUp",
  "nextFocusDown",
  "nextFocusLeft",
  "nextFocusRight",
  "accessible",
  "accessibilityLabel",
  "accessibilityRole",
] as const;

/**
 * react-native-tvos's scroller for text. It is one focus target; while it has
 * focus the D-pad scrolls it a page at a time (Up and Down, or Left and Right
 * when `horizontal`) and consumes those keys, and at either end the key is
 * left to the focus engine so focus moves on. Selecting does nothing. The
 * animation duration (`scrollDuration`) and the snap flags are not used.
 */
export const TVTextScrollView = forwardRef<ScrollViewHandle, TVTextScrollViewProps>(
  (props, forwardedRef) => {
    const host = useNativeHost(),
      scroll = useRef<ScrollViewHandle>(null),
      latest = useRef(props),
      focused = useRef(false),
      // Where the last page scroll is headed, so held keys do not wait for a render.
      target = useRef(0),
      extents = useRef<{ content: number; viewport: number } | null>(null);
    latest.current = props;
    useImperativeHandle(
      forwardedRef,
      () =>
        new Proxy({} as ScrollViewHandle, {
          get(_object, name) {
            const handle = scroll.current as unknown as Record<string | symbol, unknown>;
            const value = handle?.[name];
            if (name === "scrollTo")
              return (options?: { x?: number; y?: number } | number, y?: number) => {
                const next =
                  typeof options === "number"
                    ? options
                    : latest.current.horizontal
                      ? options?.x
                      : (options?.y ?? y);
                if (typeof next === "number") target.current = next;
                return scroll.current?.scrollTo(options as never, y);
              };
            return typeof value === "function" ? value.bind(handle) : value;
          },
        }),
      [],
    );
    useEffect(() => {
      const input = host.input;
      if (!input) return;
      return input.subscribe((event: TVEvent) => {
        const settings = latest.current,
          horizontal = settings.horizontal === true,
          size = extents.current;
        if (!focused.current || settings.scrollEnabled === false || event.eventKeyAction !== 0)
          return false;
        const forward = horizontal ? "right" : "down",
          backward = horizontal ? "left" : "up";
        if (event.eventType !== forward && event.eventType !== backward) return false;
        if (!size) return false;
        const range = Math.max(0, size.content - size.viewport),
          page = settings.pageSize && settings.pageSize > 0 ? settings.pageSize : size.viewport / 2,
          current = Math.min(range, Math.max(0, target.current)),
          next =
            event.eventType === forward
              ? Math.min(range, current + page)
              : Math.max(0, current - page);
        // At the end the key is not ours: focus moves on.
        if (next === current) return false;
        target.current = next;
        scroll.current?.scrollTo({ [horizontal ? "x" : "y"]: next, animated: true });
        return true;
      });
    }, [host]);
    const forwarded: Record<string, unknown> = {};
    const own: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(props))
      (ownProps.includes(name as (typeof ownProps)[number]) ? own : forwarded)[name] = value;
    return createElement(
      Pressable,
      {
        style: own.style as never,
        nativeID: own.nativeID as string | undefined,
        testID: own.testID as string | undefined,
        focusable: own.focusable as boolean | undefined,
        hasTVPreferredFocus: own.hasTVPreferredFocus as boolean | undefined,
        nextFocusUp: own.nextFocusUp as number | undefined,
        nextFocusDown: own.nextFocusDown as number | undefined,
        nextFocusLeft: own.nextFocusLeft as number | undefined,
        nextFocusRight: own.nextFocusRight as number | undefined,
        accessible: own.accessible as boolean | undefined,
        accessibilityLabel: own.accessibilityLabel as string | undefined,
        accessibilityRole: own.accessibilityRole as string | undefined,
        onFocus(event: NativeFocusEvent) {
          focused.current = true;
          latest.current.onFocus?.({ eventType: "focus", target: event.target });
        },
        onBlur(event: NativeFocusEvent) {
          focused.current = false;
          latest.current.onBlur?.({ eventType: "blur", target: event.target });
        },
      },
      createElement(ScrollView, {
        ...(forwarded as ScrollViewProps),
        ref: scroll,
        style: { flex: 1 },
        onScroll(event: ScrollEvent) {
          const { contentSize, layoutMeasurement } = event.nativeEvent;
          extents.current = latest.current.horizontal
            ? { content: contentSize.width, viewport: layoutMeasurement.width }
            : { content: contentSize.height, viewport: layoutMeasurement.height };
          (forwarded.onScroll as ((event: ScrollEvent) => void) | undefined)?.(event);
        },
      }),
    );
  },
);
TVTextScrollView.displayName = "TVTextScrollView";
