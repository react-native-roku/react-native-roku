import { degraded } from "../host/degrade";
import {
  createContext,
  createElement,
  forwardRef,
  useMemo,
  type ForwardedRef,
  type ReactElement,
  type RefAttributes,
} from "react";
import { RokuHostError } from "../scene/sceneGraph.types";
import { FlatList, type FlatListHandle, type FlatListProps } from "./flatList";

export interface VirtualizedListProps<T, D = unknown> extends Omit<
  FlatListProps<T>,
  "data" | "getItemLayout" | "numColumns" | "columnWrapperStyle"
> {
  /** Any collection; only `getItem` and `getItemCount` read it. */
  readonly data?: D;
  /** Returns the item at `index` of `data`. */
  readonly getItem: (data: D, index: number) => T;
  /** Returns the number of items in `data`. */
  readonly getItemCount: (data: D) => number;
  readonly getItemLayout?: (
    data: D | null | undefined,
    index: number,
  ) => { length: number; offset: number; index?: number };
  /** Inverted lists are not drawn; `true` is ignored with one development warning. */
  readonly inverted?: boolean | null;
}

/** Same ref methods as FlatList. */
export type VirtualizedListHandle = FlatListHandle;

/** Upstream VirtualizedList over a custom collection. This one reads every
 * item through `getItem` whenever `data`, the count or `extraData` changes and
 * hands the array to FlatList, which owns the windowing, keys, layout and
 * scrolling. That is fine for TV-scale lists; it is not lazy, so a collection
 * whose `getItem` is expensive for thousands of items should use FlatList over
 * a plain array instead. Change `extraData` when a mutable collection changes
 * without a new `data` identity. */
function VirtualizedListInner<T, D>(
  props: VirtualizedListProps<T, D>,
  ref: ForwardedRef<VirtualizedListHandle>,
) {
  const { data, getItem, getItemCount, getItemLayout, inverted, ...rest } = props;
  if (inverted === true)
    degraded(
      "C05_LIST_INVERTED",
      "VirtualizedList does not draw inverted lists; the rows are drawn in their normal order. Reverse the data to show the newest last.",
    );
  const count = getItemCount(data as D);
  if (!Number.isSafeInteger(count) || count < 0)
    throw new RokuHostError("C05_LIST_COUNT", "getItemCount must return a non-negative integer");
  // The collection counts as changed when `data`, the count or `extraData`
  // changes, so an inline `getItem` does not rebuild the array on every render.
  const items = useMemo(
    () => Array.from({ length: count }, (_, index) => getItem(data as D, index)),
    [data, count, props.extraData],
  );
  const layout = useMemo(
    () =>
      getItemLayout
        ? (_items: readonly T[] | null | undefined, index: number) => getItemLayout(data, index)
        : undefined,
    [getItemLayout, data],
  );
  return createElement(FlatList<T>, { ...rest, ref, data: items, getItemLayout: layout });
}

const VirtualizedListComponent = forwardRef(VirtualizedListInner) as <T = unknown, D = unknown>(
  props: VirtualizedListProps<T, D> & RefAttributes<VirtualizedListHandle>,
) => ReactElement;
export const VirtualizedList = Object.assign(VirtualizedListComponent, {
  contextType: createContext(null),
  getDerivedStateFromProps(_props: unknown, _previous: unknown): never {
    throw new RokuHostError(
      "C05_LIST_INTERNAL_STATE",
      "React Native class window state is incompatible with the Roku list renderer.",
    );
  },
});
(VirtualizedList as { displayName?: string }).displayName = "RokuVirtualizedList";
