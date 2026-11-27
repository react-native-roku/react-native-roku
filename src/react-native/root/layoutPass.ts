import {
  PAINT_STYLE_KEYS,
  type FlexLayoutTree,
  type LayoutInput,
  type LayoutRect,
  type LayoutStyle,
  type TextMeasure,
} from "../../layout/flexLayout";
import { layoutInlineParagraph } from "../../layout/inlineParagraph";
import { inlineTextRuns, measureInlineText } from "../../layout/inlineText";
import { hasOnlyBuiltinObjectPrototypeFields, sameStyle } from "../../layout/layoutReuse";
import { labelText, type MeasuredLabel } from "../../layout/nativeNodeFields";
import type { PreparedFieldCache } from "../../layout/preparedFields";
import { layoutText } from "../../layout/textLayout";
import type { SceneTreeElement } from "../../renderer/SceneRoot";
import type { NativeRootOptions } from "../nativeRoot.types";
import type { NativeOverrides } from "./nativeOverrides";
import {
  emptyStyle,
  hasLocalPlacement,
  isElement,
  noStyleKeys,
  sameRect,
  textMeasureKey,
  type CommittedPlacements,
  type PlacementScroll,
  type PlacementWalk,
} from "./placementWalk";

export interface LayoutContext {
  readonly options: NativeRootOptions;
  readonly committed: CommittedPlacements;
  readonly overrides: NativeOverrides;
  readonly preparedFields: PreparedFieldCache;
  readonly layoutTree: FlexLayoutTree;
  /** Stable Yoga identity of the scene's synthetic root. */
  readonly sceneKey: object;
}

/** Inputs of a sparse walk after an in-place layout update. */
export interface IncrementalLayout {
  readonly previous: PlacementWalk;
  readonly rectangles: ReadonlyMap<SceneTreeElement, LayoutRect>;
  /** Nodes whose field plans must be planned again. */
  readonly changedBases: ReadonlySet<SceneTreeElement>;
  /** Nodes whose committed props snapshot changed. */
  readonly restyled: ReadonlySet<SceneTreeElement>;
  readonly scrollChanges: ReadonlyMap<SceneTreeElement, PlacementScroll>;
}

/** Geometry of one field preparation and how much of the committed walk it keeps. */
export interface PlannedLayout {
  readonly rectangles: ReadonlyMap<SceneTreeElement, LayoutRect>;
  /** The committed walk to reuse, when the commit keeps its placements. */
  readonly previous?: PlacementWalk;
  /** Committed elements whose props changed, for a reused walk. */
  readonly restyled?: ReadonlySet<SceneTreeElement>;
  /** Present for a sparse walk after an in-place update. */
  readonly incremental?: IncrementalLayout;
  /** The resulting walk may be retained for the next commit. */
  readonly canRetainWalk: boolean;
  readonly entries: readonly (readonly [SceneTreeElement, LayoutInput])[];
  readonly inputs: ReadonlyMap<SceneTreeElement, LayoutInput>;
  readonly styleFor: (entry: SceneTreeElement) => LayoutStyle;
  readonly scrollPositionedByYoga?: ReadonlySet<SceneTreeElement>;
  /** The last text layout of each label measured in this pass. */
  readonly measuredLabels: ReadonlyMap<SceneTreeElement, MeasuredLabel>;
}

/**
 * Layout inputs and geometry for one field preparation. A nonstructural React
 * commit first tries an in-place update of the persistent Yoga tree; otherwise
 * every element's layout input is built, fonts are prepared, and the tree is
 * synchronized as a whole.
 */
export class LayoutPass {
  readonly preparations: Promise<void>[] = [];
  private readonly incremental?: IncrementalLayout;
  private readonly inputs = new Map<SceneTreeElement, LayoutInput>();
  private readonly styles = new Map<SceneTreeElement, LayoutStyle>();
  private scrollPositionedByYoga?: Set<SceneTreeElement>;
  private reusableLayout = true;
  private readonly sceneInput?: LayoutInput;
  private readonly measuredLabels = new Map<SceneTreeElement, MeasuredLabel>();
  private readonly measure: TextMeasure;

  constructor(
    private readonly context: LayoutContext,
    tree: readonly SceneTreeElement[],
    private readonly reactCommit: boolean | undefined,
    private readonly changes: ReadonlySet<SceneTreeElement> | undefined,
  ) {
    this.measure = this.createMeasure();
    // React owns structural edits. Validate authored geometry and live fonts
    // before retaining the committed placements of a nonstructural edit.
    this.incremental = this.update();
    if (!this.incremental)
      this.sceneInput = {
        key: context.sceneKey,
        style: {},
        children: tree.map((entry) => this.build(entry, false)),
      };
  }

  /** Solve geometry once fonts are ready and decide what the walk can reuse. */
  solve(): PlannedLayout {
    const { context, incremental, inputs, measuredLabels } = this;
    const entries = [...inputs.entries()];
    const styleFor = incremental
      ? (entry: SceneTreeElement) => (entry.props.layout?.style ?? emptyStyle) as LayoutStyle
      : (entry: SceneTreeElement) => this.styles.get(entry) ?? emptyStyle;
    const common = {
      entries,
      inputs,
      styleFor,
      scrollPositionedByYoga: this.scrollPositionedByYoga,
      measuredLabels,
    };
    if (incremental)
      return {
        ...common,
        rectangles: incremental.rectangles,
        previous: incremental.previous,
        incremental,
        canRetainWalk: true,
      };
    const canRetainWalk =
      this.reusableLayout &&
      !this.preparations.length &&
      !this.scrollPositionedByYoga &&
      context.overrides.empty;
    const layout = context.layoutTree.layout(
      this.sceneInput!,
      context.options.viewport,
      this.measure,
      {
        // Fonts that just became ready, or an explicit native refresh,
        // can change metrics for unchanged text.
        remeasure: !this.reactCommit || this.preparations.length > 0,
      },
    );
    const rectangles = new Map(entries.map(([element, input]) => [element, layout.get(input)!]));
    // A nonstructural commit whose geometry changed only in leaves can
    // keep the committed placements and revalidate every field plan.
    let previous = canRetainWalk && this.reactCommit ? this.placementFor() : undefined;
    const restyled = previous && this.restyledNodes(previous);
    if (!restyled) previous = undefined;
    if (previous)
      for (const [element, rect] of rectangles) {
        const before = previous.rectangles.get(element);
        if (!before || (!sameRect(before, rect) && element.children.some(isElement))) {
          previous = undefined;
          break;
        }
      }
    return { ...common, rectangles, previous, restyled, canRetainWalk };
  }

  private createMeasure(): TextMeasure {
    const { options } = this.context;
    return (input, width) => {
      const element = input.key as SceneTreeElement;
      if (element.type === "inlineText")
        return layoutInlineParagraph(
          inlineTextRuns(element),
          options.text,
          width,
          Number(element.props.layout?.numberOfLines ?? 0),
        );
      if (element.type === "multiStyleLabel" || element.props.layout?.inlineRaster)
        return measureInlineText(
          inlineTextRuns(element),
          options.text,
          width,
          Number(element.props.layout?.numberOfLines ?? 0),
          element.props.layout?.inlineRaster === true,
        );
      const metrics = options.text.metrics(input.style);
      const result = layoutText(
        input.text ?? "",
        input.style,
        metrics,
        width,
        Number(element.props.layout?.numberOfLines ?? 0),
      );
      // Field planning reuses this when Yoga settles on the measured width.
      this.measuredLabels.set(element, {
        width,
        lineHeight: metrics.lineHeight,
        layout: result,
      });
      return { width: result.width, height: result.height };
    };
  }

  /** Checks that a nonstructural React commit keeps every changed node's
   * placement context, so the committed walk can be partly reused. */
  private placementFor(scrollChanges?: Map<SceneTreeElement, PlacementScroll>) {
    const { committed, options, overrides } = this.context;
    const previous = committed.walk;
    const { changes } = this;
    if (
      !previous ||
      !changes ||
      !overrides.empty ||
      previous.viewport.width !== options.viewport.width ||
      previous.viewport.height !== options.viewport.height ||
      previous.callbacks.some(
        ({ id, rect }) => !sameRect(committed.deliveredLayouts.get(id)?.local, rect),
      )
    )
      return undefined;
    for (const node of changes) {
      const context = previous.parents.get(node);
      const layout = node.props.layout;
      const scroll = layout?.scrollTranslation as readonly number[] | undefined;
      if (
        !context ||
        !hasLocalPlacement(node) ||
        context.pointerEvents !== layout?.pointerEvents ||
        context.importance !== layout?.importantForAccessibility ||
        context.accessibilityElementsHidden !== layout?.accessibilityElementsHidden ||
        context.accessible !== layout?.accessible
      )
        return undefined;
      if (!Object.is(context.scrollX, scroll?.[0]) || !Object.is(context.scrollY, scroll?.[1])) {
        if (!scrollChanges) return undefined;
        scrollChanges.set(node, { scrollX: scroll?.[0], scrollY: scroll?.[1] });
      }
      const id = layout?.id;
      if (typeof id === "string" && committed.placements.get(id)?.handle !== node.handle)
        return undefined;
    }
    return previous;
  }

  /** Compares every committed layout element with its current props, which
   * also catches styles mutated in place. Yoga sees layout changes through
   * the persistent tree; field plans see the rest. zIndex and display also
   * change native sibling order or visibility chains, which need a full walk. */
  private restyledNodes(previous: PlacementWalk) {
    const restyled = new Set<SceneTreeElement>();
    for (const [element, committed] of previous.snapshots) {
      const style = (element.props.layout?.style ?? emptyStyle) as LayoutStyle;
      if (
        committed.style &&
        Object.is(element.props.layout?.numberOfLines, committed.lines) &&
        sameStyle(style, committed.style, noStyleKeys)
      )
        continue;
      if (
        !committed.style ||
        !Object.is(style.zIndex, committed.style.values.zIndex) ||
        !Object.is(style.display, committed.style.values.display)
      )
        return undefined;
      restyled.add(element);
    }
    return restyled;
  }

  /** A nonstructural React commit on a tree whose committed walk can be
   * reused: send only changed styles and text to the persistent Yoga tree
   * and walk only the changed nodes. Unchanged text needs no font
   * preparation; its ready fonts are checked once instead. */
  private update(): IncrementalLayout | undefined {
    const { changes } = this;
    const { options, preparedFields, layoutTree } = this.context;
    if (!this.reactCommit || !changes || !hasOnlyBuiltinObjectPrototypeFields()) return undefined;
    const scrollChanges = new Map<SceneTreeElement, PlacementScroll>();
    const previous = this.placementFor(scrollChanges);
    const fonts = previous?.retained;
    if (!previous || !fonts || fonts.text !== options.text) return undefined;
    const restyled = this.restyledNodes(previous);
    if (!restyled) return undefined;
    const changedBases = new Set(restyled);
    const updates: LayoutInput[] = [];
    for (const element of previous.snapshots.keys()) {
      const label = element.type === "label";
      if (!restyled.has(element)) {
        if (!label || !changes.has(element)) continue;
        const base = previous.bases.get(element);
        if (labelText(element) === preparedFields.retained(element, base)?.content) continue;
      }
      const style = (element.props.layout?.style ?? emptyStyle) as LayoutStyle;
      const committed = previous.snapshots.get(element)!.style!;
      if (label && restyled.has(element) && !sameStyle(style, committed, PAINT_STYLE_KEYS)) {
        // A new text style can need a font that is not ready yet.
        const preparation = options.text.prepare(style);
        if (preparation) {
          void preparation.catch(() => undefined);
          return undefined;
        }
      }
      changedBases.add(element);
      updates.push({
        key: element,
        style,
        children: [],
        ...(label ? { text: labelText(element), measureKey: textMeasureKey(element) } : {}),
      });
    }
    for (const [font, height] of fonts.fonts)
      if (!Object.is(fonts.readLineHeight(font), height)) return undefined;
    const moved = layoutTree.update(updates, options.viewport, this.measure);
    if (!moved) return undefined;
    let rectangles: ReadonlyMap<SceneTreeElement, LayoutRect> = previous.rectangles;
    if (moved.size) {
      const changed = new Map(rectangles);
      rectangles = changed;
      for (const [key, rect] of moved) {
        const element = key as SceneTreeElement;
        // A moved container would also move its decorations and the
        // world bounds of its subtree. Only leaves change in place.
        if (!changed.has(element) || element.children.some(isElement)) return undefined;
        changed.set(element, rect);
        changedBases.add(element);
      }
    }
    return { previous, rectangles, changedBases, restyled, scrollChanges };
  }

  private buildChildren(
    entry: SceneTreeElement,
    baselineAlignment: boolean,
    result: LayoutInput[] = [],
  ): LayoutInput[] {
    for (const child of entry.children) {
      if (child.kind !== "element") continue;
      const props = child.props.layout;
      if (props?.paintWrapper) this.buildChildren(child, baselineAlignment, result);
      else if (!props?.decoration && !props?.resource)
        result.push(this.build(child, baselineAlignment));
    }
    return result;
  }

  private build(entry: SceneTreeElement, ancestorBaseline: boolean): LayoutInput {
    const { options, overrides } = this.context;
    // Complex inline/raster measurement has additional run/lease dependencies.
    // Keep its existing path until separately characterized.
    if (
      entry.type === "multiStyleLabel" ||
      entry.type === "inlineText" ||
      entry.props.layout?.textRaster
    )
      this.reusableLayout = false;
    let style = (entry.props.layout?.style ?? {}) as LayoutStyle;
    const id = entry.props.layout?.id;
    if (typeof id === "string") style = overrides.layoutStyle(id, style);
    const baselineAlignment =
      ancestorBaseline || style.alignItems === "baseline" || style.alignSelf === "baseline";
    if (baselineAlignment && entry.props.layout?.scrollTranslation) {
      // Yoga can derive an ancestor's baseline from this child's position.
      const [x, y] = entry.props.layout.scrollTranslation as readonly [number, number];
      style = {
        ...style,
        ...(typeof style.left === "number" ? { left: style.left + x } : {}),
        ...(typeof style.top === "number" ? { top: style.top + y } : {}),
      };
      (this.scrollPositionedByYoga ??= new Set()).add(entry);
    }
    this.styles.set(entry, style);
    const inline =
      entry.type === "multiStyleLabel" ||
      entry.type === "inlineText" ||
      !!entry.props.layout?.inlineRaster;
    const measuredText =
      entry.type === "label" ||
      entry.type === "multiStyleLabel" ||
      entry.type === "inlineText" ||
      !!entry.props.layout?.textRaster;
    const input: LayoutInput = {
      key: entry,
      ...(measuredText ? { measureKey: textMeasureKey(entry) } : {}),
      style,
      children: measuredText ? [] : this.buildChildren(entry, baselineAlignment),
      ...(inline
        ? {
            text: inlineTextRuns(entry)
              .map((run) => run.text)
              .join(""),
          }
        : measuredText
          ? { text: labelText(entry) }
          : {}),
    };
    this.inputs.set(entry, input);
    if (measuredText)
      for (const fontStyle of inline ? inlineTextRuns(entry).map((run) => run.style) : [style]) {
        const preparation = options.text.prepare(fontStyle);
        if (preparation) {
          this.preparations.push(preparation);
          // A later synchronous build failure may prevent Promise.all.
          // Keep every already-started operation observed either way.
          void preparation.catch(() => undefined);
        }
      }
    return input;
  }
}
