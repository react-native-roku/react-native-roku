import { identityAffine, sceneWorld, type Affine } from "../../layout/affine";
import { styleTransformFields } from "../../layout/transform";
import { displayDensity } from "./displayGeometry";
import { displayText, type DisplayText } from "./displayText";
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
import {
  currentMutationStamp,
  isPaintSubtree,
  isRasterText,
  subtreeElements,
  unchangedSubtreeSize,
  type SceneStructure,
  type SceneTreeElement,
} from "../../renderer/SceneRoot";
import type { NativeRootOptions } from "../nativeRoot.types";
import { preserveSubtree, preserveWithin, sameFonts, sameGeometryStyle } from "./keptSubtree";
import type { NativeOverrides } from "./nativeOverrides";
import {
  emptyStyle,
  hasCrossReferences,
  hasLocalPlacement,
  isElement,
  noStyleKeys,
  placementId,
  sameRect,
  textMeasureKey,
  type CommittedPlacements,
  type StructureEdit,
  type PlacementScroll,
  type PlacementWalk,
  type PreservedSubtree,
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

/**
 * Style that decides where a node's descendants are and how large they appear:
 * all but paint and the display toggle of a node, which is not a change to them.
 */
const placementKeys: Pick<ReadonlySet<string>, "has"> = {
  has: (key) =>
    key === "display" ||
    key === "zIndex" ||
    key === "transform" ||
    (PAINT_STYLE_KEYS.has(key) && key !== "transformOrigin" && key !== "pointerEvents"),
};

const identityOperation = (key: string, value: unknown) =>
  key.startsWith("translate") ||
  (key.startsWith("scale") && value === 1) ||
  ((key.startsWith("rotate") || key.startsWith("skew")) &&
    (value === 0 || value === "0deg" || value === "0rad"));

/** A transform without its translations and the operations that do nothing: a move of the node moves what is below it with it. */
function linearTransform(style: LayoutStyle): string {
  const { transform } = style;
  if (!Array.isArray(transform)) return transform == null ? "[]" : JSON.stringify(transform);
  return JSON.stringify(
    transform.filter(
      (entry) =>
        !entry ||
        typeof entry !== "object" ||
        !Object.entries(entry).every(([key, value]) => identityOperation(key, value)),
    ),
  );
}

/** The paint below a node, which is drawn to its size: backgrounds, borders, resources and clips. */
function paintBelow(node: SceneTreeElement, found: Set<SceneTreeElement>): void {
  for (const child of node.children) {
    if (child.kind !== "element") continue;
    const layout = child.props.layout;
    if (!layout?.decoration && !layout?.resource && !layout?.paintWrapper) continue;
    found.add(child);
    paintBelow(child, found);
  }
}

/** Subtrees smaller than this are planned again rather than kept when only shown. */
const minimumKeptSubtree = 16;

/** Whether the element and everything above it are shown by their props now. */
function shownNow(element: SceneTreeElement): boolean {
  for (let node: SceneTreeElement | undefined = element; node; node = node.parent)
    if (node.hidden === true || node.props.layout?.style?.display === "none") return false;
  return true;
}

/**
 * Whether the node is below the root of a hidden subtree whose plan is kept, and that
 * stays hidden: a root that this commit shows is planned from what changed in it.
 */
function insidePreserved(walk: PlacementWalk, node: SceneTreeElement): boolean {
  const { preserved } = walk;
  if (!preserved) return false;
  // Most nodes asked about (every node of a page that was removed) are in none of them.
  let inside = hiddenInside.get(preserved);
  if (!inside) {
    inside = new Set();
    for (const kept of preserved.values())
      if (kept.hidden) for (const element of kept.fields.keys()) inside.add(element);
    hiddenInside.set(preserved, inside);
  }
  if (!inside.has(node)) return false;
  for (const [root, kept] of preserved)
    if (kept.hidden && kept.fields.has(node) && !shownNow(root)) return true;
  return false;
}

/** The elements below the hidden roots of a walk's kept subtrees, by the map that holds them. */
const hiddenInside = new WeakMap<object, Set<SceneTreeElement>>();

/** Inputs of a sparse walk after an in-place layout update. */
export interface IncrementalLayout {
  readonly previous: PlacementWalk;
  readonly rectangles: ReadonlyMap<SceneTreeElement, LayoutRect>;
  /** Nodes whose field plans must be planned again. */
  readonly changedBases: ReadonlySet<SceneTreeElement>;
  /** Nodes whose committed props snapshot changed. */
  readonly restyled: ReadonlySet<SceneTreeElement>;
  readonly scrollChanges: ReadonlyMap<SceneTreeElement, PlacementScroll>;
  /** Elements that came or went below elements that stay. */
  readonly edit?: StructureEdit;
  /**
   * What was built again below a screen this commit shows or hides that could not be kept
   * as it was: all of it is planned, except the clean parts inside it that are kept.
   */
  readonly rebuilt?: ReadonlySet<SceneTreeElement>;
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
  readonly textFor?: (entry: SceneTreeElement) => DisplayText;
  readonly scrollPositionedByYoga?: ReadonlySet<SceneTreeElement>;
  /** The last text layout of each label measured in this pass. */
  readonly measuredLabels: ReadonlyMap<SceneTreeElement, MeasuredLabel>;
  /** The mutation stamp this pass planned the tree at. */
  readonly plannedAt: number;
  /**
   * Subtrees whose descendants this pass did not lay out or plan: hidden, or
   * shown again unchanged. Yoga still holds their nodes; the kept plan applies.
   */
  readonly kept: ReadonlyMap<SceneTreeElement, PreservedSubtree>;
  /** Kept subtrees whose Yoga nodes were not there to keep: the pass is made without them. */
  readonly unkept: ReadonlySet<SceneTreeElement>;
  /** The commit cannot be planned from what changed after all: plan it in full. */
  readonly retry?: boolean;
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
  private readonly sceneInput?: LayoutInput;
  private readonly textProviders = new Map<number, DisplayText>();
  private readonly transforms = new WeakMap<SceneTreeElement, Affine>();
  private readonly measuredLabels = new Map<SceneTreeElement, MeasuredLabel>();
  private readonly measure: TextMeasure;
  private readonly plannedAt = currentMutationStamp();
  private readonly kept = new Map<SceneTreeElement, PreservedSubtree>();
  /** Above zero while building the descendants of a root that must be laid out in full. */
  private unkept = 0;
  /** Above zero while building below a node whose own style changed what lies below it. */
  private shifted = 0;
  /** Kept plans of the roots being built, innermost last: what changed below them is only part of them. */
  private readonly sources: PreservedSubtree[] = [];
  /**
   * A commit that added or removed laid-out elements, planned from what changed: only the
   * path to what changed and its siblings are built, and every clean subtree is retained.
   */
  private readonly sparse?: {
    readonly previous: PlacementWalk;
    readonly edit: StructureEdit;
    readonly restyled: ReadonlySet<SceneTreeElement>;
    /** Elements shown or hidden in this commit, kept as they were or not at all. */
    readonly toggled: ReadonlySet<SceneTreeElement>;
    readonly scrollChanges: Map<SceneTreeElement, PlacementScroll>;
  };
  /** Above zero while building below a screen shown or hidden in a sparse commit that is planned again. */
  private rebuilding = 0;
  /** The elements built below such a screen, and the screen: the walk plans every one. */
  private readonly rebuilt = new Set<SceneTreeElement>();
  /** The roots kept below it: the walk visits each, for its own placement. */
  private readonly keptBelow = new Set<SceneTreeElement>();
  private readonly retainedRoots = new Set<SceneTreeElement>();

  constructor(
    private readonly context: LayoutContext,
    private readonly tree: readonly SceneTreeElement[],
    private readonly reactCommit: boolean | undefined,
    private readonly changes: ReadonlySet<SceneTreeElement> | undefined,
    /** Roots that must be laid out and planned in full this time. */
    private readonly unkeep: ReadonlySet<SceneTreeElement> = new Set(),
    /** The commit before this one was never applied, and `changes` includes what it changed. */
    private readonly unapplied = false,
    /** Elements that gained or lost children since the last applied commit. */
    private readonly structure?: SceneStructure,
  ) {
    this.measure = this.createMeasure();
    // React owns structural edits. Validate authored geometry and live fonts
    // before retaining the committed placements of a nonstructural edit.
    this.incremental = this.update();
    if (!this.incremental) this.sparse = this.planStructure();
    if (!this.incremental)
      this.sceneInput = {
        key: context.sceneKey,
        style: {},
        children: tree.map((entry) => this.build(entry, false)),
      };
  }

  /** Solve geometry once fonts are ready and decide what the walk can reuse. */
  solve(): PlannedLayout {
    if (this.sparse) return this.solveSparse();
    const { context, incremental, inputs, measuredLabels } = this;
    const entries = [...inputs.entries()];
    const styleFor = incremental
      ? (entry: SceneTreeElement) => entry.props.layout?.style ?? emptyStyle
      : (entry: SceneTreeElement) => this.styles.get(entry) ?? emptyStyle;
    const common = {
      entries,
      inputs,
      styleFor,
      textFor: context.options.uiResolution ? this.textFor : undefined,
      scrollPositionedByYoga: this.scrollPositionedByYoga,
      measuredLabels,
      plannedAt: this.plannedAt,
      kept: this.kept,
    };
    if (incremental)
      return {
        ...common,
        unkept: new Set<SceneTreeElement>(),
        rectangles: incremental.rectangles,
        previous: incremental.previous,
        incremental,
        canRetainWalk: true,
      };
    const canRetainWalk =
      !this.preparations.length && !this.scrollPositionedByYoga && context.overrides.empty;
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
    // Retained nodes that Yoga had no children for are laid out as leaves.
    const unkept = new Set(
      context.layoutTree.missingRetained.map((input) => input.key as SceneTreeElement),
    );
    // A nonstructural commit whose geometry changed only in leaves can
    // keep the committed placements and revalidate every field plan.
    let previous =
      canRetainWalk && this.reactCommit && !this.structure?.edited.size
        ? this.placementFor()
        : undefined;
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
    return { ...common, unkept, rectangles, previous, restyled, canRetainWalk };
  }

  private transform(entry: SceneTreeElement): Affine {
    const known = this.transforms.get(entry);
    if (known) return known;
    const parent = entry.parent ? this.transform(entry.parent) : identityAffine;
    // Only the linear part determines font density. The final Yoga box
    // determines the transform's translation and pivot later.
    const style = entry.props.layout?.style;
    const fields = style && styleTransformFields(style, { x: 0, y: 0, width: 0, height: 0 });
    const transform = fields ? sceneWorld(parent, fields) : parent;
    this.transforms.set(entry, transform);
    return transform;
  }

  private readonly textFor = (entry: SceneTreeElement): DisplayText => {
    const { options } = this.context;
    const density =
      displayDensity(this.transform(entry), options.uiResolution!) || options.uiResolution!.scale;
    let provider = this.textProviders.get(density);
    if (!provider) this.textProviders.set(density, (provider = displayText(options.text, density)));
    return provider;
  };

  private createMeasure(): TextMeasure {
    const { options } = this.context;
    return (input, width) => {
      const element = input.key as SceneTreeElement;
      const text = options.uiResolution ? this.textFor(element) : options.text;
      if (element.type === "inlineText")
        return layoutInlineParagraph(
          inlineTextRuns(element),
          text,
          width,
          Number(element.props.layout?.numberOfLines ?? 0),
        );
      if (element.type === "multiStyleLabel" || element.props.layout?.inlineRaster)
        return measureInlineText(
          inlineTextRuns(element),
          text,
          width,
          Number(element.props.layout?.numberOfLines ?? 0),
          element.props.layout?.inlineRaster === true,
        );
      const metrics = text.metrics(input.style);
      const result = layoutText(
        input.text ?? "",
        input.style,
        metrics,
        width,
        Number(element.props.layout?.numberOfLines ?? 0),
        element.props.layout?.ellipsizeMode,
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
      // Snapped fields and fonts depend on all ancestor transforms. Plan
      // them together on a density-aware root while Yoga keeps its own cache.
      options.uiResolution ||
      !previous ||
      !changes ||
      // Elements that gained or lost children plan from what changed only when it was paint.
      (this.structure?.edited.size && !this.structureEdit(previous)) ||
      !overrides.empty ||
      previous.viewport.width !== options.viewport.width ||
      previous.viewport.height !== options.viewport.height ||
      previous.callbacks.some(
        ({ id, rect }) => !sameRect(committed.deliveredLayouts.get(id)?.local, rect),
      )
    )
      return undefined;
    // What came in this commit, or in one still in flight, is planned whole, changed or not;
    // what went is not planned at all, though it changed before it went.
    const edit = this.structure?.edited.size ? this.structureEdit(previous) : undefined;
    const came = edit ? new Set([...edit.inserted, ...edit.removed, ...edit.detached]) : undefined;
    for (const node of changes) {
      if (came?.has(node)) continue;
      // A node inside a kept hidden subtree was not laid out: plan it in full.
      if (previous.preserved && insidePreserved(previous, node)) return undefined;
      const context = previous.parents.get(node);
      const layout = node.props.layout;
      const scroll = layout?.scrollTranslation;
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
      const id = placementId(node);
      if (typeof id === "string" && committed.placements.get(id)?.handle !== node.handle)
        return undefined;
    }
    return previous;
  }

  private editCache?: { previous: PlacementWalk; edit: StructureEdit | undefined };

  /**
   * What the commit added to the tree and took from it below elements the
   * committed walk knows; undefined when it cannot be planned from that, which
   * plans in full.
   */
  private structureEdit(previous: PlacementWalk): StructureEdit | undefined {
    if (this.editCache?.previous === previous) return this.editCache.edit;
    const edit = this.readEdit(previous);
    this.editCache = { previous, edit };
    return edit;
  }

  private readEdit(previous: PlacementWalk): StructureEdit | undefined {
    const { structure } = this;
    if (!structure || !this.tree) return undefined;
    const mounted = (node: SceneTreeElement) => {
      let top = node;
      while (top.parent) top = top.parent;
      return this.tree.includes(top);
    };
    const parents: SceneTreeElement[] = [];
    const inserted: SceneTreeElement[] = [];
    const insertedSet = new Set<SceneTreeElement>();
    let paintOnly = true;
    const unknown: SceneTreeElement[] = [];
    for (const parent of structure.edited) {
      // What is under a removed or never mounted element is not part of the screen.
      if (!mounted(parent)) continue;
      // An element that came in a commit still in flight is planned whole, with what came below it.
      if (!previous.parents.has(parent)) {
        unknown.push(parent);
        continue;
      }
      if (insidePreserved(previous, parent)) return undefined;
      parents.push(parent);
      for (const child of parent.children) {
        if (child.kind !== "element" || previous.parents.has(child)) continue;
        if (!isPaintSubtree(child)) paintOnly = false;
        for (const node of subtreeElements([child])) {
          // A relation or a modal reaches across the screen.
          if (hasCrossReferences(node)) return undefined;
          inserted.push(node);
          insertedSet.add(node);
        }
      }
    }
    for (const parent of unknown) if (!insertedSet.has(parent)) return undefined;
    const removed: SceneTreeElement[] = [];
    for (const root of structure.removed) {
      if (root.parent !== undefined) return undefined;
      for (const node of subtreeElements([root])) {
        if (!previous.parents.has(node)) continue;
        if (hasCrossReferences(node) || insidePreserved(previous, node)) return undefined;
        // What was laid out or placed is more than paint.
        if (previous.snapshots.has(node) || !isPaintSubtree(node)) paintOnly = false;
        removed.push(node);
      }
    }
    // What changed in a commit still in flight and is gone again is not part of the screen.
    const detached: SceneTreeElement[] = [];
    for (const node of this.changes ?? []) if (!mounted(node)) detached.push(node);
    return { parents, inserted, removed, detached, paintOnly };
  }

  /** Compares every committed layout element with its current props, which
   * also catches styles mutated in place. Yoga sees layout changes through
   * the persistent tree; field plans see the rest. zIndex and display also
   * change native sibling order or visibility chains, which need a full walk. */
  private restyleCache?: {
    previous: PlacementWalk;
    restyled: Set<SceneTreeElement>;
    /** Elements whose display changed. */
    toggled: Set<SceneTreeElement>;
    /** Something else that decides where elements are in the native tree changed. */
    reordered: boolean;
  };
  private restyledNodes(previous: PlacementWalk) {
    const found = this.styleChanges(previous);
    // A display toggle needs the screen below it shown or hidden as a whole.
    return found.reordered || found.toggled.size ? undefined : found.restyled;
  }
  /** What changed in the style of everything the committed walk laid out. */
  private styleChanges(previous: PlacementWalk) {
    // A commit asks of the same walk more than once while it finds how to plan.
    if (this.restyleCache?.previous === previous) return this.restyleCache;
    const restyled = new Set<SceneTreeElement>();
    const toggled = new Set<SceneTreeElement>();
    let reordered = false;
    for (const [element, committed] of previous.snapshots) {
      const style = element.props.layout?.style ?? emptyStyle;
      if (
        committed.style &&
        Object.is(element.props.layout?.numberOfLines, committed.lines) &&
        sameStyle(style, committed.style, noStyleKeys) &&
        // A text bitmap is measured and drawn from its text.
        (committed.text === undefined || committed.text === labelText(element))
      )
        continue;
      if (!committed.style || !Object.is(style.zIndex, committed.style.values.zIndex))
        reordered = true;
      else if (!Object.is(style.display, committed.style.values.display)) toggled.add(element);
      restyled.add(element);
    }
    return (this.restyleCache = { previous, restyled, toggled, reordered });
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
    // Only restyled nodes and changed labels need a style or text update;
    // a text bitmap whose text changed is restyled (see restyledNodes).
    for (const element of new Set([...restyled, ...changes])) {
      const snapshot = previous.snapshots.get(element);
      if (!snapshot) {
        // Paint is drawn to its own props (a thickness, a radius) as well as its parent's size.
        const layout = element.props.layout;
        if (layout?.decoration || layout?.resource || layout?.paintWrapper)
          changedBases.add(element);
        continue;
      }
      const label = element.type === "label";
      const measured = label || isRasterText(element);
      if (!restyled.has(element)) {
        if (!label || !changes.has(element)) continue;
        const base = previous.bases.get(element);
        if (labelText(element) === preparedFields.retained(element, base)?.content) continue;
      }
      const style = element.props.layout?.style ?? emptyStyle;
      const committed = snapshot.style!;
      if (measured && restyled.has(element) && !sameStyle(style, committed, PAINT_STYLE_KEYS)) {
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
        ...(measured ? { text: labelText(element), measureKey: textMeasureKey(element) } : {}),
      });
    }
    for (const [font, height] of fonts.fonts)
      if (!Object.is(fonts.readLineHeight(font), height)) return undefined;
    const moved = layoutTree.update(updates, options.viewport, this.measure, this.unapplied);
    if (!moved) return undefined;
    let rectangles: ReadonlyMap<SceneTreeElement, LayoutRect> = previous.rectangles;
    if (moved.size) {
      const changed = new Map(rectangles);
      rectangles = changed;
      for (const [key, rect] of moved) {
        const element = key as SceneTreeElement;
        const before = changed.get(element);
        if (!before) return undefined;
        changed.set(element, rect);
        changedBases.add(element);
        // What is drawn to its size (a background, a border, a clip) is planned again; what is
        // inside it only moves with it, as the walk finds when it plans the container.
        if (before.width !== rect.width || before.height !== rect.height)
          paintBelow(element, changedBases);
      }
    }
    const edit = this.structure?.edited.size ? this.structureEdit(previous) : undefined;
    // What was laid out among what came and went is planned from the layout of the whole screen.
    if (edit && !edit.paintOnly) return undefined;
    return { previous, rectangles, changedBases, restyled, scrollChanges, edit };
  }

  /**
   * A commit that added or removed laid-out elements below elements that stay, when
   * everything else about it can be planned from the committed walk too.
   */
  private planStructure() {
    const { changes, structure } = this;
    const { options } = this.context;
    if (
      !this.reactCommit ||
      !changes ||
      !structure?.edited.size ||
      !hasOnlyBuiltinObjectPrototypeFields()
    )
      return undefined;
    const scrollChanges = new Map<SceneTreeElement, PlacementScroll>();
    const previous = this.placementFor(scrollChanges);
    const fonts = previous?.retained;
    if (!previous || !fonts || fonts.text !== options.text || previous.plannedAt === undefined)
      return undefined;
    const edit = this.structureEdit(previous);
    const { restyled, toggled, reordered } = this.styleChanges(previous);
    if (!edit || reordered) return undefined;
    for (const [font, height] of fonts.fonts)
      if (!Object.is(fonts.readLineHeight(font), height)) return undefined;
    return { previous, edit, restyled, toggled, scrollChanges };
  }

  /** Whether a subtree is as the committed walk planned it, so Yoga keeps it and the walk leaves it. */
  private cleanSibling(entry: SceneTreeElement): boolean {
    const { previous } = this.sparse!;
    if (
      this.unkeep.has(entry) ||
      !previous.fields.has(entry) ||
      !entry.children.some(isElement) ||
      unchangedSubtreeSize(entry, previous.plannedAt!, true) < 0
    )
      return false;
    this.retainedRoots.add(entry);
    return true;
  }

  /**
   * Solve the layout of the path to what changed and plan from the committed walk:
   * what is retained keeps its results, and moves with what is around it.
   */
  private solveSparse(): PlannedLayout {
    const { context, inputs, measuredLabels, preparations } = this;
    const { previous, edit, restyled, scrollChanges } = this.sparse!;
    const entries = [...inputs.entries()];
    const common = {
      entries,
      inputs,
      styleFor: (entry: SceneTreeElement) => entry.props.layout?.style ?? emptyStyle,
      scrollPositionedByYoga: this.scrollPositionedByYoga,
      measuredLabels,
      plannedAt: this.plannedAt,
      kept: this.kept,
    };
    // Fonts that are not ready, or text placed by its scroll, need the whole screen planned.
    if (preparations.length || this.scrollPositionedByYoga)
      return {
        ...common,
        unkept: new Set<SceneTreeElement>(),
        rectangles: new Map<SceneTreeElement, LayoutRect>(),
        canRetainWalk: false,
        retry: true,
      };
    const layout = context.layoutTree.layout(
      this.sceneInput!,
      context.options.viewport,
      this.measure,
      { remeasure: false },
    );
    // A retained root Yoga has no children for has none laid out: it only holds paint, as it did.
    // A kept root it has none for is laid out in full.
    const unkept = new Set<SceneTreeElement>();
    for (const input of context.layoutTree.missingRetained) {
      const element = input.key as SceneTreeElement;
      if (this.kept.has(element)) unkept.add(element);
    }
    const rectangles = new Map(previous.rectangles);
    for (const element of edit.removed) rectangles.delete(element);
    const changedBases = new Set(restyled);
    for (const [element, input] of entries) {
      const rect = layout.get(input)!;
      const before = previous.rectangles.get(element);
      const resized = !!before && (before.width !== rect.width || before.height !== rect.height);
      // What Yoga kept below a root that is another size may be another size too.
      if (this.retainedRoots.has(element) && (!before || resized)) unkept.add(element);
      if (!sameRect(before, rect)) {
        changedBases.add(element);
        // What is drawn to the size of a container that was resized is planned again.
        if (resized) paintBelow(element, changedBases);
      }
      rectangles.set(element, rect);
    }
    for (const node of this.changes!) {
      changedBases.add(node);
      const layoutProps = node.props.layout;
      if (layoutProps?.decoration || layoutProps?.resource || layoutProps?.paintWrapper)
        changedBases.add(node);
    }
    // A screen that is shown or hidden and changed in the same commit is planned again from
    // its root: the placements and fields of what was built there are those of the other state.
    for (const node of this.rebuilt) {
      changedBases.add(node);
      paintBelow(node, changedBases);
    }
    for (const node of this.keptBelow) changedBases.add(node);
    const incremental: IncrementalLayout = {
      previous,
      rectangles,
      changedBases,
      restyled,
      scrollChanges,
      edit,
      ...(this.rebuilt.size ? { rebuilt: this.rebuilt } : {}),
    };
    return {
      ...common,
      unkept,
      rectangles,
      previous,
      incremental,
      canRetainWalk: true,
    };
  }

  /**
   * A hidden subtree behaves like a covered native screen: stays mounted, costs
   * nothing. When it is hidden and nothing in it has changed since its plan was
   * kept, its descendants are neither laid out nor planned: Yoga keeps their
   * nodes and results (see `LayoutInput.retained`), and the walk keeps their
   * plan. A kept subtree that is shown again unchanged, with the same
   * geometry, is no work either; planFields checks that its geometry and
   * context came out the same, and the pass is made again in full if not.
   */
  private keeps(entry: SceneTreeElement, style: LayoutStyle): boolean {
    if (this.sparse) {
      // Below a screen that is planned again, a clean part is kept from a plan of that screen
      // or not at all: what the committed walk has of it is the plan of the other state.
      if (this.rebuilding > 0) {
        const kept = this.keepsAsPlanned(entry, style);
        if (kept) this.keptBelow.add(entry);
        return kept;
      }
      if (!this.sparse.toggled.has(entry)) return this.cleanSibling(entry);
      // What is shown or hidden is kept as it was, with everything below it, or it is planned again.
      if (!entry.children.some(isElement)) return false;
      return this.keepsAsPlanned(entry, style);
    }
    return !this.context.options.uiResolution && this.keepsAsPlanned(entry, style);
  }

  private keepsAsPlanned(entry: SceneTreeElement, style: LayoutStyle): boolean {
    const { committed, overrides, options } = this.context;
    const walk = committed.walk;
    const hidden = style.display === "none";
    const existing = walk?.preserved?.get(entry);
    // A plan made while the root was hidden is not one to show.
    if (existing?.plannedHidden && !hidden) return false;
    if (
      !walk?.retained ||
      walk.plannedAt === undefined ||
      !this.reactCommit ||
      !overrides.empty ||
      this.unkept > 0 ||
      this.shifted > 0 ||
      this.unkeep.has(entry) ||
      !walk.fields.has(entry) ||
      !entry.children.some(isElement) ||
      walk.retained.text !== options.text
    )
      return false;
    // A hidden root, or one kept before, may have changed its own props (a display toggle).
    // A subtree inside a kept one that changed elsewhere is read from that kept plan.
    const source = existing ? undefined : this.sources[this.sources.length - 1];
    const within = source?.fields.has(entry) ? source : undefined;
    const size = unchangedSubtreeSize(
      entry,
      existing?.plannedAt ?? within?.plannedAt ?? walk.plannedAt,
      !existing && !hidden,
    );
    if (size < 0 || (!existing && !hidden && size < minimumKeptSubtree)) return false;
    // A subtree last planned hidden has the zero geometry of a hidden one: kept as that, for as
    // long as it stays hidden and nothing in it changes.
    const plannedHidden =
      hidden && !existing && walk.snapshots.get(entry)?.style?.values.display === "none";
    if (plannedHidden && within) return false;
    const kept =
      existing ??
      (within
        ? preserveWithin(committed, within, entry)
        : preserveSubtree(committed, entry, plannedHidden));
    if (!kept || !sameFonts(committed, kept) || (!hidden && !sameGeometryStyle(style, kept)))
      return false;
    this.kept.set(entry, kept);
    return true;
  }

  /** Whether the node's style came out differently, in what places or scales its descendants. */
  private shiftsDescendants(entry: SceneTreeElement): boolean {
    const committed = this.context.committed.walk?.snapshots.get(entry)?.style;
    if (!committed) return false;
    const style = this.styles.get(entry) ?? emptyStyle;
    return (
      !sameStyle(style, committed, placementKeys) ||
      linearTransform(style) !== linearTransform(committed.values)
    );
  }

  private buildChildrenOf(entry: SceneTreeElement, baselineAlignment: boolean): LayoutInput[] {
    // A kept subtree that did not apply is not worth another try inside it:
    // what moved it moves everything below.
    const unkept = this.unkeep.has(entry);
    if (unkept) this.unkept++;
    // What was kept below a node that was resized, moved or scaled would not fit where it is now:
    // planning it again at once costs less than making the whole pass twice.
    const shifted = this.shiftsDescendants(entry);
    if (shifted) this.shifted++;
    // What is planned for this root, hidden or shown, serves the clean parts below it.
    const preserved = this.context.committed.walk?.preserved?.get(entry);
    const source = preserved?.plannedHidden ? undefined : preserved;
    if (source) this.sources.push(source);
    // A screen shown or hidden that was not kept is planned again, with what is kept inside it.
    const rebuilding = !!this.sparse?.toggled.has(entry);
    if (rebuilding) {
      this.rebuilding++;
      this.rebuilt.add(entry);
    }
    try {
      return this.buildChildren(entry, baselineAlignment);
    } finally {
      if (unkept) this.unkept--;
      if (shifted) this.shifted--;
      if (source) this.sources.pop();
      if (rebuilding) this.rebuilding--;
    }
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
    let style: LayoutStyle = entry.props.layout?.style ?? {};
    const id = entry.props.layout?.id;
    if (typeof id === "string") style = overrides.layoutStyle(id, style);
    const baselineAlignment =
      ancestorBaseline || style.alignItems === "baseline" || style.alignSelf === "baseline";
    if (baselineAlignment && entry.props.layout?.scrollTranslation) {
      // Yoga can derive an ancestor's baseline from this child's position.
      const [x, y] = entry.props.layout.scrollTranslation;
      style = {
        ...style,
        ...(typeof style.left === "number" ? { left: style.left + x } : {}),
        ...(typeof style.top === "number" ? { top: style.top + y } : {}),
      };
      (this.scrollPositionedByYoga ??= new Set()).add(entry);
    }
    this.styles.set(entry, style);
    const skipped = this.keeps(entry, style);
    const inline =
      entry.type === "multiStyleLabel" ||
      entry.type === "inlineText" ||
      !!entry.props.layout?.inlineRaster;
    const measuredText =
      entry.type === "label" ||
      entry.type === "multiStyleLabel" ||
      entry.type === "inlineText" ||
      !!entry.props.layout?.textRaster;
    const displayText = measuredText && options.uiResolution ? this.textFor(entry) : undefined;
    const input: LayoutInput = {
      key: entry,
      ...(measuredText && {
        measureKey: {
          ...textMeasureKey(entry),
          ...(displayText && { density: displayText.density }),
        },
      }),
      style,
      children: measuredText || skipped ? [] : this.buildChildrenOf(entry, baselineAlignment),
      ...(skipped ? { retained: true } : {}),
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
    if (this.rebuilding > 0 && !skipped) this.rebuilt.add(entry);
    if (measuredText)
      for (const fontStyle of inline ? inlineTextRuns(entry).map((run) => run.style) : [style]) {
        const preparation = (displayText ?? options.text).prepare(fontStyle);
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
