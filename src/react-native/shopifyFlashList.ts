import {
  createElement,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentType,
  type ReactElement,
  type RefAttributes,
} from "react";
import { degraded, warnOnce } from "../host/degrade";
import { FlatList, type FlatListHandle, type FlatListProps } from "./flatList";

/**
 * `@shopify/flash-list` on Roku. FlashList 2 needs React Native's new
 * architecture, which Roku does not have, so it refuses to start. This draws
 * the list with react-native-roku's windowed FlatList instead: the same data,
 * renderItem, keyExtractor, columns, header, footer, separators, viewability
 * and end-reached props, and the scroll methods of its ref. The recycling
 * hints (drawDistance, getItemType, overrideItemLayout, recycle pools) are
 * accepted and ignored; masonry layouts throw.
 */
export type RenderTarget = "Cell" | "StickyHeader" | "Measurement";
export const RenderTargetOptions = Object.freeze({
  Cell: "Cell",
  StickyHeader: "StickyHeader",
  Measurement: "Measurement",
} as const);
export interface ListRenderItemInfo<TItem> {
  readonly item: TItem;
  readonly index: number;
  readonly target: RenderTarget;
  readonly extraData?: unknown;
}
export type ListRenderItem<TItem> = (info: ListRenderItemInfo<TItem>) => ReactElement | null;

type Inherited<TItem> = Omit<
  FlatListProps<TItem>,
  "data" | "renderItem" | "onEndReached" | "onStartReached"
>;
export interface FlashListProps<TItem> extends Partial<Inherited<TItem>> {
  readonly data: ReadonlyArray<TItem> | null | undefined;
  readonly renderItem: ListRenderItem<TItem> | null | undefined;
  readonly onEndReached?: (() => void) | null;
  readonly onStartReached?: (() => void) | null;
  /** Called once the first items are drawn. */
  readonly onLoad?: (info: { elapsedTimeInMs: number }) => void;
  // Accepted and ignored: FlatList windows the list itself.
  readonly drawDistance?: number;
  readonly estimatedItemSize?: number;
  readonly getItemType?: (
    item: TItem,
    index: number,
    extraData?: unknown,
  ) => string | number | undefined;
  readonly overrideItemLayout?: (layout: { span?: number }, item: TItem, index: number) => void;
  readonly maxItemsInRecyclePool?: number;
  readonly optimizeItemArrangement?: boolean;
  readonly initialScrollIndexParams?: { readonly viewOffset?: number };
  readonly onCommitLayoutEffect?: () => void;
  readonly refreshing?: boolean | null;
  readonly onRefresh?: (() => void) | null;
  readonly progressViewOffset?: number;
  /** Not available: throws. */
  readonly masonry?: boolean;
}

/** The FlashList ref methods FlatList can provide. */
export interface FlashListRef<TItem> {
  scrollToOffset(params: { offset: number; animated?: boolean }): void;
  scrollToIndex(params: {
    index: number;
    animated?: boolean;
    viewPosition?: number;
    viewOffset?: number;
  }): Promise<void>;
  scrollToItem(params: { item: TItem; animated?: boolean; viewPosition?: number }): void;
  scrollToEnd(params?: { animated?: boolean }): void;
  scrollToTop(params?: { animated?: boolean }): void;
  recordInteraction(): void;
  flashScrollIndicators(): void;
  prepareForLayoutAnimationRender(): void;
  clearLayoutCacheOnUpdate(): void;
  getNativeScrollRef(): unknown;
}

const warnFlashListCallback = () =>
  warnOnce(
    "flash-list-lifecycle",
    "C03_FLASH_LIST_CALLBACK",
    "A FlashList callback failed. The list can continue to mount and update.",
  );

function notifyFlashList<Args extends unknown[]>(
  callback: ((...args: Args) => void) | undefined,
  ...args: Args
): void {
  if (!callback) return;
  try {
    void Promise.resolve(callback(...args)).catch(warnFlashListCallback);
  } catch {
    warnFlashListCallback();
  }
}

function FlashListInner<TItem>(
  props: FlashListProps<TItem>,
  ref: React.ForwardedRef<FlashListRef<TItem>>,
) {
  if (props.masonry)
    degraded(
      "C03_FLASH_LIST",
      "FlashList's masonry layout is not available on Roku; the items are laid out in a grid of numColumns columns with rows of equal height.",
    );
  const {
    data,
    renderItem,
    onEndReached,
    onStartReached,
    onLoad,
    drawDistance: _drawDistance,
    estimatedItemSize: _estimatedItemSize,
    getItemType: _getItemType,
    overrideItemLayout: _overrideItemLayout,
    maxItemsInRecyclePool: _maxItemsInRecyclePool,
    optimizeItemArrangement: _optimizeItemArrangement,
    initialScrollIndexParams: _initialScrollIndexParams,
    onCommitLayoutEffect,
    refreshing: _refreshing,
    onRefresh: _onRefresh,
    progressViewOffset: _progressViewOffset,
    masonry: _masonry,
    ...rest
  } = props;
  const list = useRef<FlatListHandle>(null);
  const items = data ?? [];
  const started = useRef(Date.now());
  const loaded = useRef(false);
  useEffect(() => {
    notifyFlashList(onCommitLayoutEffect);
    if (!loaded.current && items.length > 0) {
      loaded.current = true;
      notifyFlashList(onLoad, { elapsedTimeInMs: Date.now() - started.current });
    }
  });
  // FlatList cannot scroll to a row it has not measured; FlashList can. Jump
  // to the row's estimated offset, let the window measure the rows there, and
  // try again, as FlashList does internally.
  const failure = useRef<{ averageItemLength: number } | undefined>(undefined);
  const scrollToIndex = useCallback(
    async (params: {
      index: number;
      animated?: boolean;
      viewPosition?: number;
      viewOffset?: number;
    }) => {
      for (let tries = 0; tries <= 20; tries++) {
        failure.current = undefined;
        list.current?.scrollToIndex(params);
        const failed = failure.current as { averageItemLength: number } | undefined;
        if (!failed || tries === 20) return;
        list.current?.scrollToOffset({
          offset: failed.averageItemLength * params.index,
          animated: false,
        });
        await new Promise<void>((resolve) => setTimeout(resolve, 16));
      }
    },
    [],
  );
  useImperativeHandle(
    ref,
    () => ({
      scrollToOffset: (params) => list.current?.scrollToOffset(params),
      scrollToIndex: (params) => scrollToIndex(params),
      scrollToItem(params) {
        const index = items.indexOf(params.item);
        if (index >= 0)
          void scrollToIndex({ ...params, index }).catch(() =>
            warnOnce(
              "flash-list-scroll",
              "C05_FLASH_LIST_SCROLL",
              "FlashList could not finish scrolling to the item. The current list remains usable.",
            ),
          );
      },
      scrollToEnd: (params) => list.current?.scrollToEnd(params),
      scrollToTop: (params) => list.current?.scrollToOffset({ offset: 0, ...params }),
      recordInteraction: () => list.current?.recordInteraction(),
      flashScrollIndicators() {},
      prepareForLayoutAnimationRender() {},
      clearLayoutCacheOnUpdate() {},
      getNativeScrollRef: () => list.current?.getNativeScrollRef(),
    }),
    [items, scrollToIndex],
  );
  const render = useCallback(
    (info: { item: TItem; index: number }) =>
      renderItem
        ? renderItem({
            item: info.item,
            index: info.index,
            target: "Cell",
            extraData: rest.extraData,
          })
        : null,
    [renderItem, rest.extraData],
  );
  return createElement(
    FlatList as ComponentType<FlatListProps<TItem> & RefAttributes<FlatListHandle>>,
    {
      ...(rest as Inherited<TItem>),
      ref: list,
      data: items as readonly TItem[],
      renderItem: render,
      onScrollToIndexFailed: (info: { averageItemLength: number }) => {
        failure.current = info;
      },
      onEndReached: onEndReached ? () => onEndReached() : undefined,
      onStartReached: onStartReached ? () => onStartReached() : undefined,
    },
  );
}

export const FlashList = forwardRef(FlashListInner) as <TItem>(
  props: FlashListProps<TItem> & RefAttributes<FlashListRef<TItem>>,
) => ReactElement;
/** Animated values drive FlatList on Roku as on any list. */
export const AnimatedFlashList = FlashList;

/** State kept across renders of one cell; with FlatList cells are not recycled. */
export function useRecyclingState<T>(
  initial: T | (() => T),
  deps: readonly unknown[],
  onReset?: () => void,
): [T, (next: T | ((previous: T) => T)) => void] {
  const [value, setValue] = useState(initial);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setValue(initial);
    notifyFlashList(onReset);
    // The dependencies are the caller's, as in FlashList.
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return [value, setValue];
}

/** State whose change re-lays the list out; FlatList measures each change itself. */
export function useLayoutState<T>(
  initial: T | (() => T),
): [T, (next: T | ((previous: T) => T)) => void] {
  return useState(initial);
}

/** Keys for items mapped inside a cell. */
export function useMappingHelper(): {
  getMappingKey(itemKey: string | number, index: number): string | number;
} {
  return { getMappingKey: (itemKey) => itemKey };
}

export * from "../compatibility/shopifyFlashList";
