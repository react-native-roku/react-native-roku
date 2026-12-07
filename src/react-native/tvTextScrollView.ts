import { createElement, forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { TVEvent } from "./NativeInput";
import type { NativeFocusEvent } from "./focusEvents";
import { useNativeHost } from "./nativeHostContext";
import { Pressable, type NativePressableProps } from "./primitives";
import {
  ScrollView,
  type ScrollEvent,
  type ScrollViewHandle,
  type ScrollViewProps,
} from "./scrollView";

interface TVTextScrollFocusEvent<Type extends "focus" | "blur"> {
  readonly eventType: Type;
  readonly tag: number | undefined;
  readonly target: number | undefined;
  readonly eventKeyAction: -1;
}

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
  /** react-native-tvos forces this scroller to be selectable and keeps every child mounted. */
  readonly isTVSelectable?: boolean;
  readonly removeClippedSubviews?: boolean;
  /** The plain Roku scroll view keeps the current offset as content changes. */
  readonly maintainVisibleContentPosition?: {
    readonly minIndexForVisible: number;
    readonly autoscrollToTopThreshold?: number;
  };
  /** Native scroll animation completion is not exposed by the Roku scroll port. */
  readonly onScrollAnimationEnd?: () => void;
  readonly onPressIn?: NativePressableProps["onPressIn"];
  readonly onPressOut?: NativePressableProps["onPressOut"];
  readonly onFocus?: (event: TVTextScrollFocusEvent<"focus">) => void;
  readonly onBlur?: (event: TVTextScrollFocusEvent<"blur">) => void;
}

// The outer Pressable is the remote target. Accessibility, identity and its
// events describe that target. Scrolling and content sizing belong to the inner ScrollView.
const focusProps = new Set([
  "hasTVPreferredFocus",
  "onFocus",
  "onBlur",
  "onFocusCapture",
  "onBlurCapture",
  "onPressIn",
  "onPressOut",
  "onLayout",
  "pointerEvents",
  "role",
  "style",
  "nativeID",
  "testID",
  "focusable",
  "nextFocusUp",
  "nextFocusDown",
  "nextFocusLeft",
  "nextFocusRight",
  "accessible",
  "importantForAccessibility",
]);
const pagingProps = new Set(["scrollDuration", "pageSize", "snapToStart", "snapToEnd"]);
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
    for (const [name, value] of Object.entries(props)) {
      if (focusProps.has(name) || name.startsWith("accessibility") || name.startsWith("aria-"))
        own[name] = value;
      else if (!pagingProps.has(name)) forwarded[name] = value;
    }
    return createElement(
      Pressable,
      {
        ...own,
        onFocus(event: NativeFocusEvent) {
          if (event.target !== event.currentTarget) return;
          focused.current = true;
          const tag = event.nativeEvent.target;
          return latest.current.onFocus?.({
            eventType: "focus",
            tag,
            target: tag,
            eventKeyAction: -1,
          });
        },
        onBlur(event: NativeFocusEvent) {
          if (event.target !== event.currentTarget) return;
          focused.current = false;
          const tag = event.nativeEvent.target;
          return latest.current.onBlur?.({
            eventType: "blur",
            tag,
            target: tag,
            eventKeyAction: -1,
          });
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
          return (forwarded.onScroll as ((event: ScrollEvent) => void) | undefined)?.(event);
        },
      }),
    );
  },
);
TVTextScrollView.displayName = "TVTextScrollView";
