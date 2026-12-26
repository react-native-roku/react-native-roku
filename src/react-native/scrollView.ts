import {
  createContext,
  createElement,
  forwardRef,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { makeMutable, type MutableValue } from "../animation/sharedValue";
import {
  ScrollViewLayer,
  View,
  type NativeElementProps,
  type NativeRemotePressHandlers,
} from "./primitives";
import { useNativeHost, type TVFocusScrollTarget } from "./nativeHostContext";
import { clampScroll, focusScrollBounds, type FocusScrollProps } from "./focusScrollGeometry";
import { coveredCollectionLayouts, type FocusScrollSource } from "./nativeLayout";
import { findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { degraded, warnOnce } from "../host/degrade";
import { warnIgnoredProps } from "./ignoredProps";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { ScrollLayerOffset } from "./root/scrollPresentation";
import { flattenStyle, type NativeStyle } from "./styleSheet";
import type { NativeFocusEvent } from "./focusEvents";
declare const __RNR_EXPERIMENT_DIRECT_COMMIT__: boolean;
declare const __DEV__: boolean;

export interface ScrollEvent {
  readonly nativeEvent: {
    readonly contentOffset: { x: number; y: number };
    readonly contentSize: { width: number; height: number };
    readonly layoutMeasurement: { width: number; height: number };
  };
}
export interface ScrollViewProps
  extends NativeElementProps, NativeRemotePressHandlers, FocusScrollProps {
  readonly children?: ReactNode;
  readonly horizontal?: boolean;
  /** Accepted and ignored: there is no pull to refresh on a TV. */
  readonly refreshControl?: ReactNode;
  readonly contentContainerStyle?: NativeStyle;
  readonly onContentSizeChange?: (width: number, height: number) => void;
  readonly onScroll?: (event: ScrollEvent) => void;
  readonly scrollEventThrottle?: number;
  readonly showsVerticalScrollIndicator?: boolean;
  readonly showsHorizontalScrollIndicator?: boolean;
  readonly scrollEnabled?: boolean;
  /**
   * Experimental. The content offset the application scrolls to when a
   * descendant gains focus, or `undefined` to leave the scroll to the ordinary
   * rule (the smallest move that shows the descendant). The extents are along
   * the scroll axis; `start` and `size` are the descendant's layout extent
   * measured from the top left corner of the content, without its focus scale.
   * With the render-thread focus engine the plan is also asked, for each
   * descendant the render thread can move focus to, ahead of the key, and the
   * content is translated to its answer in the same transaction as the focus
   * move. The answer is not limited to the scrollable range there; JavaScript
   * limits it when it catches up.
   */
  readonly tvFocusScrollPlan?: (target: TVFocusScrollTarget) => number | undefined;
}
const warnScrollObserver = () =>
  warnOnce(
    "scroll-observer",
    "C05_SCROLL_CALLBACK",
    "A scroll callback failed. Scroll state and later layout notifications continue.",
  );

/** Reports an offset that names no place in the content, and scrolls to the start. */
function warnScrollOffset() {
  degraded(
    "C05_SCROLL_OFFSET",
    "A negative or nonnumeric offset scrolls to the start of that axis.",
  );
  return 0;
}

const warnRetiredScroll = () =>
  degraded(
    "RETIRED_VIEW",
    "Ignoring a scroll command after the ScrollView was replaced or unmounted.",
    "retired-scroll",
  );

export function notifyScrollObserver<Args extends unknown[]>(
  callback: ((...args: Args) => void) | undefined,
  ...args: Args
): void {
  if (!callback) return;
  try {
    const result: unknown = callback(...args);
    if (result != null && (typeof result === "object" || typeof result === "function"))
      void Promise.resolve(result).catch(warnScrollObserver);
  } catch {
    warnScrollObserver();
  }
}

export interface ScrollViewHandle extends NativeViewHandle {
  scrollTo(
    options?: { x?: number; y?: number; animated?: boolean } | number,
    y?: number,
    animated?: boolean,
  ): void;
  scrollToEnd(options?: { animated?: boolean }): void;
  getScrollResponder(): ScrollViewHandle;
  getScrollableNode(): number | null;
  flashScrollIndicators(): void;
}
/** A mounted scroll view, also returned by the list ref methods. */
export type ScrollViewInstance = ScrollViewHandle;
interface ScrollOffsets {
  readonly x: MutableValue<number>;
  readonly y: MutableValue<number>;
  /** The mounted view these offsets are registered for. */
  owner?: object;
  /** The view mounted now. It differs from `owner` after a nativeID change
   * without a ref, when React creates no handle that could replace the owner. */
  readonly outer: { readonly current: object | null };
  onFocusScroll?: (offset: number) => void;
  observers?: Set<() => void>;
  readonly readExtents: () => { viewport: number; content: number } | undefined;
}
const scrollOffsets = new WeakMap<object, ScrollOffsets>();

/** Forget the view that left, and stop the observers that watched it. */
function releaseScrollOwner(offsets: ScrollOffsets) {
  if (!offsets.owner) return;
  scrollOffsets.delete(offsets.owner);
  offsets.owner = undefined;
  if (offsets.observers) for (const release of offsets.observers) release();
}

/** Reads the committed paging dimensions even if the scroll offset stayed fixed. */
export function readScrollViewExtents(target: ScrollViewHandle | null) {
  const offsets = target ? scrollOffsets.get(target) : undefined;
  return offsets && offsets.outer.current === target ? offsets.readExtents() : undefined;
}

/** Internal list window update for focus-driven scrolls in the current turn. */
export function bindFocusScrollOffset(
  target: ScrollViewHandle,
  listener: (offset: number) => void,
) {
  const offsets = scrollOffsets.get(target);
  if (!offsets || offsets.outer.current !== target) return undefined;
  offsets.onFocusScroll = listener;
  return offsets;
}

/** Watch the offsets the scroll owner already publishes, independent of app event callbacks. */
export function observeScrollOffset(target: unknown, listener: (offset: number) => void) {
  const offsets = target && typeof target === "object" ? scrollOffsets.get(target) : undefined;
  if (!offsets || offsets.outer.current !== target) return undefined;
  const observers = (offsets.observers ??= new Set());
  const update = () => {
    // Shared values may already have copied the listeners for this update.
    if (!observers.has(release)) return;
    if (offsets.outer.current !== target) return release();
    notifyScrollObserver(listener, offsets.x.get() || offsets.y.get());
  };
  const releaseX = offsets.x.subscribe(update);
  const releaseY = offsets.y.subscribe(update);
  const release = () => {
    observers.delete(release);
    releaseX();
    releaseY();
  };
  observers.add(release);
  update();
  return release;
}
const geometry = (event: unknown) =>
  (
    event as {
      nativeEvent: {
        layout: { x: number; y: number; width: number; height: number };
      };
    }
  ).nativeEvent.layout;
const ScrollAxis = createContext<Readonly<{ horizontal: boolean }> | null>(null);
const axes = {
  vertical: Object.freeze({ horizontal: false }),
  horizontal: Object.freeze({ horizontal: true }),
};
const ScrollViewComponent = forwardRef<ScrollViewHandle, ScrollViewProps>(
  (allProps, forwardedRef) => {
    if (typeof __DEV__ !== "undefined" && __DEV__) warnIgnoredProps("ScrollView", allProps);
    const {
      tvFocusScrollPlan,
      contentInset,
      snapToAlignment,
      snapToInterval,
      snapToOffsets,
      refreshControl: _refreshControl,
      ...props
    } = allProps;
    const host = useNativeHost(),
      outer = useRef<NativeViewHandle>(null),
      latest = useRef(allProps);
    const viewport = useRef<{ width: number; height: number } | null>(null),
      content = useRef<{ width: number; height: number } | null>(null);
    // A list binds its focus listener once, even if its nativeID later changes.
    const offsets = useMemo<ScrollOffsets>(
      () => ({
        x: makeMutable(0),
        y: makeMutable(0),
        outer,
        readExtents: () => {
          const axis = latest.current.horizontal ? "width" : "height";
          const frame = viewport.current;
          const extent = content.current;
          if (frame && extent) return { viewport: frame[axis], content: extent[axis] };
        },
      }),
      [],
    );
    const { x, y } = offsets;
    const offsetX = useSyncExternalStore(x.subscribe, x.get),
      offsetY = useSyncExternalStore(y.subscribe, y.get);
    const pending = useRef<{
      x?: number;
      y?: number;
      animated?: boolean;
    } | null>(null);
    // The layers the latest render translated, for writing a new offset's
    // translation before that offset renders.
    const contentLayer = useRef<NativeViewHandle>(null),
      verticalLayer = useRef<NativeViewHandle>(null),
      horizontalLayer = useRef<NativeViewHandle>(null),
      scrollLayers = useRef<(x: number, y: number) => ScrollLayerOffset[] | undefined>(
        () => undefined,
      );
    const generation = useRef(0),
      live = useRef(true),
      [indicator, setIndicator] = useState(false),
      indicatorTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const flash = () => {
      const frame = viewport.current,
        extent = content.current;
      if (
        !frame ||
        !extent ||
        !(
          (extent.height > frame.height && latest.current.showsVerticalScrollIndicator !== false) ||
          (extent.width > frame.width && latest.current.showsHorizontalScrollIndicator !== false)
        )
      )
        return;
      setIndicator(true);
      clearTimeout(indicatorTimer.current);
      indicatorTimer.current = setTimeout(() => {
        if (live.current) host.runSync(() => setIndicator(false));
      }, 800);
    };
    const horizontalAxis = props.horizontal === true;
    const dimension = horizontalAxis ? "width" : "height";
    // An app that intercepts the scroller's focus event can place it itself.
    const customFocus = !!(props.onFocusCapture || props.onFocus);
    const before = horizontalAxis ? contentInset?.left : contentInset?.top;
    const after = horizontalAxis ? contentInset?.right : contentInset?.bottom;
    const focusScroll = useMemo<FocusScrollSource | undefined>(() => {
      if (props.scrollEnabled === false || (!tvFocusScrollPlan && customFocus)) return undefined;
      const settings = {
        contentInset: horizontalAxis
          ? { left: before, right: after }
          : { top: before, bottom: after },
        snapToAlignment,
        snapToInterval,
        snapToOffsets,
      };
      const snaps =
        (typeof snapToInterval === "number" &&
          Number.isFinite(snapToInterval) &&
          snapToInterval > 0) ||
        (Array.isArray(snapToOffsets) && snapToOffsets.some(Number.isFinite));
      return {
        horizontal: horizontalAxis,
        inferred: tvFocusScrollPlan ? false : snaps ? "snap" : "visibility",
        plan: tvFocusScrollPlan ?? ((target) => focusScrollBounds(target, settings)),
        extents() {
          const frame = viewport.current,
            extent = content.current;
          if (frame && extent) return { viewport: frame[dimension], content: extent[dimension] };
        },
      };
    }, [
      props.scrollEnabled,
      tvFocusScrollPlan,
      customFocus,
      horizontalAxis,
      before,
      after,
      snapToAlignment,
      snapToInterval,
      snapToOffsets,
    ]);
    // Scroll commands so far, and the count when the current focus event began.
    const scrolls = useRef(0),
      focusStart = useRef(-1),
      offsetAtFocusStart = useRef(0),
      revealing = useRef<(event: NativeFocusEvent) => void>(() => undefined);
    // Created once, so a render does not hand the native view new handlers.
    const focusHandlers = useMemo(
      () => ({
        onFocus(event: NativeFocusEvent) {
          notifyScrollObserver(latest.current.onFocus, event);
          revealing.current(event);
        },
        onFocusCapture(event: NativeFocusEvent) {
          focusStart.current = scrolls.current;
          offsetAtFocusStart.current = latest.current.horizontal ? x.get() : y.get();
          notifyScrollObserver(latest.current.onFocusCapture, event);
        },
      }),
      [],
    );
    const apply = (
      options: { x?: number; y?: number; animated?: boolean },
      present = true,
      fromFocus = false,
    ) => {
      scrolls.current++;
      // React Native scrolls to the nearest valid offset, so a negative or
      // missing number goes to the start. Offsets past the end are clamped below.
      let { x: toX, y: toY } = options;
      if (toX != null && !(typeof toX === "number" && toX >= 0)) toX = warnScrollOffset();
      if (toY != null && !(typeof toY === "number" && toY >= 0)) toY = warnScrollOffset();
      options = { x: toX, y: toY, animated: options.animated };
      pending.current = options;
      if (!viewport.current || !content.current) return;
      const nextX = Math.min(
          options.x ?? x.get(),
          Math.max(0, content.current.width - viewport.current.width),
        ),
        nextY = Math.min(
          options.y ?? y.get(),
          Math.max(0, content.current.height - viewport.current.height),
        );
      pending.current = null;
      host.runSync(() => {
        if (options.animated) {
          const timing = {
            kind: "timing" as const,
            duration: 220,
            easing: (value: number) => 1 - (1 - value) ** 3,
          };
          x.value = { ...timing, to: nextX };
          y.value = { ...timing, to: nextY };
        } else {
          // The native translation does not need to wait for React to render
          // the offset. When the committed layout cannot resolve it, or the
          // content is being resized, React's commit writes it as before.
          if (present) {
            const layers = scrollLayers.current(nextX, nextY);
            if (layers) host.presentScroll(layers);
          }
          RNR_DIRECT: if (fromFocus && outer.current)
            scrollOffsets
              .get(outer.current)
              ?.onFocusScroll?.(latest.current.horizontal ? nextX : nextY);
          x.value = nextX;
          y.value = nextY;
        }
        flash();
      });
    };
    useImperativeHandle(forwardedRef, () => {
      const owner = outer.current;
      if (!owner)
        throw new RokuHostError("C05_SCROLL_ATTACHMENT", "The scroll owner has not attached");
      // Keep the live focus-move path free of extra function calls.
      const handle = Object.assign(owner, {
        scrollTo(
          options: { x?: number; y?: number; animated?: boolean } | number = {},
          legacyY?: number,
          animated?: boolean,
        ) {
          if (!host.active || outer.current !== owner) return warnRetiredScroll();
          if (typeof options === "number") {
            if (typeof __DEV__ !== "undefined" && __DEV__)
              warnOnce(
                "legacy-scroll-to",
                "C05_SCROLL_OFFSET",
                "Numeric scrollTo is deprecated. Roku takes two offsets in x, y order. " +
                  "Use scrollTo({ x, y, animated }) instead.",
              );
            // One number scrolls along the view's axis, as TVTextScrollView expects.
            // Keep the published Roku order for callers passing both offsets.
            apply(
              legacyY == null && !latest.current.horizontal
                ? { y: options, animated }
                : { x: options, y: legacyY, animated },
            );
            return;
          }
          apply(
            options?.x == null && options?.y == null
              ? { x: 0, y: 0, animated: options?.animated }
              : options,
          );
        },
        scrollToEnd(options: { animated?: boolean } = {}) {
          if (!host.active || outer.current !== owner) return warnRetiredScroll();
          apply({
            [latest.current.horizontal ? "x" : "y"]: Number.MAX_SAFE_INTEGER,
            animated: options?.animated,
          });
        },
        getScrollResponder(): ScrollViewHandle {
          return handle;
        },
        getScrollableNode() {
          return host.active && outer.current === owner ? findNodeHandle(owner) : null;
        },
        flashScrollIndicators() {
          if (!host.active || outer.current !== owner) return warnRetiredScroll();
          host.runSync(flash);
        },
      });
      if (offsets.owner !== handle) releaseScrollOwner(offsets);
      offsets.owner = handle;
      scrollOffsets.set(handle, offsets);
      return handle;
    }, [host, props.nativeID, offsets]);
    useLayoutEffect(() => {
      const token = ++generation.current;
      void host.whenCommitted().then(
        () => {
          if (
            !live.current ||
            token !== generation.current ||
            !content.current ||
            !viewport.current
          )
            return;
          notifyScrollObserver(latest.current.onScroll, {
            nativeEvent: {
              contentOffset: { x: offsetX, y: offsetY },
              contentSize: content.current,
              layoutMeasurement: viewport.current,
            },
          });
        },
        () => undefined,
      );
    }, [host, offsetX, offsetY]);
    useLayoutEffect(() => {
      live.current = true;
      return () => {
        live.current = false;
        generation.current++;
        x.cancel();
        y.cancel();
        clearTimeout(indicatorTimer.current);
        releaseScrollOwner(offsets);
      };
    }, [x, y, offsets]);
    // Like React Native on Android TV and tvOS, a focused descendant is scrolled
    // into view: the smallest move that shows all of it, or its start when it is
    // larger than the viewport. The focus handlers run first; when one of them
    // scrolls this view itself, or calls preventDefault, the app has placed it.
    const reveal = (event: NativeFocusEvent) => {
      const settings = latest.current,
        layer = contentLayer.current,
        frame = viewport.current;
      if (
        host.hasNativeFocusRouter &&
        scrolls.current !== focusStart.current &&
        offsetAtFocusStart.current === (settings.horizontal ? x.get() : y.get()) &&
        focusScroll?.inferred &&
        layer?.nativeID
      ) {
        // A callback may have requested the already-committed offset. Reassert
        // it over a speculative native reveal even when React need not render.
        host.restoreScroll?.(layer.nativeID);
      }
      if (
        settings.scrollEnabled === false ||
        event.isDefaultPrevented() ||
        scrolls.current !== focusStart.current ||
        !layer ||
        !frame ||
        event.target === outer.current
      )
        return;
      // The application's plan places the descendant, from the same geometry the
      // render thread was given ahead of the key.
      const plan = settings.tvFocusScrollPlan,
        layerID = layer.nativeID;
      if (layerID && event.target.nativeID) {
        const rect = host.focusScrollExtent?.(event.target.nativeID, layerID),
          extent = content.current;
        if (rect && extent) {
          const horizontal = !!settings.horizontal,
            dimension = horizontal ? "width" : "height",
            current = horizontal ? x.get() : y.get();
          const target = {
            horizontal,
            start: horizontal ? rect.x : rect.y,
            size: rect[dimension],
            viewport: frame[dimension],
            content: extent[dimension],
            offset: current,
          };
          const answer = plan
            ? plan(target)
            : clampScroll(current, focusScrollBounds(target, settings));
          if (typeof answer === "number" && Number.isFinite(answer)) {
            const next = Math.max(0, answer);
            // The render thread applies the plan without limiting it to the
            // scrollable range. When JavaScript's own, limited, offset is the
            // one it already has, nothing would render and the layer would stay
            // where the render thread put it, so write the committed layout again.
            const range = Math.max(0, extent[dimension] - frame[dimension]);
            if (Math.min(next, range) !== current) {
              if (next > range) host.forgetScroll?.(layerID);
              apply({ [horizontal ? "x" : "y"]: next }, true, true);
            } else if (next > range) host.restoreScroll?.(layerID);
            return;
          }
        }
      }
      event.target.measureLayout(layer, (left, top, width, height) => {
        if (!live.current) return;
        const horizontal = !!latest.current.horizontal,
          start = horizontal ? left : top,
          length = horizontal ? width : height,
          size = horizontal ? frame.width : frame.height,
          current = horizontal ? x.get() : y.get();
        const extent = content.current;
        const next = clampScroll(
          current,
          focusScrollBounds(
            {
              horizontal,
              start,
              size: length,
              viewport: size,
              content: (horizontal ? extent?.width : extent?.height) ?? Infinity,
              offset: current,
            },
            latest.current,
          ),
        );
        if (next !== current) apply({ [horizontal ? "x" : "y"]: Math.max(0, next) }, true, true);
      });
    };
    const sizeChanged = () =>
      apply(pending.current ?? { x: x.get(), y: y.get(), animated: false }, false);
    const extent = content.current,
      frame = viewport.current;
    const vertical =
      frame &&
      extent &&
      extent.height > frame.height &&
      props.showsVerticalScrollIndicator !== false;
    const horizontal =
      frame &&
      extent &&
      extent.width > frame.width &&
      props.showsHorizontalScrollIndicator !== false;
    const viewportStyle = flattenStyle(props.style);
    const contentStyle = flattenStyle(props.contentContainerStyle);
    // A viewport with an authored size already has a stable clipping window.
    const autoViewport = typeof viewportStyle?.[dimension] !== "number";
    // Keep Yoga's edge precedence for authored logical insets and reversed flow.
    const translateContent =
      (viewportStyle?.flexDirection == null ||
        viewportStyle.flexDirection === "column" ||
        viewportStyle.flexDirection === "row") &&
      (viewportStyle?.flexWrap == null || viewportStyle.flexWrap === "nowrap") &&
      viewportStyle?.alignItems !== "baseline" &&
      contentStyle?.start == null &&
      contentStyle?.insetInlineStart == null;
    const indicatorY = vertical ? ((frame.height - 8) * offsetY) / extent.height : 0;
    const indicatorX = horizontal ? ((frame.width - 8) * offsetX) / extent.width : 0;
    const layersForOffset = (nextX: number, nextY: number) => {
      const contentID = contentLayer.current?.nativeID;
      if (!translateContent || !contentID) return undefined;
      // The scroll shows the indicators (see `flash`), so the render that follows
      // would write their opacity as a second native commit; write it with the offset.
      const layers: ScrollLayerOffset[] = [{ id: contentID, scroll: [-nextX, -nextY] }];
      if (!frame || !extent || !(vertical || horizontal)) return layers;
      // The indicators were rendered for these sizes; other sizes need a render.
      const now = { frame: viewport.current, extent: content.current };
      if (
        now.frame?.width !== frame.width ||
        now.frame.height !== frame.height ||
        now.extent?.width !== extent.width ||
        now.extent.height !== extent.height
      )
        return undefined;
      const vertical_ = verticalLayer.current?.nativeID,
        horizontal_ = horizontalLayer.current?.nativeID;
      if (vertical) {
        if (!vertical_) return undefined;
        layers.push({
          id: vertical_,
          scroll: [0, ((frame.height - 8) * nextY) / extent.height],
          opacity: 1,
        });
      }
      if (horizontal) {
        if (!horizontal_) return undefined;
        layers.push({
          id: horizontal_,
          scroll: [((frame.width - 8) * nextX) / extent.width, 0],
          opacity: 1,
        });
      }
      return layers;
    };
    // A transition can render a different axis while the old layer still
    // receives focus and scroll commands. Publish all three together.
    useInsertionEffect(() => {
      latest.current = allProps;
      revealing.current = reveal;
      scrollLayers.current = layersForOffset;
    });
    const onLayout = (event: unknown) => {
      const value = geometry(event);
      const previous = viewport.current;
      viewport.current = { width: value.width, height: value.height };
      notifyScrollObserver(props.onLayout, event);
      if (!previous || previous.width !== value.width || previous.height !== value.height)
        sizeChanged();
    };
    RNR_DIRECT: if (
      typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
      __RNR_EXPERIMENT_DIRECT_COMMIT__
    ) {
      const measureCovered = props.onLayout && coveredCollectionLayouts.get(props.onLayout);
      if (measureCovered) coveredCollectionLayouts.set(onLayout, measureCovered);
    }
    return createElement(
      View,
      {
        ...props,
        ref: outer,
        ...focusHandlers,
        style: [
          {
            flexGrow: 1,
            flexShrink: 1,
            // Keep Yoga's main axis on the scroll axis so content stretches across it.
            ...(horizontalAxis && { flexDirection: "row" }),
            overflow: autoViewport ? "scroll" : "hidden",
          },
          viewportStyle,
        ],
        onLayout,
      },
      createElement(
        ScrollViewLayer,
        {
          ref: contentLayer,
          scrollTranslation: translateContent ? [-offsetX, -offsetY] : undefined,
          focusScroll: translateContent ? focusScroll : undefined,
          style: [
            {
              flexShrink: 0,
              alignSelf: horizontalAxis ? undefined : "stretch",
              flexDirection: props.horizontal ? "row" : "column",
            },
            contentStyle,
            {
              position: "relative",
              left: translateContent ? 0 : -offsetX,
              top: translateContent ? 0 : -offsetY,
            },
          ],
          onLayout(event) {
            const value = geometry(event),
              previous = content.current;
            content.current = { width: value.width, height: value.height };
            if (!previous || previous.width !== value.width || previous.height !== value.height) {
              notifyScrollObserver(props.onContentSizeChange, value.width, value.height);
              sizeChanged();
            }
          },
        },
        createElement(
          ScrollAxis.Provider,
          { value: props.horizontal ? axes.horizontal : axes.vertical },
          props.children,
        ),
      ),
      vertical
        ? createElement(ScrollViewLayer, {
            ref: verticalLayer,
            scrollTranslation: [0, indicatorY],
            style: {
              position: "absolute",
              right: 2,
              top: 4,
              width: 3,
              height: Math.max(12, ((frame.height - 8) * frame.height) / extent.height),
              backgroundColor: "#ffffff88",
              opacity: indicator ? 1 : 0,
            },
          })
        : null,
      horizontal
        ? createElement(ScrollViewLayer, {
            ref: horizontalLayer,
            scrollTranslation: [indicatorX, 0],
            style: {
              position: "absolute",
              bottom: 2,
              left: 4,
              height: 3,
              width: Math.max(12, ((frame.width - 8) * frame.width) / extent.width),
              backgroundColor: "#ffffff88",
              opacity: indicator ? 1 : 0,
            },
          })
        : null,
    );
  },
);
export const ScrollView = Object.assign(ScrollViewComponent, { Context: ScrollAxis });
ScrollView.displayName = "RokuScrollView";
