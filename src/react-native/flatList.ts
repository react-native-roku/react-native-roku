import {
  createElement,
  forwardRef,
  Fragment,
  isValidElement,
  memo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ForwardedRef,
  type ReactElement,
  type ReactNode,
  type RefAttributes,
} from "react";
import { View, type NativeElementProps, type NativeRemotePressHandlers } from "./primitives";
import { firstFrameMatch } from "./flatListBounds";
import {
  itemKey,
  resolveKeys,
  resolveLayout,
  type CollectionKeys,
  type CollectionLayoutState,
} from "./flatListFrames";
import {
  bindFocusScrollOffset,
  notifyScrollObserver,
  ScrollView,
  type ScrollEvent,
  type ScrollViewHandle,
  type ScrollViewInstance,
  type ScrollViewProps,
} from "./scrollView";
import { flattenStyle, type NativeStyle } from "./styleSheet";
import type { LayoutStyle } from "../layout/flexLayout";
import {
  coveredCollectionLayouts,
  layoutOnlyCollectionCell,
  unmountedItems,
  type UnmountedItems,
} from "./nativeLayout";
import { useNativeHost } from "./nativeHostContext";
import { degraded, warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import { InteractionManager, yieldAfterInteractionTask } from "./interactionManager";
import { useEdgeReached } from "./flatListEdges";
import {
  useCollectionViewability,
  viewabilityConfigIdentity,
  type ViewabilityConfig,
  type ViewabilityInfo,
  type ViewToken,
} from "./flatListViewability";
export type { ViewabilityConfig, ViewabilityInfo, ViewToken } from "./flatListViewability";

declare const __RNR_EXPERIMENT_DIRECT_COMMIT__: boolean;
export const EMPTY_LIST_DATA: readonly never[] = [];
type Boundary = ReactElement | ComponentType<Record<string, never>> | null;
export interface FlatListSeparators {
  highlight(): void;
  unhighlight(): void;
  updateProps(select: "leading" | "trailing", newProps: Readonly<Record<string, unknown>>): void;
}
export interface FlatListRenderItemInfo<T> {
  readonly item: T;
  readonly index: number;
  readonly separators: FlatListSeparators;
}
export interface FlatListProps<T> extends NativeElementProps, NativeRemotePressHandlers {
  /** Accepted and ignored: there is no pull to refresh on a TV. */
  readonly refreshing?: boolean | null;
  readonly onRefresh?: (() => void) | null;
  readonly refreshControl?: ReactNode;
  readonly data?: readonly T[] | null;
  readonly keyExtractor?: (item: T, index: number) => string;
  readonly renderItem: (info: FlatListRenderItemInfo<T>) => ReactElement | null;
  readonly getItemLayout?: (
    data: readonly T[] | null | undefined,
    index: number,
  ) => { length: number; offset: number; index?: number };
  readonly ListHeaderComponent?: Boundary;
  readonly ListHeaderComponentStyle?: NativeStyle;
  readonly ListFooterComponent?: Boundary;
  readonly ListFooterComponentStyle?: NativeStyle;
  readonly ListEmptyComponent?: Boundary;
  /** Component props are open, as upstream updateProps supplies consumer-authored fields.
   * leadingItem is the original item, or an entire row array with numColumns > 1. */
  readonly ItemSeparatorComponent?: ReactElement | ComponentType<any> | null;
  /** This renderer rerenders the retained window when any prop changes. */
  readonly extraData?: unknown;
  readonly viewabilityConfig?: ViewabilityConfig;
  readonly onViewableItemsChanged?: (info: ViewabilityInfo<T>) => void;
  /** Called once per content length when the visible end comes within
   * `onEndReachedThreshold` viewport lengths (default 2) of the content end,
   * and again after the data grows or the list has been scrolled away. */
  readonly onEndReached?: ((info: { distanceFromEnd: number }) => void) | null;
  readonly onEndReachedThreshold?: number | null;
  /** The same for the start of the content. */
  readonly onStartReached?: ((info: { distanceFromStart: number }) => void) | null;
  readonly onStartReachedThreshold?: number | null;
  /** Native groups in the retained React window are always preserved. */
  readonly removeClippedSubviews?: boolean;
  readonly contentContainerStyle?: NativeStyle;
  readonly initialNumToRender?: number;
  readonly initialScrollIndex?: number;
  readonly windowSize?: number;
  readonly maxToRenderPerBatch?: number;
  readonly updateCellsBatchingPeriod?: number;
  readonly renderScrollComponent?: (props: ScrollViewProps) => ReactElement;
  readonly showsVerticalScrollIndicator?: boolean;
  readonly showsHorizontalScrollIndicator?: boolean;
  readonly scrollEventThrottle?: number;
  readonly contentInset?: ScrollViewProps["contentInset"];
  readonly snapToInterval?: ScrollViewProps["snapToInterval"];
  readonly snapToAlignment?: ScrollViewProps["snapToAlignment"];
  readonly snapToOffsets?: ScrollViewProps["snapToOffsets"];
  /** Experimental; see `ScrollView`. */
  readonly tvFocusScrollPlan?: ScrollViewProps["tvFocusScrollPlan"];
  readonly onScroll?: (event: ScrollEvent) => void;
  readonly onScrollBeginDrag?: (event: ScrollEvent) => void;
  readonly onScrollEndDrag?: (event: ScrollEvent) => void;
  readonly onMomentumScrollBegin?: (event: ScrollEvent) => void;
  readonly onMomentumScrollEnd?: (event: ScrollEvent) => void;
  readonly onContentSizeChange?: (width: number, height: number) => void;
  readonly onScrollToIndexFailed?: (info: {
    averageItemLength: number;
    index: number;
    highestMeasuredFrameIndex: number;
  }) => void;
  readonly maintainVisibleContentPosition?: { minIndexForVisible?: number };
  readonly horizontal?: boolean;
  readonly scrollEnabled?: boolean;
  /** Vertical rows of equal-height items; geometry and scroll indices address rows. */
  readonly numColumns?: number;
  readonly columnWrapperStyle?: NativeStyle;
}
export interface FlatListHandle {
  scrollToIndex(options: {
    index: number;
    animated?: boolean;
    viewOffset?: number;
    viewPosition?: number;
  }): void;
  scrollToOffset(options: { offset: number; animated?: boolean }): void;
  scrollToEnd(options?: { animated?: boolean }): void;
  scrollToItem(options: {
    item: unknown;
    animated?: boolean;
    viewPosition?: number;
    viewOffset?: number;
  }): void;
  getNativeScrollRef(): ScrollViewInstance | null;
  getScrollRef(): ScrollViewInstance | null;
  getScrollResponder(): ScrollViewHandle | null;
  getScrollableNode(): number | null;
  readonly state: {
    readonly cellsAroundViewport: { readonly first: number; readonly last: number };
  };
  hasMore(): boolean;
  unstable_onScroll(event: ScrollEvent): void;
  unstable_onScrollBeginDrag(event: ScrollEvent): void;
  unstable_onScrollEndDrag(event: ScrollEvent): void;
  unstable_onMomentumScrollBegin(event: ScrollEvent): void;
  unstable_onMomentumScrollEnd(event: ScrollEvent): void;
  measureLayoutRelativeToContainingList(): void;
  setState(...args: unknown[]): never;
  setNativeProps(props: Readonly<Record<string, unknown>>): void;
  flashScrollIndicators(): void;
  recordInteraction(): void;
}
function boundary(value?: Boundary): ReactElement | null {
  return value == null ? null : isValidElement(value) ? value : createElement(value);
}

interface CollectionWindow {
  readonly first: number;
  readonly last: number;
}

type SeparatorUpdate = (newProps: Readonly<Record<string, unknown>>) => void;
interface CellProps<T> {
  readonly item: T;
  readonly index: number;
  readonly cellKey: string;
  readonly previousKey?: string;
  readonly horizontal: boolean;
  readonly declaredLayout?: boolean;
  readonly separator?: FlatListProps<T>["ItemSeparatorComponent"];
  readonly renderItem: FlatListProps<T>["renderItem"];
  /** Passed only so a changed extraData re-renders memoized cells. */
  readonly extraData: unknown;
  readonly measure: (key: string, length: number) => void;
  readonly updates: Map<string, SeparatorUpdate>;
}

/** Separator state and callback authority belong to one mounted keyed cell.
 * A retired callback cannot target a later cell that reuses the same key. */
let horizontalCollectionCellStyle: LayoutStyle;
let horizontalLayoutOnlyCellStyle: LayoutStyle & { readonly [layoutOnlyCollectionCell]: true };
RNR_DIRECT: horizontalCollectionCellStyle = {
  flexDirection: "row",
  flexShrink: 0,
  [Symbol.for("react-native-roku.horizontalCollectionCell")]: true,
};
RNR_DIRECT: horizontalLayoutOnlyCellStyle = {
  ...horizontalCollectionCellStyle,
  [layoutOnlyCollectionCell]: true,
};

function FlatListCellContent<T>(props: CellProps<T>) {
  const host = useNativeHost(),
    current = useRef(props),
    live = useRef(false),
    [separatorProps, setSeparatorProps] = useState<Readonly<Record<string, unknown>>>({
      highlighted: false,
    });
  const update = useCallback<SeparatorUpdate>(
    (next) => {
      if (live.current && host.active) setSeparatorProps((previous) => ({ ...previous, ...next }));
    },
    [host],
  );
  useLayoutEffect(() => {
    current.current = props;
  });
  useLayoutEffect(() => {
    live.current = true;
    props.updates.set(props.cellKey, update);
    return () => {
      live.current = false;
      if (props.updates.get(props.cellKey) === update) props.updates.delete(props.cellKey);
    };
  }, [props.updates, props.cellKey, update]);
  const separators = useMemo<FlatListSeparators>(() => {
    const submit = (
      keys: readonly (string | undefined)[],
      next: Readonly<Record<string, unknown>>,
    ) => {
      const owner = current.current;
      if (!live.current || !host.active || owner.updates.get(owner.cellKey) !== update) return;
      host.runSync(() => {
        for (const key of keys) if (key != null) owner.updates.get(key)?.(next);
      });
    };
    return {
      highlight: () =>
        submit([current.current.cellKey, current.current.previousKey], { highlighted: true }),
      unhighlight: () =>
        submit([current.current.cellKey, current.current.previousKey], { highlighted: false }),
      updateProps: (select, next) =>
        submit(
          [select === "leading" ? current.current.previousKey : current.current.cellKey],
          next,
        ),
    };
  }, [host, update]);
  const { cellKey, horizontal, measure } = props;
  const onLayout = useCallback(
    (event: unknown) =>
      measure(
        cellKey,
        (event as { nativeEvent: { layout: { width: number; height: number } } }).nativeEvent
          .layout[horizontal ? "width" : "height"],
      ),
    [cellKey, horizontal, measure],
  );
  const separator =
    props.separator == null
      ? null
      : isValidElement(props.separator)
        ? props.separator
        : createElement(props.separator, { ...separatorProps, leadingItem: props.item });
  return createElement(
    View,
    {
      style: horizontal
        ? typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ === "undefined" ||
          __RNR_EXPERIMENT_DIRECT_COMMIT__
          ? props.declaredLayout
            ? horizontalLayoutOnlyCellStyle
            : horizontalCollectionCellStyle
          : { flexDirection: "row", flexShrink: 0 }
        : undefined,
      onLayout,
    },
    props.renderItem({ item: props.item, index: props.index, separators }),
    separator,
  );
}

/** Every cell prop is stable while its row, renderItem, extraData and
 * separator are unchanged, so scroll commits skip renderItem for retained
 * rows. A shallow comparison of all props is the intended rule. */
const FlatListCell = memo(FlatListCellContent) as typeof FlatListCellContent;

/** The space of items that are not mounted, marked for directional focus. */
const spacerStyle = (dimension: "width" | "height", size: number, items: UnmountedItems | false) =>
  ({
    [dimension]: size,
    flexShrink: 0,
    ...(items && { [unmountedItems]: items }),
  }) as LayoutStyle;

/** How long the window may stay short of its full overscan after the last scroll.
 * It outlasts a held key's repeat and the 240 ms between paced presses, so
 * moves in a run share one catch-up, yet it is short enough that the settled
 * window is complete well within a second of the last move. */
const QUIET_PERIOD = 400;

/** Visible rows have priority. Grow the remaining retained window in bounded
 * JS batches, without replacing the existing keyed/native rows. Every queued
 * task belongs to one committed data/window generation. */
function useBatchedWindow(
  target: CollectionWindow,
  visible: CollectionWindow,
  measured: boolean,
  keys: readonly string[],
  batch: number,
  period: number,
  scroll: { readonly current: ScrollViewHandle | null },
) {
  const host = useNativeHost();
  const [retained, setRetained] = useState(target);
  const committedKeys = useRef(keys);
  const committedVisible = useRef<CollectionWindow | undefined>(undefined);
  // True once the mounted window has reached its wanted overscan. From then on a
  // scroll may leave the window slightly behind (or slightly long) so several
  // single-row scrolls share one structural commit instead of paying for one
  // each. The window catches up in full once the list has been quiet for
  // QUIET_PERIOD. Changed keys, a first measurement and any catch-up clear it.
  const caughtUp = useRef(false);
  const trimFirst = Math.max(retained.first, target.first);
  const trimLast = Math.min(retained.last, target.last);
  const surplus = trimFirst - retained.first + retained.last - trimLast;
  // A nearby scroll can reuse the mounted window for its visible update. One
  // retiring edge row can go with the next offscreen batch instead of forcing
  // two structural commits. Larger jumps and changed keys use the usual window.
  // Derived keys keep their array identity while their contents are equal.
  const sameKeys = keys === committedKeys.current;
  // After the window has caught up, up to half of the wanted overscan may lag
  // or linger. The visible rows and their neighbours always stay mounted.
  const slack =
    caughtUp.current && sameKeys
      ? Math.floor(Math.max(visible.first - target.first, target.last - visible.last) / 2)
      : 0;
  const mayDeferTrim =
    surplus >= 1 && surplus <= Math.max(1, slack) && retained.last <= keys.length && sameKeys;
  const previous = committedVisible.current;
  const nearby =
    previous &&
    sameKeys &&
    (visible.first !== previous.first || visible.last !== previous.last) &&
    visible.first < trimLast &&
    trimFirst < visible.last;
  // Directional focus can only choose mounted controls. Keep the adjacent
  // rows available when scrolling within the existing window, even if
  // repeated scroll commits postpone the background overscan batch.
  const adjacent = nearby
    ? {
        first: Math.max(target.first, visible.first - 1),
        last: Math.min(target.last, visible.last + 1),
      }
    : visible;
  const settled =
    retained.first > visible.first || retained.last < visible.last
      ? visible
      : { first: trimFirst, last: trimLast };
  // A reset or a prepend can move mounted rows outside the old index range.
  // Extend the window over the rows whose keys were mounted, so an offscreen
  // batch cannot unmount and recreate a row that holds native focus.
  const keepMountedKeys = ({ first, last }: CollectionWindow): CollectionWindow => {
    const mounted = new Set(committedKeys.current.slice(retained.first, retained.last));
    for (let index = target.first; index < target.last; index++) {
      if (!mounted.has(keys[index])) continue;
      first = Math.min(first, index);
      last = Math.max(last, index + 1);
    }
    return { first, last };
  };
  const window = !measured
    ? target
    : !sameKeys
      ? keepMountedKeys(settled)
      : nearby && (adjacent.first < trimFirst || adjacent.last > trimLast)
        ? { first: Math.min(trimFirst, adjacent.first), last: Math.max(trimLast, adjacent.last) }
        : mayDeferTrim && settled !== visible
          ? retained
          : settled;
  const { first, last } = window;
  useLayoutEffect(() => {
    committedKeys.current = keys;
    committedVisible.current = measured ? visible : undefined;
  });
  useLayoutEffect(() => {
    if (retained.first !== first || retained.last !== last) {
      setRetained({ first, last });
      return;
    }
    if (!measured) return;
    if (first === target.first && last === target.last) {
      caughtUp.current = true;
      return;
    }
    // Inside the allowed lag the catch-up waits for the list to go quiet. Any
    // scroll that moves the window cancels this timer through the cleanup below.
    const lagging =
      slack >= 1 &&
      Math.abs(first - target.first) <= slack &&
      Math.abs(last - target.last) <= slack;
    if (!lagging) caughtUp.current = false;
    let cancelled = false;
    let deferred: ReturnType<typeof InteractionManager.runAfterInteractions> | undefined;
    let stopWaiting: (() => void) | undefined;
    const timer = setTimeout(
      function queueBatch(waitForFocus?: true) {
        deferred = InteractionManager.runAfterInteractions(() => {
          if (cancelled || !host.active) return;
          RNR_DIRECT: if (
            typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
            __RNR_EXPERIMENT_DIRECT_COMMIT__
          ) {
            const input = host.input;
            const id = scroll.current?.nativeID;
            if (id !== undefined && host.whenCollectionUncovered) {
              stopWaiting = host.whenCollectionUncovered(id, () => queueBatch(true));
              if (stopWaiting) return;
            }
            if (input && (input.selectDown || (waitForFocus && input.focusRequestPending))) {
              // Let Select publish its own commit, and let a revealed screen
              // restore native focus before materializing more offscreen rows.
              stopWaiting = input.subscribeActivity((activity) => {
                if (
                  (waitForFocus && input.focusRequestPending) ||
                  (activity !== "key" && input.selectDown)
                )
                  return;
                stopWaiting?.();
                stopWaiting = undefined;
                queueBatch(waitForFocus);
              });
              return;
            }
          }
          caughtUp.current = false;
          const insideFirst = Math.max(first, target.first);
          const insideLast = Math.min(last, target.last);
          const before = insideFirst - target.first,
            after = target.last - insideLast;
          // Split work across both edges, then use any spare allowance on the
          // unfinished edge. The visible interval can never be removed here.
          const leading = Math.min(before, Math.ceil(batch / 2));
          const trailing = Math.min(after, batch - leading);
          const extra = Math.min(before - leading, batch - leading - trailing);
          const next = { first: insideFirst - leading - extra, last: insideLast + trailing };
          RNR_DIRECT: if (
            typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
            __RNR_EXPERIMENT_DIRECT_COMMIT__
          ) {
            // Native focus keys have their own commit. Queue overscan at the
            // same default priority as the other data for the row.
            if (host.hasNativeFocusRouter) setRetained(next);
            else host.runSync(() => setRetained(next));
            return yieldAfterInteractionTask;
          }
          host.runSync(() => setRetained(next));
        });
      },
      lagging ? Math.max(period, QUIET_PERIOD) : period,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
      deferred?.cancel();
      RNR_DIRECT: stopWaiting?.();
    };
  }, [
    host,
    measured,
    first,
    last,
    target.first,
    target.last,
    retained,
    keys,
    batch,
    period,
    slack,
  ]);
  return window;
}

type FlatListWindowProps<T> = FlatListProps<T> & { readonly data: readonly T[] };

function FlatListWindow<T>(
  props: FlatListWindowProps<T>,
  forwardedRef: ForwardedRef<FlatListHandle>,
) {
  const horizontal = props.horizontal === true,
    axis = horizontal ? "x" : "y",
    dimension = horizontal ? "width" : "height";
  const host = useNativeHost(),
    scroll = useRef<ScrollViewHandle>(null),
    contentExtent = useRef<number | undefined>(undefined),
    latest = useRef(props);
  latest.current = props;
  const batch = props.maxToRenderPerBatch ?? 10;
  const period = props.updateCellsBatchingPeriod ?? 50;
  if (
    !Number.isSafeInteger(batch) ||
    batch <= 0 ||
    !Number.isFinite(period) ||
    period < 0 ||
    period > 0x7fffffff
  )
    throw new RokuHostError(
      "C05_LIST_BATCH",
      "Collection batches require a positive integer limit and a finite nonnegative timer delay",
    );
  const requestedIndex = useRef(props.initialScrollIndex ?? 0).current;
  if (!Number.isSafeInteger(requestedIndex) || requestedIndex < 0)
    throw new RokuHostError(
      "C05_LIST_INDEX",
      "An initial collection index must be a nonnegative integer",
    );
  // Without declared geometry (getItemLayout) the offset of the index is not
  // known before its rows are drawn, so the list starts at the top, as React
  // Native's does until it can measure.
  const initialUsable =
    requestedIndex === 0 ||
    (props.getItemLayout != null &&
      (props.data.length === 0 || requestedIndex < props.data.length));
  if (!initialUsable)
    degraded(
      "C05_LIST_INITIAL_LAYOUT",
      "initialScrollIndex needs getItemLayout and an index inside data; the list starts at the top.",
    );
  const initialIndex = initialUsable ? requestedIndex : 0;
  const initialPending = useRef(initialIndex !== 0);
  const nativeOffset = useRef(0);
  const anchorMinimum = props.maintainVisibleContentPosition?.minIndexForVisible ?? 0;
  if (!Number.isSafeInteger(anchorMinimum) || anchorMinimum < 0)
    throw new RokuHostError(
      "C05_LIST_ANCHOR",
      "A collection anchor index must be a nonnegative integer",
    );
  const [observedOffset, setOffset] = useState(() =>
      initialPending.current && props.data.length > 0
        ? props.getItemLayout!(props.data, initialIndex).offset -
          props.getItemLayout!(props.data, 0).offset
        : 0,
    ),
    [viewport, setViewport] = useState(host.viewport[dimension]),
    [measuredHeader, setHeader] = useState(0),
    [headerMeasured, setHeaderMeasured] = useState(props.ListHeaderComponent == null),
    [measurementVersion, setMeasurementVersion] = useState(0),
    [endJump, setEndJump] = useState(false);
  const header = props.ListHeaderComponent == null ? 0 : measuredHeader;
  const endGeneration = useRef(0),
    live = useRef(true);
  const [viewportMeasured, setViewportMeasured] = useState(false);
  const measurements = useRef(new Map<string, number>()),
    separatorUpdates = useRef(new Map<string, SeparatorUpdate>()).current,
    firstRows = Math.max(1, Math.floor(props.initialNumToRender ?? 6));
  const anchor = useRef<{
    keys: readonly string[];
    data: readonly T[];
    key?: string;
    intra: number;
    minimum: number;
    enabled: boolean;
  } | null>(null);
  // Callback identity is compared over the last committed window. A scroll
  // commit keeps the same props, so it reuses both caches without callbacks.
  const committedWindow = useRef<CollectionWindow>({ first: 0, last: 0 });
  const keyCache = useRef<CollectionKeys<T> | null>(null);
  const keyState = resolveKeys(
    keyCache.current,
    props.data,
    props.keyExtractor,
    props.extraData,
    committedWindow.current,
  );
  keyCache.current = keyState;
  const { keys: reportedKeys, cellKeys: keys, duplicates } = keyState;
  const style = flattenStyle(props.contentContainerStyle),
    padding = Number(
      (horizontal
        ? (style?.paddingLeft ?? style?.paddingHorizontal)
        : (style?.paddingTop ?? style?.paddingVertical)) ??
        style?.padding ??
        0,
    );
  if (!Number.isFinite(padding) || padding < 0)
    throw new RokuHostError(
      "C05_LIST_INSET",
      "Collection leading padding must be finite and nonnegative",
    );
  const layoutCache = useRef<CollectionLayoutState<T> | null>(null);
  const layoutState = resolveLayout(
    layoutCache.current,
    {
      data: props.data,
      getItemLayout: props.getItemLayout,
      separated: props.ItemSeparatorComponent != null,
      cellKeys: keys,
      measurements: measurements.current,
      measurementVersion,
      estimate: Math.max(1, host.viewport[dimension] / firstRows),
      extraData: props.extraData,
    },
    committedWindow.current,
  );
  layoutCache.current = layoutState;
  const { layout } = layoutState;
  const previousAnchor = anchor.current,
    anchorFrame =
      !initialPending.current &&
      props.maintainVisibleContentPosition &&
      previousAnchor?.enabled &&
      previousAnchor.key &&
      (previousAnchor.keys !== keys || previousAnchor.data !== props.data) &&
      previousAnchor.minimum === anchorMinimum
        ? layout.frames[keys.indexOf(previousAnchor.key)]
        : undefined;
  // Select the new keyed window before reconciliation retires the old one.
  // The layout effect below submits the same offset to the scroll owner.
  const offset = anchorFrame
    ? Math.max(0, header + padding + anchorFrame.offset + previousAnchor!.intra)
    : observedOffset;
  const budget = Math.max(viewport, (viewport * Math.max(0, (props.windowSize ?? 5) - 1)) / 2);
  const contentOffset = offset - header - padding,
    relative = Math.max(0, contentOffset),
    visibleExtentEnd = Math.max(0, contentOffset + viewport),
    overscanStart = Math.max(0, relative - budget),
    start = firstFrameMatch(
      layout.frames,
      layout.ordered,
      (frame) => frame.offset + frame.length >= overscanStart,
    );
  const desiredFirst = endJump
      ? Math.max(
          0,
          props.data.length -
            Math.max(firstRows, Math.ceil(viewport / layout.average) * (props.windowSize ?? 5)),
        )
      : !viewportMeasured
        ? Math.min(initialIndex, props.data.length)
        : start < 0
          ? Math.max(0, props.data.length - firstRows)
          : start,
    end = firstFrameMatch(
      layout.frames,
      layout.ordered,
      (frame) => frame.offset > relative + viewport + budget,
    );
  const desiredLast = Math.min(
    props.data.length,
    endJump
      ? props.data.length
      : !viewportMeasured
        ? desiredFirst + firstRows
        : end < 0
          ? props.data.length
          : Math.max(desiredFirst + firstRows, end),
  );
  const visibleStart = firstFrameMatch(
    layout.frames,
    layout.ordered,
    (frame) => frame.offset + frame.length > relative,
  );
  const visibleEnd = firstFrameMatch(
    layout.frames,
    layout.ordered,
    (frame) => frame.offset >= visibleExtentEnd,
  );
  const visibleFirst = Math.max(
    desiredFirst,
    Math.min(desiredLast, visibleStart < 0 ? Math.max(0, props.data.length - 1) : visibleStart),
  );
  const visibleLast = Math.max(
    visibleFirst,
    Math.min(desiredLast, visibleEnd < 0 ? props.data.length : visibleEnd),
  );
  const { first, last } = useBatchedWindow(
    { first: desiredFirst, last: desiredLast },
    { first: visibleFirst, last: visibleLast },
    viewportMeasured,
    keys,
    batch,
    period,
    scroll,
  );
  // A directional key that finds nothing mounted ahead asks whether this list
  // has yet to mount the items it wants on that side.
  const [unmounted] = useState((): Record<"before" | "after", UnmountedItems> => ({
    before: { side: "before", horizontal, filling: false },
    after: { side: "after", horizontal, filling: false },
  }));
  useLayoutEffect(() => {
    unmounted.before.horizontal = unmounted.after.horizontal = horizontal;
    unmounted.before.filling = viewportMeasured && first > desiredFirst;
    unmounted.after.filling = viewportMeasured && last < desiredLast;
  });
  const mounted = props.data.slice(first, last);
  const before = layout.frames[first]?.offset ?? 0,
    after = Math.max(
      0,
      layout.total -
        (layout.frames[last - 1]?.offset ?? 0) -
        (layout.frames[last - 1]?.length ?? 0),
    );
  const windowState = useRef({
    layout,
    header,
    padding,
    viewport,
    viewportMeasured,
    offset,
    first,
  });
  windowState.current = {
    layout,
    header,
    padding,
    viewport,
    viewportMeasured,
    offset,
    first,
  };
  const pendingAnchor = useRef<number | null>(null);
  const measureCell = useCallback((key: string, length: number) => {
    if (!latest.current.getItemLayout && length > 0 && measurements.current.get(key) !== length) {
      measurements.current.set(key, length);
      setMeasurementVersion((value) => value + 1);
    }
  }, []);
  const scrollToOffset = useCallback(
    (options: { offset: number; animated?: boolean }, preserveAnchorWindow = false) => {
      if (!(options.offset >= 0)) {
        degraded(
          "C05_SCROLL_OFFSET",
          `Scroll offset ${String(options.offset)} is negative or not a number; the list scrolls to its start.`,
        );
        options = { ...options, offset: 0 };
      }
      pendingAnchor.current = null;
      initialPending.current = false;
      endGeneration.current++;
      host.runSync(() => {
        setEndJump(false);
        if (!options.animated) {
          const extent = contentExtent.current,
            current = windowState.current;
          // A repeated clamped native command need not emit another scroll
          // event. Keep the selected window at that same committed clamp.
          setOffset(
            !preserveAnchorWindow && extent != null && current.viewportMeasured
              ? Math.min(options.offset, Math.max(0, extent - current.viewport))
              : options.offset,
          );
        }
        scroll.current?.scrollTo({
          [axis]: options.offset,
          animated: options.animated,
        });
      });
    },
    [host, axis],
  );
  // Only a rejected native command uses this path. Both the offset and a
  // pending jump must roll back together before the commit barrier resolves.
  function restoreScrollWindow(command: string, action: string, end = false) {
    host.runSync(() => {
      setOffset(nativeOffset.current);
      if (end) setEndJump(false);
    });
    warnOnce(
      "flat-list-" + command + "-scroll",
      "C05_LIST_SCROLL_COMMAND",
      "FlatList could not " + action + ". It keeps the last observed position.",
    );
  }
  const scrollToAnchor = useCallback(
    (desired: number, preserveAnchorWindow = false) => {
      const generation = endGeneration.current + 1;
      try {
        scrollToOffset({ offset: desired, animated: false }, preserveAnchorWindow);
        return live.current && host.active && generation === endGeneration.current;
      } catch {
        if (live.current && host.active && generation === endGeneration.current) {
          restoreScrollWindow("anchor", "keep its visible anchor");
        }
        return false;
      }
    },
    [host, scrollToOffset],
  );
  useLayoutEffect(() => {
    live.current = true;
    let focusScroll: ReturnType<typeof bindFocusScrollOffset>;
    RNR_DIRECT: if (
      typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
      __RNR_EXPERIMENT_DIRECT_COMMIT__ &&
      scroll.current
    )
      focusScroll = bindFocusScrollOffset(scroll.current, setOffset);
    return () => {
      RNR_DIRECT: if (focusScroll?.onFocusScroll === setOffset)
        focusScroll.onFocusScroll = undefined;
      live.current = false;
      endGeneration.current++;
    };
  }, []);
  useLayoutEffect(() => {
    if (
      !initialPending.current ||
      !viewportMeasured ||
      (props.ListHeaderComponent != null && !headerMeasured) ||
      props.data.length === 0
    )
      return;
    let cancelled = false;
    // An empty list can receive data before ScrollView's new content measurement.
    // Wait for that committed extent rather than clamping the initial command
    // against the old empty content and retiring it prematurely.
    void host.whenCommitted().then(
      () => {
        if (cancelled || !live.current || !host.active || !initialPending.current) return;
        const current = windowState.current,
          frame = current.layout.frames[initialIndex];
        if (!frame) return;
        const generation = endGeneration.current + 1;
        try {
          scrollToOffset({
            offset: current.header + current.padding + frame.offset,
            animated: false,
          });
        } catch {
          if (!live.current || !host.active || endGeneration.current !== generation) return;
          restoreScrollWindow("initial", "apply its initial scroll");
        }
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [
    host,
    viewportMeasured,
    headerMeasured,
    props.ListHeaderComponent,
    props.data.length,
    initialIndex,
    layout,
    header,
    padding,
    scrollToOffset,
  ]);
  useLayoutEffect(() => {
    if (!endJump) return;
    const token = ++endGeneration.current;
    const isCurrent = () => live.current && host.active && token === endGeneration.current;
    void host
      .whenCommitted()
      .then(
        () => {
          if (!isCurrent() || !layout.frames.slice(first, last).every((frame) => frame.measured))
            return;
          // Submit End against measured content before releasing the forced window.
          scroll.current?.scrollToEnd({ animated: false });
          return host.whenCommitted().then(
            () => {
              if (isCurrent()) host.runSync(() => setEndJump(false));
            },
            () => {},
          );
        },
        () => {},
      )
      .catch(() => {
        if (!isCurrent()) return;
        restoreScrollWindow("end", "correct its end scroll", true);
      });
  }, [endJump, first, last, layout, host]);
  useLayoutEffect(() => {
    const currentKeys = new Set(keys);
    for (const key of measurements.current.keys())
      if (!currentKeys.has(key)) measurements.current.delete(key);
  }, [keys]);
  useLayoutEffect(() => {
    committedWindow.current = { first, last };
  }, [first, last]);
  const warnedDuplicates = useRef<readonly string[]>([]);
  useLayoutEffect(() => {
    if (duplicates.length === 0 || warnedDuplicates.current === duplicates) return;
    warnedDuplicates.current = duplicates;
    const shown = duplicates.slice(0, 3).map((key) => JSON.stringify(key));
    console.warn(
      "C05_LIST_KEY",
      `FlatList keys should be unique; found repeated key${duplicates.length === 1 ? "" : "s"} ` +
        shown.join(", ") +
        (duplicates.length > shown.length ? ` and ${duplicates.length - shown.length} more` : "") +
        ". Later rows with a repeated key use a generated key.",
    );
  }, [duplicates]);
  useLayoutEffect(() => {
    const previous = anchor.current,
      enabled = props.maintainVisibleContentPosition != null;
    // Only an enabled anchor needs the first visible eligible row. It cannot
    // precede visibleStart, and ordered frames end the search at the first
    // row beyond the viewport, so scroll commits avoid a scan from row 0.
    let visible = -1;
    if (enabled && visibleStart >= 0)
      for (
        let index = Math.max(anchorMinimum, visibleStart);
        index < layout.frames.length;
        index++
      ) {
        const frame = layout.frames[index];
        if (!frame) continue;
        if (frame.offset + frame.length > relative && frame.offset < visibleExtentEnd) {
          visible = index;
          break;
        }
        if (layout.ordered && frame.offset >= visibleExtentEnd) break;
      }
    anchor.current = {
      keys,
      data: props.data,
      key: visible < 0 ? undefined : keys[visible],
      intra: offset - header - padding - (layout.frames[visible]?.offset ?? 0),
      minimum: anchorMinimum,
      enabled,
    };
    if (
      initialPending.current ||
      !enabled ||
      !previous?.enabled ||
      !previous.key ||
      (previous.keys === keys && previous.data === props.data) ||
      previous.minimum !== anchorMinimum
    )
      return;
    const index = keys.indexOf(previous.key),
      frame = layout.frames[index];
    if (!frame) return;
    const desired = Math.max(0, header + padding + frame.offset + previous.intra);
    // The selected keyed anchor already uses the arriving layout. Preserve
    // that window until its new native content measurement can apply the
    // pending command against the grown extent.
    if (scrollToAnchor(desired, true)) pendingAnchor.current = desired;
  }, [
    keys,
    props.data,
    layout,
    offset,
    header,
    padding,
    relative,
    visibleStart,
    visibleExtentEnd,
    props.maintainVisibleContentPosition,
    anchorMinimum,
    viewport,
    scrollToAnchor,
  ]);
  const observeEdges = useEdgeReached(
    props,
    {
      start: layout.frames[0]?.measured ?? true,
      end: layout.frames[props.data.length - 1]?.measured ?? true,
    },
    observedOffset,
  );
  const recordInteraction = useCollectionViewability(
    props.viewabilityConfig,
    props.onViewableItemsChanged,
    props.extraData,
    {
      data: props.data,
      keys: reportedKeys,
      frames: layout.frames,
      first,
      last,
      offset,
      viewport,
      leading: header + padding,
    },
    () =>
      viewportMeasured &&
      (props.ListHeaderComponent == null || headerMeasured) &&
      !initialPending.current &&
      !endJump,
  );
  const receiveScroll = (event: ScrollEvent, forceWindowUpdate = false) => {
    const value = event.nativeEvent.contentOffset[axis];
    let needsWindowUpdate = true;
    // A focus reveal can already have reconciled this offset in the same turn
    // as its translation. Keep the public event and edge delivery after commit.
    RNR_DIRECT: if (
      typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
      __RNR_EXPERIMENT_DIRECT_COMMIT__ &&
      !forceWindowUpdate &&
      observedOffset === value
    )
      needsWindowUpdate = false;
    nativeOffset.current = value;
    if (needsWindowUpdate) host.runSync(() => setOffset(value));
    observeEdges({ offset: value });
    notifyScrollObserver(latest.current.onScroll, event);
  };
  useImperativeHandle(forwardedRef, () => {
    const scrollToIndex = (options: Parameters<FlatListHandle["scrollToIndex"]>[0]) => {
      const { layout, header, padding, viewport } = windowState.current,
        index = Math.floor(options.index),
        frame = layout.frames[index];
      if (!frame || !Number.isFinite(options.index) || index !== options.index)
        throw new RokuHostError("C05_LIST_INDEX", "Collection index is outside the current data");
      if (index >= layout.firstUnmeasured) {
        notifyScrollObserver(latest.current.onScrollToIndexFailed, {
          averageItemLength: layout.average,
          index,
          highestMeasuredFrameIndex: layout.firstUnmeasured - 1,
        });
        return;
      }
      scrollToOffset({
        offset: Math.max(
          0,
          header +
            padding +
            frame.offset -
            (viewport - frame.alignmentLength) *
              Math.min(1, Math.max(0, options.viewPosition ?? 0)) -
            (options.viewOffset ?? 0),
        ),
        animated: options.animated,
      });
    };
    return {
      scrollToOffset,
      recordInteraction,
      scrollToItem({ item, ...options }) {
        const list = latest.current;
        const index =
          (list.numColumns ?? 1) > 1
            ? list.data.findIndex((row) => Array.isArray(row) && row.includes(item))
            : list.data.indexOf(item as T);
        if (index !== -1) scrollToIndex({ ...options, index });
      },
      scrollToIndex,
      scrollToEnd(options) {
        const { layout, header, padding, viewport } = windowState.current;
        pendingAnchor.current = null;
        initialPending.current = false;
        host.runSync(() => {
          // Mount the destination window for an immediate jump, just as
          // scrollToOffset does. The native host retains footer/inset clamping.
          if (!options?.animated) {
            setEndJump(true);
            setOffset(
              Math.max(0, (contentExtent.current ?? header + padding + layout.total) - viewport),
            );
          }
          scroll.current?.scrollToEnd(options);
        });
      },
      unstable_onScroll(event) {
        receiveScroll(event, true);
      },
      unstable_onScrollBeginDrag(event) {
        recordInteraction();
        notifyScrollObserver(latest.current.onScrollBeginDrag, event);
      },
      unstable_onScrollEndDrag(event) {
        notifyScrollObserver(latest.current.onScrollEndDrag, event);
      },
      unstable_onMomentumScrollBegin(event) {
        notifyScrollObserver(latest.current.onMomentumScrollBegin, event);
      },
      unstable_onMomentumScrollEnd(event) {
        notifyScrollObserver(latest.current.onMomentumScrollEnd, event);
      },
      measureLayoutRelativeToContainingList() {
        degraded(
          "C05_LIST_WINDOW",
          "Roku lists calculate their own viewport on layout; the nested-list measurement request is ignored.",
        );
      },
      setState(..._args: unknown[]): never {
        throw new RokuHostError(
          "C05_LIST_INTERNAL_STATE",
          "The window belongs to the renderer. Change list props or use a scroll method.",
        );
      },
      getNativeScrollRef: () => scroll.current,
      getScrollRef: () => scroll.current,
      getScrollResponder: () => scroll.current?.getScrollResponder() ?? null,
      getScrollableNode: () => scroll.current?.getScrollableNode() ?? null,
      flashScrollIndicators: () => scroll.current?.flashScrollIndicators(),
      setNativeProps: (values) => scroll.current?.setNativeProps(values),
      get state() {
        const { first, last } = committedWindow.current;
        return { cellsAroundViewport: { first, last: last - 1 } };
      },
      hasMore: () => committedWindow.current.last < latest.current.data.length,
    };
  }, [scrollToOffset, recordInteraction]);
  // Pull to refresh has no meaning with a remote: these are accepted and never
  // reach the ScrollView.
  const {
    refreshing: _refreshing,
    onRefresh: _onRefresh,
    refreshControl: _refreshControl,
    ...scrollable
  } = props;
  const scrollProps: ScrollViewProps & { ref: typeof scroll } = {
    ...scrollable,
    ref: scroll,
    style: props.style,
    // Keep virtualized rows sized by their cells unless the list asks to stretch.
    contentContainerStyle:
      horizontal && !props.renderScrollComponent
        ? { alignSelf: "flex-start", ...style }
        : props.contentContainerStyle,
    focusable: props.focusable,
    testID: props.testID,
    nativeID: props.nativeID,
    showsVerticalScrollIndicator: horizontal ? false : props.showsVerticalScrollIndicator,
    showsHorizontalScrollIndicator: horizontal ? props.showsHorizontalScrollIndicator : false,
    scrollEventThrottle: props.scrollEventThrottle,
    onLayout(event) {
      const length = (event as { nativeEvent: { layout: { width: number; height: number } } })
        .nativeEvent.layout[dimension];
      if (length > 0) {
        setViewport(length);
        setViewportMeasured(true);
        observeEdges({ viewport: length });
      }
      return props.onLayout?.(event);
    },
    onScroll: receiveScroll,
    onContentSizeChange(width, height) {
      contentExtent.current = horizontal ? width : height;
      observeEdges({ content: contentExtent.current });
      const desired = pendingAnchor.current;
      if (desired != null) scrollToAnchor(desired);
      return props.onContentSizeChange?.(width, height);
    },
    children: createElement(
      Fragment,
      {},
      props.ListHeaderComponent
        ? createElement(
            View,
            {
              style: [horizontal ? { flexShrink: 0 } : undefined, props.ListHeaderComponentStyle],
              onLayout(event) {
                setHeaderMeasured(true);
                setHeader(
                  (event as { nativeEvent: { layout: { width: number; height: number } } })
                    .nativeEvent.layout[dimension],
                );
              },
            },
            boundary(props.ListHeaderComponent),
          )
        : null,
      props.data.length === 0
        ? boundary(props.ListEmptyComponent)
        : createElement(
            Fragment,
            {},
            createElement(View, {
              key: "before",
              style: spacerStyle(dimension, before, first > 0 && unmounted.before),
              onLayout(event) {
                if (props.ListHeaderComponent == null) return;
                // The following cell's committed origin includes the header's
                // outer margins, including percentages resolved by layout.
                const origin = (event as { nativeEvent: { layout: { x: number; y: number } } })
                  .nativeEvent.layout[axis];
                setHeader(origin - padding);
                setHeaderMeasured(true);
              },
            }),
            ...mounted.map((item, local) => {
              const index = first + local,
                key = keys[index];
              return createElement(FlatListCell<T>, {
                key,
                item,
                index,
                cellKey: key,
                previousKey: keys[index - 1],
                horizontal,
                declaredLayout: props.getItemLayout != null,
                updates: separatorUpdates,
                separator: index + 1 < props.data.length ? props.ItemSeparatorComponent : undefined,
                renderItem: props.renderItem,
                extraData: props.extraData,
                measure: measureCell,
              });
            }),
            createElement(View, {
              key: "after",
              style: spacerStyle(dimension, after, last < props.data.length && unmounted.after),
            }),
          ),
      props.ListFooterComponent
        ? createElement(
            View,
            { style: [horizontal ? { flexShrink: 0 } : undefined, props.ListFooterComponentStyle] },
            boundary(props.ListFooterComponent),
          )
        : null,
    ),
  };
  RNR_DIRECT: if (
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
    __RNR_EXPERIMENT_DIRECT_COMMIT__ &&
    props.getItemLayout &&
    !props.renderScrollComponent
  ) {
    coveredCollectionLayouts.set(scrollProps.onLayout!, (rect) => {
      const length = rect[dimension];
      if (length > 0) {
        setViewport(length);
        setViewportMeasured(true);
      }
    });
  }
  return props.renderScrollComponent
    ? props.renderScrollComponent(scrollProps)
    : createElement(ScrollView, scrollProps);
}

interface ViewabilityPair {
  readonly viewabilityConfig?: FlatListProps<unknown>["viewabilityConfig"];
  readonly onViewableItemsChanged?: FlatListProps<unknown>["onViewableItemsChanged"];
}

const FlatListRows = forwardRef(FlatListWindow) as <T>(
  props: FlatListWindowProps<T> & RefAttributes<FlatListHandle>,
) => ReactElement;

/** Match the pinned FlatList's row adapter: item callbacks use original indices,
 * while virtualization, separators, layout and scroll commands address rows. */
function FlatListInner<T>(incoming: FlatListProps<T>, forwardedRef: ForwardedRef<FlatListHandle>) {
  // `viewabilityConfigCallbackPairs` carries one or more configuration and callback pairs.
  // The list tracks one, so the first pair stands in for `viewabilityConfig` and
  // `onViewableItemsChanged`; any others are never called, and that is said once.
  const pairs = (incoming as { viewabilityConfigCallbackPairs?: readonly ViewabilityPair[] | null })
    .viewabilityConfigCallbackPairs;
  const props: FlatListProps<T> =
    pairs == null
      ? incoming
      : {
          ...incoming,
          viewabilityConfig: pairs[0]?.viewabilityConfig ?? incoming.viewabilityConfig,
          onViewableItemsChanged:
            pairs[0]?.onViewableItemsChanged ?? incoming.onViewableItemsChanged,
        };
  if (pairs != null && pairs.length > 1)
    degraded(
      "C05_LIST_VIEWABILITY_PAIRS",
      `FlatList tracks one viewability configuration; viewabilityConfigCallbackPairs has ${pairs.length}, so only the first pair's callback is called.`,
    );
  const data = props.data ?? EMPTY_LIST_DATA;
  const columns = props.numColumns ?? 1;
  if ((props as { inverted?: boolean | null }).inverted === true)
    degraded(
      "C05_LIST_INVERTED",
      "FlatList does not draw inverted lists; the rows are drawn in their normal order. Reverse the data to show the newest last.",
    );
  const mountedColumns = useRef(props.numColumns).current;
  const mountedHorizontal = useRef(props.horizontal === true).current;
  if (mountedHorizontal !== (props.horizontal === true))
    throw new RokuHostError(
      "C05_LIST_AXIS_CHANGE",
      "Changing the collection axis requires a new key prop on FlatList",
    );
  if (!Number.isSafeInteger(columns) || columns < 1)
    throw new RokuHostError("C05_LIST_COLUMNS", "numColumns must be a positive safe integer");
  if (mountedColumns !== props.numColumns)
    throw new RokuHostError(
      "C05_LIST_COLUMNS_CHANGE",
      "Changing numColumns is not supported. Change the key prop on FlatList to remount it",
    );
  if (columns > 1 && props.horizontal)
    throw new RokuHostError("C05_LIST_AXIS", "numColumns does not support horizontal grids");
  if (columns === 1 && props.columnWrapperStyle)
    throw new RokuHostError(
      "C05_LIST_COLUMNS_STYLE",
      "columnWrapperStyle is not supported for single-column lists",
    );
  const configIdentity = viewabilityConfigIdentity(props.viewabilityConfig),
    mountedViewability = useRef({
      configIdentity,
      callback: props.onViewableItemsChanged != null,
    }).current;
  if (
    configIdentity !== mountedViewability.configIdentity ||
    mountedViewability.callback !== (props.onViewableItemsChanged != null)
  )
    throw new RokuHostError(
      "C05_LIST_VIEWABILITY_CHANGE",
      "Changing viewability configuration or callback nullability requires a new key prop on FlatList",
    );
  const rows = useMemo(() => {
    if (columns === 1 || data.length === 0) return EMPTY_LIST_DATA;
    const result: (readonly T[])[] = [];
    for (let index = 0; index < data.length; index += columns)
      result.push(data.slice(index, index + columns));
    return result;
  }, [data, props.extraData, columns]);
  const keyExtractor = useCallback(
    (row: readonly T[], index: number) =>
      row
        .map((item, column) => (props.keyExtractor ?? itemKey)(item, index * columns + column))
        .join(":"),
    [props.keyExtractor, columns],
  );
  const renderItem = useCallback(
    ({ item: row, index, separators }: FlatListRenderItemInfo<readonly T[]>) =>
      createElement(
        View,
        { style: [{ flexDirection: "row" }, props.columnWrapperStyle] },
        ...row.map((item, column) => {
          const element = props.renderItem({ item, index: index * columns + column, separators });
          return element == null ? null : createElement(Fragment, { key: column }, element);
        }),
      ),
    [props.renderItem, props.columnWrapperStyle, columns],
  );
  const getItemLayout = useMemo(
    () =>
      props.getItemLayout
        ? (_rows: readonly (readonly T[])[] | null | undefined, index: number) =>
            props.getItemLayout!(data, index)
        : undefined,
    [props.getItemLayout, data],
  );
  const onViewableItemsChanged = useCallback(
    (info: ViewabilityInfo<readonly T[]>) => {
      const expand = (tokens: readonly ViewToken<readonly T[]>[]): ViewToken<T>[] =>
        tokens.flatMap((token) =>
          token.item.map((item, column) => {
            const index = token.index * columns + column;
            return { ...token, item, index, key: (props.keyExtractor ?? itemKey)(item, index) };
          }),
        );
      return props.onViewableItemsChanged?.({
        viewableItems: expand(info.viewableItems),
        changed: expand(info.changed),
      });
    },
    [props.onViewableItemsChanged, props.keyExtractor, columns],
  );
  if (columns === 1) return createElement(FlatListRows<T>, { ...props, ref: forwardedRef, data });
  return createElement(FlatListRows<readonly T[]>, {
    ...props,
    ref: forwardedRef,
    data: rows,
    onViewableItemsChanged: props.onViewableItemsChanged ? onViewableItemsChanged : undefined,
    keyExtractor,
    renderItem,
    getItemLayout,
  });
}
export const FlatList = forwardRef(FlatListInner) as <T>(
  props: FlatListProps<T> & RefAttributes<FlatListHandle>,
) => ReactElement;
