import { degraded } from "../host/degrade";
import {
  createElement,
  forwardRef,
  Fragment,
  isValidElement,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ForwardedRef,
  type ReactElement,
  type RefAttributes,
} from "react";
import { RokuHostError } from "../scene/sceneGraph.types";
import {
  EMPTY_LIST_DATA,
  FlatList,
  type FlatListHandle,
  type FlatListProps,
  type FlatListSeparators,
  type ViewToken,
  type ViewabilityInfo,
} from "./flatList";
import { itemKey } from "./flatListFrames";
import type { ScrollViewHandle } from "./scrollView";

type DefaultSectionT = { [key: string]: any };
type SeparatorComponent = ComponentType<any> | ReactElement | null | undefined;

export interface SectionBase<ItemT, SectionT = DefaultSectionT> {
  readonly data: readonly ItemT[];
  readonly key?: string;
  readonly renderItem?: SectionListRenderItem<ItemT, SectionT>;
  readonly ItemSeparatorComponent?: SeparatorComponent;
  readonly keyExtractor?: (item: ItemT, index: number) => string;
}
export type SectionListData<ItemT, SectionT = DefaultSectionT> = SectionBase<ItemT, SectionT> &
  SectionT;
export interface SectionListRenderItemInfo<ItemT, SectionT = DefaultSectionT> {
  readonly item: ItemT;
  readonly index: number;
  readonly section: SectionListData<ItemT, SectionT>;
  readonly separators: FlatListSeparators;
}
export type SectionListRenderItem<ItemT, SectionT = DefaultSectionT> = (
  info: SectionListRenderItemInfo<ItemT, SectionT>,
) => ReactElement | null;

/** What `onViewableItemsChanged` reports: items, plus section headers and
 * footers (whose `item` is the section and whose `index` is null). */
export interface SectionViewToken<ItemT, SectionT = DefaultSectionT> {
  readonly item: ItemT | SectionListData<ItemT, SectionT>;
  readonly key: string;
  readonly index: number | null;
  readonly isViewable: boolean;
  readonly section: SectionListData<ItemT, SectionT>;
}

export interface SectionListProps<ItemT, SectionT = DefaultSectionT> extends Omit<
  FlatListProps<unknown>,
  | "data"
  | "renderItem"
  | "keyExtractor"
  | "getItemLayout"
  | "ItemSeparatorComponent"
  | "numColumns"
  | "columnWrapperStyle"
  | "onViewableItemsChanged"
> {
  readonly sections?: readonly SectionListData<ItemT, SectionT>[] | null;
  /** Default renderer for items of sections without their own `renderItem`. */
  readonly renderItem?: SectionListRenderItem<ItemT, SectionT>;
  readonly renderSectionHeader?:
    ((info: { section: SectionListData<ItemT, SectionT> }) => ReactElement | null) | null;
  readonly renderSectionFooter?:
    ((info: { section: SectionListData<ItemT, SectionT> }) => ReactElement | null) | null;
  /** Between items of one section; a section's own value wins. */
  readonly ItemSeparatorComponent?: SeparatorComponent;
  /** Above the first and below the last item of every non-empty section. */
  readonly SectionSeparatorComponent?: SeparatorComponent;
  readonly keyExtractor?: (item: ItemT, index: number) => string;
  /** `index` counts a header and a footer slot for every section, as upstream. */
  readonly getItemLayout?: (
    data: readonly SectionListData<ItemT, SectionT>[] | null,
    index: number,
  ) => { length: number; offset: number; index?: number };
  readonly onViewableItemsChanged?:
    | ((info: {
        viewableItems: SectionViewToken<ItemT, SectionT>[];
        changed: SectionViewToken<ItemT, SectionT>[];
      }) => void)
    | null;
  readonly viewabilityConfigCallbackPairs?:
    | readonly {
        readonly viewabilityConfig?: FlatListProps<unknown>["viewabilityConfig"];
        readonly onViewableItemsChanged?: SectionListProps<
          ItemT,
          SectionT
        >["onViewableItemsChanged"];
      }[]
    | null;
  /** Accepted for upstream compatibility. Headers do not stick on Roku. */
  readonly stickySectionHeadersEnabled?: boolean;
  /** Accepted and ignored: there is no pull to refresh on a TV. */
  readonly refreshing?: boolean | null;
  readonly onRefresh?: (() => void) | null;
  /** Inverted lists are not drawn; `true` is ignored with one development warning. */
  readonly inverted?: boolean | null;
}

export interface SectionListHandle {
  readonly props: Readonly<{ sections: readonly unknown[] }>;
  /** Scrolls to a section's header (`itemIndex` 0), one of its items
   * (`itemIndex` 1 is the first item, as upstream) or its footer. */
  scrollToLocation(params: {
    sectionIndex: number;
    itemIndex: number;
    animated?: boolean;
    viewOffset?: number;
    viewPosition?: number;
  }): void;
  recordInteraction(): void;
  getScrollResponder(): ScrollViewHandle | null;
  getScrollableNode(): number | null;
  flashScrollIndicators(): void;
  setNativeProps(props: Readonly<Record<string, unknown>>): void;
  getNativeScrollRef(): ScrollViewHandle | null;
}

interface Row<ItemT, SectionT> {
  readonly kind: "header" | "footer" | "item";
  readonly key: string;
  readonly section: SectionListData<ItemT, SectionT>;
  readonly sectionIndex: number;
  readonly index?: number;
  readonly item?: ItemT;
  /** The row's index when every section has a header and a footer slot. */
  readonly slot: number;
}

interface SeparatorControl {
  highlight(on: boolean): void;
  updateTrailing(props: Readonly<Record<string, unknown>>): void;
}

interface CellProps<ItemT, SectionT> {
  readonly row: Row<ItemT, SectionT>;
  readonly sections: readonly SectionListData<ItemT, SectionT>[];
  readonly renderItem: SectionListRenderItem<ItemT, SectionT>;
  readonly leading: SeparatorComponent;
  readonly trailing: SeparatorComponent;
  readonly previousKey?: string;
  readonly controls: Map<string, SeparatorControl>;
}

const separatorElement = (
  separator: SeparatorComponent,
  props: Readonly<Record<string, unknown>>,
) =>
  separator == null
    ? null
    : isValidElement(separator)
      ? separator
      : createElement(separator, props);

/** One item with the separators around it. Its state belongs to the mounted
 * cell; another cell reaches it only through the registry while it is mounted. */
function SectionItemCell<ItemT, SectionT>(props: CellProps<ItemT, SectionT>) {
  const { row, sections, controls } = props,
    [leadingHighlighted, setLeadingHighlighted] = useState(false),
    [trailingHighlighted, setTrailingHighlighted] = useState(false),
    [leadingOverride, setLeadingOverride] = useState<Readonly<Record<string, unknown>>>({}),
    [trailingOverride, setTrailingOverride] = useState<Readonly<Record<string, unknown>>>({}),
    latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    const control: SeparatorControl = {
      highlight: setTrailingHighlighted,
      updateTrailing: (next) => setTrailingOverride((previous) => ({ ...previous, ...next })),
    };
    controls.set(row.key, control);
    return () => {
      if (controls.get(row.key) === control) controls.delete(row.key);
    };
  }, [controls, row.key]);
  const separators = useMemo<FlatListSeparators>(
    () => ({
      highlight() {
        setLeadingHighlighted(true);
        setTrailingHighlighted(true);
        const { previousKey } = latest.current;
        if (previousKey != null) controls.get(previousKey)?.highlight(true);
      },
      unhighlight() {
        setLeadingHighlighted(false);
        setTrailingHighlighted(false);
        const { previousKey } = latest.current;
        if (previousKey != null) controls.get(previousKey)?.highlight(false);
      },
      updateProps(select, next) {
        const { leading, previousKey, trailing } = latest.current;
        if (select === "leading") {
          if (leading != null) setLeadingOverride((previous) => ({ ...previous, ...next }));
          else if (previousKey != null) controls.get(previousKey)?.updateTrailing(next);
        } else if (trailing != null) setTrailingOverride((previous) => ({ ...previous, ...next }));
      },
    }),
    [controls],
  );
  const index = row.index!,
    data = row.section.data,
    nextSection = sections[row.sectionIndex + 1],
    previousSection = sections[row.sectionIndex - 1];
  return createElement(
    Fragment,
    null,
    separatorElement(props.leading, {
      highlighted: leadingHighlighted,
      leadingItem: data[index - 1],
      leadingSection: previousSection,
      section: row.section,
      trailingItem: row.item,
      trailingSection: nextSection,
      ...leadingOverride,
    }),
    props.renderItem({ item: row.item as ItemT, index, section: row.section, separators }),
    separatorElement(props.trailing, {
      highlighted: trailingHighlighted,
      leadingItem: row.item,
      leadingSection: previousSection,
      section: row.section,
      trailingItem: data[index + 1],
      trailingSection: nextSection,
      ...trailingOverride,
    }),
  );
}

const rowKey = <ItemT, SectionT>(row: Row<ItemT, SectionT>) => row.key;

function SectionListInner<ItemT, SectionT = DefaultSectionT>(
  props: SectionListProps<ItemT, SectionT>,
  forwardedRef: ForwardedRef<SectionListHandle>,
) {
  const {
    sections: incomingSections,
    renderItem,
    renderSectionHeader,
    renderSectionFooter,
    ItemSeparatorComponent,
    SectionSeparatorComponent,
    keyExtractor,
    getItemLayout,
    onViewableItemsChanged: onViewable,
    viewabilityConfigCallbackPairs: pairs,
    stickySectionHeadersEnabled: _sticky,
    refreshing: _refreshing,
    onRefresh: _onRefresh,
    inverted,
    ...rest
  } = props;
  const sections = incomingSections ?? EMPTY_LIST_DATA;
  const currentProps = { ...props, sections };
  const latest = useRef(currentProps);
  latest.current = currentProps;
  if (inverted === true)
    degraded(
      "C05_LIST_INVERTED",
      "SectionList does not draw inverted lists; the rows are drawn in their normal order. Reverse the sections to show the newest last.",
    );
  const list = useRef<FlatListHandle>(null),
    controls = useRef(new Map<string, SeparatorControl>()).current,
    hasHeader = renderSectionHeader != null,
    hasFooter = renderSectionFooter != null;
  // The rows are rebuilt only when the sections change, so a retained cell
  // keeps its row (and skips renderItem) across unrelated renders.
  const { rows, firstRow } = useMemo(() => {
    const result: Row<ItemT, SectionT>[] = [],
      starts: number[] = [];
    let slot = 0;
    sections.forEach((section, sectionIndex) => {
      const sectionKey = section.key || String(sectionIndex),
        extract = section.keyExtractor ?? keyExtractor ?? itemKey;
      starts.push(result.length);
      if (hasHeader)
        result.push({
          kind: "header",
          key: `${sectionKey}:header`,
          section,
          sectionIndex,
          slot,
        });
      slot++;
      section.data.forEach((item, index) =>
        result.push({
          kind: "item",
          key: `${sectionKey}:${extract(item, index)}`,
          section,
          sectionIndex,
          index,
          item,
          slot: slot + index,
        }),
      );
      slot += section.data.length;
      if (hasFooter)
        result.push({ kind: "footer", key: `${sectionKey}:footer`, section, sectionIndex, slot });
      slot++;
    });
    return { rows: result, firstRow: starts };
    // The key extractor is read when the sections change.
  }, [sections, hasHeader, hasFooter]);
  const renderRow = useCallback(
    ({ item: row, index: rowIndex }: { item: Row<ItemT, SectionT>; index: number }) => {
      if (row.kind === "header") return renderSectionHeader?.({ section: row.section }) ?? null;
      if (row.kind === "footer") return renderSectionFooter?.({ section: row.section }) ?? null;
      const render = row.section.renderItem ?? renderItem;
      if (!render)
        throw new RokuHostError(
          "C05_LIST_RENDER_ITEM",
          "SectionList needs renderItem or a renderItem on each section",
        );
      const last = row.index === row.section.data.length - 1,
        itemSeparator = row.section.ItemSeparatorComponent ?? ItemSeparatorComponent;
      return createElement(SectionItemCell<ItemT, SectionT>, {
        row,
        sections,
        renderItem: render,
        leading: row.index === 0 ? SectionSeparatorComponent : undefined,
        trailing: last ? SectionSeparatorComponent : itemSeparator,
        previousKey: rows[rowIndex - 1]?.key,
        controls,
      });
    },
    [
      renderItem,
      renderSectionHeader,
      renderSectionFooter,
      ItemSeparatorComponent,
      SectionSeparatorComponent,
      sections,
      rows,
      controls,
    ],
  );
  const layout = useMemo(
    () =>
      getItemLayout
        ? (_rows: readonly Row<ItemT, SectionT>[] | null | undefined, index: number) =>
            getItemLayout(sections, rows[index]?.slot ?? index)
        : undefined,
    [getItemLayout, sections, rows],
  );
  if (pairs && pairs.length > 1)
    degraded(
      "C05_LIST_VIEWABILITY_PAIRS",
      "SectionList tracks only the first viewability configuration and callback pair.",
    );
  const onViewableItemsChanged = pairs?.[0]?.onViewableItemsChanged ?? onViewable;
  const viewable = useCallback(
    (info: ViewabilityInfo<Row<ItemT, SectionT>>) => {
      const convert = (
        token: ViewToken<Row<ItemT, SectionT>>,
      ): SectionViewToken<ItemT, SectionT> => {
        const { item: row } = token;
        return {
          item: row.kind === "item" ? (row.item as ItemT) : row.section,
          key: row.kind === "item" ? rowKeyOf(row, keyExtractor) : row.key,
          index: row.index ?? null,
          isViewable: token.isViewable,
          section: row.section,
        };
      };
      return onViewableItemsChanged?.({
        viewableItems: info.viewableItems.map(convert),
        changed: info.changed.map(convert),
      });
    },
    [onViewableItemsChanged, keyExtractor],
  );
  useImperativeHandle(
    forwardedRef,
    () => ({
      get props() {
        return latest.current;
      },
      scrollToLocation({ sectionIndex, itemIndex, ...options }) {
        const section = sections[sectionIndex];
        if (
          !section ||
          !Number.isInteger(itemIndex) ||
          itemIndex < 0 ||
          itemIndex > section.data.length + 1 ||
          rows.length === 0
        )
          throw new RokuHostError("C05_LIST_INDEX", "Section location is outside the current data");
        // Slot 0 is the header, then the items, then the footer. A slot whose
        // row is not rendered (no renderer) resolves to the nearest row in its section.
        const start = firstRow[sectionIndex],
          end = (firstRow[sectionIndex + 1] ?? rows.length) - 1,
          offset = hasHeader ? 0 : -1,
          row = Math.min(Math.max(start + itemIndex + offset, start), Math.max(end, start));
        list.current?.scrollToIndex({ index: Math.min(row, rows.length - 1), ...options });
      },
      recordInteraction: () => list.current?.recordInteraction(),
      getNativeScrollRef: () => list.current?.getNativeScrollRef() ?? null,
      getScrollResponder: () => list.current?.getScrollResponder() ?? null,
      getScrollableNode: () => list.current?.getScrollableNode() ?? null,
      flashScrollIndicators: () => list.current?.flashScrollIndicators(),
      setNativeProps: (values) => list.current?.setNativeProps(values),
    }),
    [sections, rows, firstRow, hasHeader],
  );
  return createElement(FlatList<Row<ItemT, SectionT>>, {
    ...rest,
    ref: list,
    data: rows,
    keyExtractor: rowKey,
    renderItem: renderRow,
    getItemLayout: layout,
    viewabilityConfig: pairs?.[0]?.viewabilityConfig ?? rest.viewabilityConfig,
    onViewableItemsChanged: onViewableItemsChanged ? viewable : undefined,
  });
}

const rowKeyOf = <ItemT, SectionT>(
  row: Row<ItemT, SectionT>,
  keyExtractor: ((item: ItemT, index: number) => string) | undefined,
) => (row.section.keyExtractor ?? keyExtractor ?? itemKey)(row.item as ItemT, row.index ?? 0);

/** Upstream SectionList over FlatList: each section becomes a header row, its
 * item rows and a footer row. Sticky headers, `inverted` and pull to refresh
 * are not supported. */
export const SectionList = forwardRef(SectionListInner) as <ItemT, SectionT = DefaultSectionT>(
  props: SectionListProps<ItemT, SectionT> & RefAttributes<SectionListHandle>,
) => ReactElement;
(SectionList as { displayName?: string }).displayName = "RokuSectionList";
