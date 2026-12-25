import { textureDecodeSize, warnTextureReduction } from "../../graphics/textureBounds";
import type { LayoutRect } from "../../layout/flexLayout";
import {
  affineBounds,
  identityAffine,
  nestedMaskSpace,
  sceneWorld,
  type Affine,
  type NestedMaskSpace,
} from "../../layout/affine";
import {
  isMaterialSymbol,
  labelText,
  nativeInlineTextLines,
  nativeNodeFields,
} from "../../layout/nativeNodeFields";
import type { PreparedFieldCache } from "../../layout/preparedFields";
import { surfaceRadii } from "../../graphics/surfaces";
import { gradientFields } from "../../graphics/gradient";
import {
  isRasterText,
  plainBackgroundLayout,
  type SceneTreeElement,
} from "../../renderer/SceneRoot";
import { type SceneFields, type SceneNodeRef, type SceneValue } from "../../scene/sceneGraph.types";
import type { NativePlacement } from "../nativeHostContext";
import type { NativeRootOptions } from "../nativeRoot.types";
import {
  applyModalScope,
  blockFocusOutsideModal,
  contentTextReader,
  paintedAbove,
  resolveRelationships,
  type ModalScope,
} from "./accessibilityScope";
import type { PlannedLayout } from "./layoutPass";
import type { NativeOverrides } from "./nativeOverrides";
import {
  duplicateIds,
  indexPlacementParents,
  isMixedText,
  placementAncestor,
  placementId,
  retainPlacementInputs,
  sameFieldValue,
  snapshotOf,
  type CommittedPlacements,
  type LayoutDelivery,
  type PlacementWalk,
  type PreservedSubtree,
  type RetainedPlacement,
} from "./placementWalk";
import { acquireMask, acquireTextRaster, type RasterPass } from "./textRasters";
import { KeptSubtreeMismatch } from "./keptSubtree";
import { degraded, warnOnce } from "../../host/degrade";
import { displayDensity, snapDisplayFrame, snapDisplayTextOrigin } from "./displayGeometry";
import { fitSystemLabels, type SystemLabelPaint } from "./systemLabel";
import { scaleTextPaint } from "./displayText";
import { canPaintDisplayLabel, prepareDisplayLabel } from "./displayLabel";

export interface FieldContext {
  readonly options: NativeRootOptions;
  readonly committed: CommittedPlacements;
  readonly overrides: NativeOverrides;
  readonly preparedFields: PreparedFieldCache;
  /** Native lines of inline paragraphs, read by the renderer during commit. */
  readonly inlineLines: WeakMap<SceneTreeElement, readonly SceneFields[]>;
}

/** Counters for tests and host benchmarks. They describe work done, not timing. */
export const fieldPlanStatistics = {
  /** Field plans made. */
  plans: 0,
  /** Plans that walked only changed nodes and their ancestry. */
  sparse: 0,
  /** Nodes whose fields were planned. */
  visited: 0,
  /** Plans that kept a walk for the next commit. */
  retained: 0,
  /** Hidden subtrees that kept their last visible plan instead of being planned. */
  preserved: 0,
  /** Shown subtrees that applied the plan they kept while hidden. */
  revived: 0,
  /** Passes made again because a kept subtree came out in a different place. */
  mismatched: 0,
  /** Plans of a commit that only added or removed paint (an image, a border) below elements that stayed. */
  paintEdits: 0,
  /** Plans of a commit that added or removed laid-out elements below elements that stayed. */
  structuralEdits: 0,
};

const sameWorld = (a: Affine | undefined, b: Affine | undefined) =>
  a === b ||
  (!!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index])));

/**
 * Roku places the mask of a MaskGroup nested inside another MaskGroup from
 * the outermost one's origin, not its own: an unadjusted nested mask lands
 * as far up and left as the nested group sits inside the outer one, and its
 * clamped transparent corner hides the lower right of the content (seen on
 * OS 16, Roku Ultra). A nested mask's offset and size are therefore given in
 * the outermost mask's space. This keeps each nested mask's last origin in
 * that space, so a walk that skips it can still move its mask when a node
 * between the two scrolls or moves.
 */
const nestedMaskOrigins = new WeakMap<SceneTreeElement, readonly [number, number]>();

/** Text nodes draw their own text; a walk goes through every other node's children. */
const childrenWalked = (entry: SceneTreeElement) =>
  entry.type !== "label" &&
  entry.type !== "multiStyleLabel" &&
  entry.type !== "inlineText" &&
  !entry.props.layout?.textRaster;

/** Native fields and placements planned for one commit. */
export interface FieldPlan {
  /** Planned fields; with `fieldBase`, only the changed ones. */
  readonly fields: Map<SceneTreeElement, SceneFields>;
  /** Committed fields that `fields` changes, for a sparse walk. */
  readonly fieldBase?: Map<SceneTreeElement, SceneFields>;
  /** Proposed placements; with `local`, only the changed ones. */
  readonly placements: Map<string, NativePlacement>;
  readonly local: boolean;
  readonly callbacks: LayoutDelivery[];
  /** Pending text and mask bitmaps that complete `fields`. */
  readonly rasters: Promise<void>[];
  /** Pending display fonts for the Label paint plan. */
  readonly displayFonts: Promise<void>[];
  /** The walk to retain once this commit is applied. */
  readonly walk?: PlacementWalk;
  /** The commit keeps the committed native tree's structure and order. */
  readonly stableGeometry: boolean;
  /** Identities of placed elements that left the tree in this commit, with `local`. */
  readonly removedIds: ReadonlySet<string>;
  /** The elements below each kept root, which this commit applies as they were. */
  readonly kept: ReadonlyMap<SceneTreeElement, readonly SceneTreeElement[]>;
}

/**
 * Plans native fields and placements from solved geometry. A walk that reuses
 * the committed one visits only changed nodes and their ancestry; skipped
 * descendants keep their fields and move their window bounds when an
 * ancestor scrolled or changed its transform.
 */
export function planFields(
  context: FieldContext,
  tree: readonly SceneTreeElement[],
  layout: PlannedLayout,
  changes: ReadonlySet<SceneTreeElement> | undefined,
  pass: RasterPass,
): FieldPlan {
  const { options, committed, overrides, preparedFields, inlineLines } = context;
  fieldPlanStatistics.plans++;
  const { previous, incremental, canRetainWalk, entries, inputs, styleFor, textFor } = layout;
  const resolution = options.uiResolution;
  const { kept: keptRoots } = layout;
  // Kept subtrees add their own rectangles to the walk's.
  const rectangles: Map<SceneTreeElement, LayoutRect> =
    keptRoots.size > 0
      ? new Map(layout.rectangles)
      : (layout.rectangles as Map<SceneTreeElement, LayoutRect>);
  const prepareNode = preparedFields.begin(options.text);
  // A walk that reuses the committed one leaves skipped nodes' bitmaps alone.
  pass.partial = !!previous;
  const sparseWalk = !!incremental;
  if (sparseWalk) fieldPlanStatistics.sparse++;
  const bases = new Map<SceneTreeElement, SceneFields>();
  const invalidatedBases = incremental?.changedBases;
  const visited = previous ? new Set<SceneTreeElement>() : undefined;
  const placementChanges = new Map<string, NativePlacement>();
  /** Identities of elements that left in this commit: new ones may take them. */
  const removedIds = new Set<string>();
  if (previous && visited && changes) {
    // A changed child's content can supply an ancestor's accessible
    // name. Include the ancestry of every changed field and host prop.
    const includeAncestry = (node: SceneTreeElement) => {
      let current: SceneTreeElement | undefined = node;
      while (current && !visited.has(current)) {
        visited.add(current);
        // Elements added in this commit are not in the committed walk yet.
        current = previous.parents.get(current)?.parent ?? current.parent;
      }
    };
    if (incremental) {
      // React host props are current even when a sibling keeps its rectangle.
      // Only content and paint changes need the placement walk.
      for (const node of incremental.changedBases) includeAncestry(node);
      for (const node of incremental.scrollChanges.keys()) includeAncestry(node);
      // Paint that came or went: its parent plans it again, and what is new plans in full.
      if (incremental.edit) {
        if (incremental.edit.paintOnly) fieldPlanStatistics.paintEdits++;
        else fieldPlanStatistics.structuralEdits++;
        for (const parent of incremental.edit.parents) includeAncestry(parent);
        for (const node of incremental.edit.inserted) visited.add(node);
        // What left frees its identity and its bitmaps.
        for (const node of incremental.edit.removed) {
          pass.plan(node);
          const id = placementId(node);
          if (typeof id === "string") removedIds.add(id);
        }
      }
      const came = new Set([
        ...(incremental.edit?.inserted ?? []),
        ...(incremental.edit?.removed ?? []),
        ...(incremental.edit?.detached ?? []),
      ]);
      for (const node of changes) {
        // What came is planned whole below, changed or not; what went is not planned.
        if (came.has(node)) continue;
        const props = node.props.layout;
        const id = placementId(node);
        if (!props || id === undefined) {
          // Paint has no placement, but its fields come from its own props
          // (a border's thickness, a rounded surface's radii, a mask gate)
          // and its parent's size, so plan it again.
          includeAncestry(node);
          continue;
        }
        const old = committed.placements.get(id)!;
        const accessibility = props.accessibility;
        const focusable = node.props.fields?.focusable ?? props.focusable;
        overrides.declareStyle(id, styleFor(node));
        if (
          accessibility?.label !== old.accessibility?.label ||
          (typeof focusable === "boolean" ? focusable : undefined) !== old.focusable
        ) {
          includeAncestry(node);
        } else {
          placementChanges.set(id, {
            ...old,
            view: props.view,
            nativeTag: props.nativeTag ?? undefined,
            focusEvents: props.focusEvents,
            focusTargets: props.focusTargets,
            accessibility,
          });
        }
      }
    } else {
      for (const node of changes) includeAncestry(node);
      for (const [node, input] of entries) {
        // Other providers may replace fonts or change metrics without
        // a React mutation. Validate their normal field plans.
        const fields = prepareNode(node, input.style, rectangles.get(node)!, input.text);
        bases.set(node, fields);
        if (fields !== previous.bases.get(node)) includeAncestry(node);
      }
    }
  }
  // A sparse walk writes only visited fields. The renderer uses the
  // already-committed map for the rest and publishes its delta after writes.
  let fieldBase = sparseWalk ? previous?.fields : undefined;
  let fields = new Map<SceneTreeElement, SceneFields>(fieldBase ? undefined : previous?.fields);
  const originalPlacements = sparseWalk ? committed.placements : undefined;
  let next = sparseWalk
    ? placementChanges
    : new Map<string, NativePlacement>(previous ? committed.placements : undefined);
  let modal: ModalScope | undefined;
  const references: string[] = [];
  const contentLabels = canRetainWalk
    ? new Map<SceneTreeElement, string>(sparseWalk ? undefined : previous?.contentLabels)
    : undefined;
  if (!sparseWalk && visited && contentLabels)
    for (const node of visited) contentLabels.delete(node);
  const contentText = contentTextReader(
    contentLabels,
    sparseWalk
      ? (entry) => (!visited?.has(entry) ? previous?.contentLabels.get(entry) : undefined)
      : undefined,
  );
  const rasters: Promise<void>[] = [];
  const displayFonts: Promise<void>[] = [];
  let systemLabels: SystemLabelPaint[] | undefined;
  const paintDisplayLabel = (
    entry: SceneTreeElement,
    world: Affine,
    native: Record<string, SceneValue>,
  ) => {
    const paint = prepareDisplayLabel(
      options.text,
      styleFor(entry),
      world,
      native,
      options.viewport.height,
      () => pass.current,
    );
    if (paint) displayFonts.push(paint);
  };
  const callbacks: LayoutDelivery[] = [];
  let lastBackground: SceneFields | undefined;
  // A retained scroll changes world coordinates without changing the
  // descendants' local fields, accessibility relationships or layout.
  const relocate = (entry: SceneTreeElement, parentWorld: Affine, maskRoot?: Affine) => {
    // Text paint includes the shadow inset or a display-scale correction.
    // Semantic bounds come from the authored fields.
    const displayLabel = canPaintDisplayLabel(options.text, entry);
    const committedFields = previous!.fields.get(entry)!;
    const native = (isRasterText(entry) || displayLabel ? previous!.bases : previous!.fields).get(
      entry,
    )!;
    const world = sceneWorld(parentWorld, native);
    if (displayLabel) {
      // Reset the paint-only scale before reapplying it at the new origin.
      const { scale: _paintScale, ...other } = committedFields;
      const paint = { ...other, ...native };
      paintDisplayLabel(entry, world, paint);
      fields.set(entry, paint);
    }
    const origin = entry.type === "maskGroup" ? nestedMaskOrigins.get(entry) : undefined;
    if (origin && maskRoot) {
      const space = nestedMaskSpace(maskRoot, world);
      const offset = native.maskOffset as readonly number[] | undefined;
      if (space && offset && (space.x !== origin[0] || space.y !== origin[1])) {
        fields.set(entry, {
          ...native,
          maskOffset: [offset[0] + space.x - origin[0], offset[1] + space.y - origin[1]],
        });
        nestedMaskOrigins.set(entry, [space.x, space.y]);
      }
    }
    // Paint without a placement moves with its parent's native node, but
    // views inside a mask wrapper still move with the ancestor.
    const id = placementId(entry);
    if (id !== undefined) {
      const placement = next.get(id) ?? originalPlacements!.get(id)!;
      next.set(id, {
        ...placement,
        world,
        global: affineBounds(world, placement.local.width, placement.local.height),
      });
    }
    if (!childrenWalked(entry)) return;
    const childMaskRoot = entry.type === "maskGroup" ? (maskRoot ?? world) : maskRoot;
    for (const child of entry.children)
      if (child.kind === "element") relocate(child, world, childMaskRoot);
  };
  /** Subtrees whose plan this walk keeps, for the next one. */
  const preservedNext = new Map<SceneTreeElement, PreservedSubtree>();
  const keptSnapshots = new Map<SceneTreeElement, ReturnType<typeof snapshotOf>>();
  const mismatched: SceneTreeElement[] = [];
  /** Put a kept subtree's plan into this walk, below a root that is not walked further. */
  const apply = (root: SceneTreeElement, kept: PreservedSubtree, hidden: boolean) => {
    for (const element of kept.elements) {
      fields.set(element, kept.fields.get(element)!);
      const base = kept.bases.get(element);
      if (base) bases.set(element, base);
      const label = kept.labels.get(element);
      if (label !== undefined) contentLabels?.set(element, label);
      const rect = kept.rectangles.get(element);
      if (rect) {
        rectangles.set(element, rect);
        keptSnapshots.set(element, kept.snapshots.get(element)!);
      }
      pass.keep(element);
    }
    for (const [id, placement] of hidden ? kept.hiddenPlacements : kept.placements)
      next.set(id, placement);
    if (!hidden) for (const delivery of kept.callbacks) callbacks.push(delivery);
    preservedNext.set(root, kept.hidden === hidden ? kept : { ...kept, hidden });
    // What a hidden plan holds of the screen as it was shown stays kept below it.
    if (kept.inner) for (const [inner, plan] of kept.inner) preservedNext.set(inner, plan);
    if (hidden) fieldPlanStatistics.preserved++;
    else fieldPlanStatistics.revived++;
  };
  /**
   * Whether a root shown again has the size, the inherited state and the place
   * its kept plan was made for, so that everything below it is as it was. When
   * the root only moved (a scroll, a sibling that came or went), what is below
   * it moved with it: the kept placements are shifted by as much. Returns the
   * kept plan to apply, or undefined when the root came out differently.
   */
  const fitKept = (
    root: SceneTreeElement,
    kept: PreservedSubtree,
    placement: NativePlacement | undefined,
    maskRoot: Affine | undefined,
  ): PreservedSubtree | undefined => {
    const before = kept.root;
    const props = root.props.layout;
    const context = kept.rootContext;
    const rect = rectangles.get(root)!;
    if (
      !placement ||
      kept.rootRect.width !== rect.width ||
      kept.rootRect.height !== rect.height ||
      before.parentID !== placement.parentID ||
      before.accessibilityHidden !== placement.accessibilityHidden ||
      before.pointerEvents !== placement.pointerEvents ||
      !Object.is(context.pointerEvents, props?.pointerEvents) ||
      !Object.is(context.importance, props?.importantForAccessibility) ||
      !Object.is(context.accessibilityElementsHidden, props?.accessibilityElementsHidden) ||
      !Object.is(context.accessible, props?.accessible)
    )
      return undefined;
    const was = before.world,
      now = placement.world;
    if (sameWorld(was, now)) return kept.rootRect === rect ? kept : { ...kept, rootRect: rect };
    // The same linear part, a different origin. Masks inside an outer mask are placed from
    // its origin, which a move of the root changes.
    if (
      (kept.hasMask && maskRoot) ||
      !was ||
      !now ||
      was[0] !== now[0] ||
      was[1] !== now[1] ||
      was[2] !== now[2] ||
      was[3] !== now[3]
    )
      return undefined;
    const dx = now[4] - was[4],
      dy = now[5] - was[5];
    const density = options.text.displayScale;
    if (
      density !== undefined &&
      (!Number.isInteger(dx * density) || !Number.isInteger(dy * density)) &&
      kept.elements.some((node) => canPaintDisplayLabel(options.text, node))
    )
      return undefined;
    const moveAll = (from: ReadonlyMap<string, NativePlacement>) => {
      const moved = new Map<string, NativePlacement>();
      for (const [id, entry] of from) {
        const w = entry.world;
        if (!w) {
          moved.set(id, entry);
          continue;
        }
        const world: Affine = [w[0], w[1], w[2], w[3], w[4] + dx, w[5] + dy];
        moved.set(id, {
          ...entry,
          world,
          global: affineBounds(world, entry.local.width, entry.local.height),
        });
      }
      return moved;
    };
    return {
      ...kept,
      root: placement,
      rootRect: rect,
      placements: moveAll(kept.placements),
      hiddenPlacements: moveAll(kept.hiddenPlacements),
    };
  };
  const walk = (
    entry: SceneTreeElement,
    parentWorld: Affine,
    parent?: LayoutRect,
    parentAccessibilityHidden = false,
    parentPointerHidden = false,
    parentID?: string,
    parentPaintPath: readonly number[] = [],
    siblingIndex = 0,
    parentVisible = true,
    scrolled = false,
    maskRoot?: Affine,
    paintedParent: Affine = parentWorld,
  ) => {
    if (visited && !visited.has(entry)) {
      const kept = keptRoots.get(entry);
      if (kept) {
        const visibleHere =
          parentVisible && entry.hidden !== true && styleFor(entry).display !== "none";
        apply(entry, kept, !visibleHere);
      } else if (scrolled) relocate(entry, parentWorld, maskRoot);
      return;
    }
    const fixedRect = entry.props.layout?.vectorRect;
    const vectorRect =
      fixedRect && (parentVisible ? fixedRect : { x: 0, y: 0, width: 0, height: 0 });
    if (
      !resolution &&
      parent &&
      entry.type === "rectangle" &&
      (entry.props.layout === plainBackgroundLayout || vectorRect) &&
      entry.children.length === 0 &&
      typeof entry.props.fields?.focusable !== "boolean"
    ) {
      if (vectorRect) {
        fields.set(entry, nativeNodeFields(entry, {}, vectorRect, options.text));
      } else {
        const width = Math.max(0, parent.width),
          height = Math.max(0, parent.height);
        if (!lastBackground || lastBackground.width !== width || lastBackground.height !== height)
          lastBackground = nativeNodeFields(entry, {}, { x: 0, y: 0, width, height }, options.text);
        fields.set(entry, lastBackground);
      }
      return;
    }
    fieldPlanStatistics.visited++;
    const paintPath = [...parentPaintPath, Number(styleFor(entry).zIndex ?? 0), siblingIndex];
    const props = entry.props.layout;
    const id = props?.id;
    const declared = {
      pointerEvents: props?.pointerEvents,
      importantForAccessibility: props?.importantForAccessibility,
      accessibilityElementsHidden: props?.accessibilityElementsHidden,
    };
    const presentation = overrides.presentation(id, declared);
    const importance =
      presentation?.importantForAccessibility ?? declared.importantForAccessibility;
    const pointerEvents = presentation?.pointerEvents ?? props?.pointerEvents;
    const pointerHidden =
      parentPointerHidden || pointerEvents === "none" || pointerEvents === "box-none";
    const pointerChildrenHidden =
      parentPointerHidden || pointerEvents === "none" || pointerEvents === "box-only";
    const visible = parentVisible && entry.hidden !== true && styleFor(entry).display !== "none";
    const hideDescendants =
      parentAccessibilityHidden ||
      !visible ||
      importance === "no-hide-descendants" ||
      (presentation?.accessibilityElementsHidden ?? declared.accessibilityElementsHidden) === true;
    const decoration = entry.props.layout?.decoration;
    const thickness = Math.min(
      Number(entry.props.layout?.thickness ?? 0),
      decoration === "Top" || decoration === "Bottom"
        ? (parent?.height ?? 0)
        : (parent?.width ?? 0),
    );
    const border = decoration === "surface" ? Number(entry.props.layout?.border ?? 0) : 0;
    const solvedRect =
      vectorRect ??
      (entry.props.layout?.resource && parent
        ? { x: 0, y: 0, width: parent.width, height: parent.height }
        : decoration && parent
          ? {
              x: decoration === "Right" ? parent.width - thickness : border,
              y: decoration === "Bottom" ? parent.height - thickness : border,
              width:
                decoration === "Left" || decoration === "Right"
                  ? thickness
                  : Math.max(0, parent.width - 2 * border),
              height:
                decoration === "Top" || decoration === "Bottom"
                  ? thickness
                  : Math.max(0, parent.height - 2 * border),
            }
          : rectangles.get(entry)!);
    const focusable = entry.props.fields?.focusable ?? entry.props.layout?.focusable;
    const displayFont =
      textFor && (entry.type === "label" || isMixedText(entry) || isRasterText(entry))
        ? textFor(entry)
        : undefined;
    const style = styleFor(entry);
    const measured = layout.measuredLabels.get(entry);
    const base = displayFont
      ? nativeNodeFields(entry, style, solvedRect, displayFont, measured)
      : (bases.get(entry) ??
        (sparseWalk && !invalidatedBases?.has(entry) ? previous?.bases.get(entry) : undefined) ??
        prepareNode(
          entry,
          styleFor(entry),
          solvedRect,
          sparseWalk
            ? entry.type === "label"
              ? labelText(entry)
              : undefined
            : inputs.get(entry)?.text,
          entry.type === "label" ? layout.measuredLabels.get(entry) : undefined,
        ));
    if (canRetainWalk) bases.set(entry, base);
    const native: Record<string, SceneValue> = {
      ...base,
      ...(typeof focusable === "boolean" ? { focusable } : {}),
    };
    if (entry.props.layout?.limitImageDecode) {
      const viewport = options.viewport;
      if (solvedRect.width <= 0 || solvedRect.height <= 0) {
        // An unlaid-out Poster has no pixels to show. Giving it viewport-sized
        // decode fields would let Roku zoom portrait artwork well past the UI.
        native.uri = "";
      } else {
        const bounds = options.graphics?.textureBounds ?? viewport;
        const target = textureDecodeSize(solvedRect, viewport, bounds);
        if (
          options.graphics?.textureBounds &&
          (target.width < solvedRect.width || target.height < solvedRect.height)
        )
          warnTextureReduction(bounds);
        native.loadWidth = target.width;
        native.loadHeight = target.height;
      }
    }
    const scrollTranslation = entry.props.layout?.scrollTranslation as
      readonly [number, number] | undefined;
    let rect = solvedRect;
    if (
      scrollTranslation &&
      visible &&
      !layout.scrollPositionedByYoga?.has(entry) &&
      (scrollTranslation[0] || scrollTranslation[1])
    ) {
      const [x, y] = scrollTranslation;
      rect = {
        ...solvedRect,
        x: Math.fround(solvedRect.x + Math.fround(x)),
        y: Math.fround(solvedRect.y + Math.fround(y)),
      };
      const translation = native.translation as readonly number[];
      native.translation = [
        translation[0] + (rect.x - solvedRect.x),
        translation[1] + (rect.y - solvedRect.y),
      ];
    }
    // Presentation uses a pixel grid, while measurements and focus keep the
    // authored logical geometry. Track both origins through the same tree.
    const world = sceneWorld(parentWorld, native);
    const paintRect = resolution
      ? snapDisplayFrame(
          world,
          sceneWorld(paintedParent, native),
          paintedParent,
          rect,
          resolution,
          native,
        )
      : rect;
    const paintWorld = resolution ? sceneWorld(paintedParent, native) : world;
    if (entry.type === "inlineText") {
      const lines = nativeInlineTextLines(entry, style, paintRect, displayFont ?? options.text);
      inlineLines.set(
        entry,
        !displayFont
          ? lines
          : lines.map((line) => scaleTextPaint({ ...line }, displayFont.density)),
      );
    }
    if (resolution && isMaterialSymbol(entry))
      snapDisplayTextOrigin(paintedParent, resolution, native);
    if (displayFont && entry.type === "label") {
      scaleTextPaint(native, displayFont.density);
      // Yoga chose the lines before pixel snapping. Rounding a shared edge
      // inward must not move a word or a final glyph into an unallocated line.
      // A packaged Label needs its measured width to draw those lines. Keep
      // the snapped clip while allowing its native wrap box the last pixel.
      if (rect.width > paintRect.width && typeof native.font !== "string") {
        const width = Number(native.width);
        native.clippingRect ??= [0, 0, width, Number(native.height)];
        native.width = Math.ceil(rect.width * displayFont.density);
      }
      if (
        options.text.measureSystemLabels &&
        typeof native.font === "string" &&
        visible &&
        native.visible &&
        typeof native.text === "string" &&
        native.text
      ) {
        // Layout already supplied the line. The fixed system face may need
        // measuring, but it must not move a single-line suffix below its clip.
        if (native.numLines === 1) native.wrap = false;
        (systemLabels ??= []).push({
          fields: native,
          font: native.font,
          text: native.text,
          lineHeight: displayFont.metrics(style).lineHeight * displayFont.density,
        });
      }
    } else if (displayFont && entry.type === "multiStyleLabel") {
      scaleTextPaint(native, displayFont.density);
    } else if (visible && canPaintDisplayLabel(options.text, entry)) {
      paintDisplayLabel(entry, world, native);
    }
    const rasterText =
      entry.type !== "multiStyleLabel" &&
      entry.type !== "inlineText" &&
      entry.props.layout?.textRaster;
    if (rasterText) pass.plan(entry);
    if (rasterText && paintRect.width > 0 && paintRect.height > 0) {
      const preparation = acquireTextRaster(
        options,
        pass,
        entry,
        styleFor(entry),
        // Mixed text is drawn from its runs, not from one string.
        entry.props.layout?.inlineRaster
          ? ""
          : sparseWalk
            ? labelText(entry)
            : (inputs.get(entry)?.text ?? ""),
        paintRect,
        native,
        displayFont,
      );
      const paint = resolution
        ? preparation.catch(() => {
            if (pass.current) {
              warnOnce(
                "C04_TEXT_RASTER:display",
                "C04_TEXT_RASTER",
                "A display-size text bitmap could not be drawn. Its text is temporarily unavailable.",
              );
              native.visible = false;
            }
          })
        : preparation;
      rasters.push(paint);
      // A later walk failure can bypass the normal raster join.
      void paint.catch(() => undefined);
    }
    if (resolution && entry.type === "poster" && !rasterText) {
      const mode = entry.props.fields?.loadDisplayMode;
      if (mode === "scaleToFill" || mode === "scaleToFit" || mode === "scaleToZoom") {
        const [sx, sy] = resolution.pixelScale;
        const width = Math.round(
          paintRect.width * Math.hypot(paintWorld[0] * sx, paintWorld[1] * sy),
        );
        const height = Math.round(
          paintRect.height * Math.hypot(paintWorld[2] * sx, paintWorld[3] * sy),
        );
        if (width <= 0 || height <= 0) native.uri = "";
        else {
          native.loadWidth = Math.min(2048, resolution.width, width);
          native.loadHeight = Math.min(2048, resolution.height, height);
        }
      }
    }
    if (entry.type === "effect" && entry.props.layout?.radiusStyle) {
      const inset = Number(entry.props.layout?.insetBorder ?? 0);
      native.borderRadius = surfaceRadii(
        entry.props.layout.radiusStyle,
        paintRect.width + 2 * inset,
        paintRect.height + 2 * inset,
      ).map((radius) => Math.max(0, radius - inset));
    }
    if (entry.type === "effect" && entry.props.layout?.gradient)
      Object.assign(native, gradientFields(entry.props.layout.gradient, rect.width, rect.height));
    let nested: NestedMaskSpace | undefined;
    if (entry.type === "maskGroup") {
      nested = maskRoot ? nestedMaskSpace(maskRoot, paintWorld) : undefined;
      if (nested) nestedMaskOrigins.set(entry, [nested.x, nested.y]);
      else if (nestedMaskOrigins.delete(entry) && entry.props.layout?.composedMask)
        native.maskOffset = [0, 0];
    }
    if (entry.type === "maskGroup" && parent && entry.props.layout?.fillBitmapMask) {
      native.maskSize = [rect.width * (nested?.scaleX ?? 1), rect.height * (nested?.scaleY ?? 1)];
      native.maskOffset = [nested?.x ?? 0, nested?.y ?? 0];
    }
    if (entry.type === "maskGroup" && entry.props.layout?.composedMask !== undefined)
      pass.plan(entry);
    if (entry.type === "maskGroup" && parent && entry.props.layout?.composedMask) {
      const preparation = acquireMask(
        options,
        pass,
        entry,
        entry.props.layout.radiusStyle!,
        paintRect,
        native,
        nested,
        resolution && displayDensity(paintWorld, resolution),
      );
      const paint = resolution
        ? // The readiness deadline in SurfaceClip will keep the content visible
          // behind the ordinary rectangular clip if the native mask is missing.
          preparation.catch(() => undefined)
        : preparation;
      rasters.push(paint);
      void paint.catch(() => undefined);
    }
    if (entry.type === "maskGroup" && parent && entry.props.layout?.corner != null) {
      const corner = Number(entry.props.layout?.corner),
        radius = surfaceRadii(entry.props.layout.radiusStyle!, paintRect.width, paintRect.height)[
          corner
        ];
      native.maskSize = [(257 * radius) / 256, (257 * radius) / 256];
      native.maskOffset = [
        corner === 1 || corner === 2 ? paintRect.width - radius : 0,
        corner === 2 || corner === 3 ? paintRect.height - radius : 0,
      ];
      // A zero-radius corner samples the opaque clamped half-plane.
      // Keep its bitmap loaded so later radius changes preserve readiness.
      if (!radius)
        native.maskOffset = [
          corner === 1 || corner === 2 ? paintRect.width + 257 : -paintRect.width - 257,
          corner === 2 || corner === 3 ? paintRect.height + 257 : -paintRect.height - 257,
        ];
      if (nested) {
        const size = native.maskSize as number[],
          offset = native.maskOffset as number[];
        native.maskSize = [size[0] * nested.scaleX, size[1] * nested.scaleY];
        native.maskOffset = [
          nested.x + offset[0] * nested.scaleX,
          nested.y + offset[1] * nested.scaleY,
        ];
      }
    }
    if (entry.props.layout?.maskReadiness != null)
      native.visible = entry.props.layout.maskReadiness === true;
    // A rounded surface without paint stays out of the frame.
    if (decoration === "surface" && entry.props.fields?.visible === false) native.visible = false;
    // pointerEvents controls touch hit testing, not non-touch/TV focus.
    if (!visible && native.focusable === true) native.focusable = false;
    // A retained walk skips unchanged descendants. When this node's own
    // transform changed, their world bounds still move with it.
    const before = previous?.fields.get(entry);
    const moved =
      !!previous &&
      (!before ||
        !sameFieldValue(before.translation, native.translation) ||
        !sameFieldValue(before.scale, native.scale) ||
        !sameFieldValue(before.rotation, native.rotation) ||
        !sameFieldValue(before.scaleRotateCenter, native.scaleRotateCenter));
    fields.set(entry, native);
    if (typeof id === "string") {
      const global = affineBounds(world, rect.width, rect.height);
      // React Native tolerates two views with one nativeID. The first one placed
      // keeps the id (relations and findNodeHandle resolve to it); a later one is
      // placed and given its SceneGraph node id under a suffixed id.
      const taken = (key: string) => {
        const existing = next.get(key) ?? originalPlacements?.get(key);
        return existing && !removedIds.has(key) && (!previous || existing.handle !== entry.handle)
          ? existing
          : undefined;
      };
      const authoredId = id;
      let placed = authoredId;
      if (taken(authoredId)) {
        degraded(
          "C03_VIEW_ID",
          `Two mounted views have nativeID "${authoredId}". React Native allows this, and so does react-native-roku: the first view keeps the id, and the others get a suffixed SceneGraph id (accessibility relations and findNodeHandle use the first). Give each view its own nativeID to avoid this.`,
        );
        let alias = duplicateIds.get(entry);
        if (!alias || taken(alias))
          for (let count = 2; ; count++) {
            alias = `${authoredId}~${count}`;
            if (!taken(alias) && !removedIds.has(alias)) break;
          }
        duplicateIds.set(entry, alias!);
        placed = alias!;
        native.id = placed;
      } else duplicateIds.delete(entry);
      const accessibility = props?.accessibility;
      if (accessibility && (accessibility.labelledBy.length || accessibility.describedBy.length))
        references.push(placed);
      if (accessibility?.modal && !hideDescendants && !entry.hidden) {
        if (!modal || paintedAbove(paintPath, modal.paintPath)) modal = { id: placed, paintPath };
      }
      next.set(placed, {
        parentID,
        visible,
        modalBlocked: false,
        focusable: typeof native.focusable === "boolean" ? native.focusable : undefined,
        view: props?.view,
        focusEvents: props?.focusEvents,
        local: rect,
        global,
        accessibilityHidden:
          entry.hidden ||
          hideDescendants ||
          importance === "no" ||
          entry.props.layout?.accessible === false,
        accessibility,
        accessibilityLabel: accessibility?.label ?? contentText(entry),
        pointerEvents: pointerHidden ? "none" : pointerEvents,
        world,
        handle: entry.handle,
        node: entry,
        nativeTag: props?.nativeTag ?? undefined,
        focusTargets: props?.focusTargets,
      });
      // A covered native screen gets no layout events: a hidden view has no
      // geometry to report, and the zero rectangle its subtree is given would
      // tell the app it has collapsed. It reports again when shown, if its
      // rectangle differs from the one last published.
      const callback = entry.props.layout?.onLayout;
      if (visible && typeof callback === "function")
        callbacks.push({ id: placed, rect, callback: callback as (event: unknown) => void });
    }
    const keptHere = keptRoots.get(entry);
    if (keptHere) {
      if (!visible) apply(entry, keptHere, true);
      else {
        const fit = fitKept(
          entry,
          keptHere,
          typeof id === "string" ? next.get(placementId(entry)!) : undefined,
          maskRoot,
        );
        if (fit) apply(entry, fit, false);
        else mismatched.push(entry);
      }
      return;
    }
    if (childrenWalked(entry))
      for (const [index, child] of entry.children.entries())
        if (child.kind === "element")
          walk(
            child,
            world,
            rect,
            hideDescendants,
            pointerChildrenHidden,
            typeof id === "string" ? placementId(entry)! : parentID,
            paintPath,
            index,
            visible,
            scrolled || moved || !!incremental?.scrollChanges.has(entry),
            entry.type === "maskGroup" ? (maskRoot ?? paintWorld) : maskRoot,
            paintWorld,
          );
  };
  for (const [index, entry] of tree.entries())
    walk(entry, identityAffine, undefined, false, false, undefined, [], index);
  if (mismatched.length) {
    fieldPlanStatistics.mismatched++;
    throw new KeptSubtreeMismatch(mismatched);
  }
  if (systemLabels)
    displayFonts.push(fitSystemLabels(systemLabels, options.text.measureSystemLabels!));
  // Cross-tree accessibility passes use the complete proposed layout.
  const local = !!originalPlacements && !modal && references.length === 0;
  if (originalPlacements && !local) {
    const complete = new Map(originalPlacements);
    for (const id of removedIds) complete.delete(id);
    for (const [id, placement] of next) complete.set(id, placement);
    next = complete;
  }
  if (modal) applyModalScope(next, modal);
  if (references.length) resolveRelationships(next, references);
  if (fieldBase && modal) {
    const complete = new Map(fieldBase);
    for (const [entry, native] of fields) complete.set(entry, native);
    fields = complete;
    fieldBase = undefined;
  }
  if (modal) blockFocusOutsideModal(fields, next, modal);
  const plan = { fields, placements: next, local, callbacks, rasters, displayFonts };
  let retainedWalk: PlacementWalk | undefined;
  // The fonts of text that came are among those a later commit checks.
  let addedFonts: ReadonlyMap<SceneNodeRef, number> | undefined;
  let fontsReady = true;
  if (incremental?.edit && !incremental.edit.paintOnly) {
    const added = retainPlacementInputs(
      incremental.edit.inserted
        .filter((element) => inputs.has(element))
        .map((element) => [element, styleFor(element)] as const),
      bases,
      preparedFields,
      options.text,
    );
    addedFonts = added?.fonts;
    fontsReady = !!added;
  }
  if (canRetainWalk && fontsReady) {
    const parents =
      previous?.parents ?? indexPlacementParents(fields, !!options.text.preparedFieldFont);
    if (parents)
      retainedWalk = {
        plannedAt: layout.plannedAt,
        preserved: sparseWalk
          ? mergePreserved(
              previous!.preserved,
              preservedNext,
              incremental?.edit?.removed,
              incremental?.rebuilt,
            )
          : preservedNext.size
            ? preservedNext
            : undefined,
        rectangles,
        viewport: { ...options.viewport },
        snapshots: incremental
          ? previous!.snapshots
          : snapshotsOf(entries, previous, layout.restyled, keptSnapshots),
        callbacks,
        fields: fieldBase ?? fields,
        bases: sparseWalk ? previous!.bases : bases,
        parents,
        contentLabels: sparseWalk ? previous!.contentLabels : contentLabels!,
        local: incremental
          ? {
              bases,
              labels: contentLabels!,
              visited: visited!,
              scrollChanges: incremental.scrollChanges,
              snapshots: new Map(
                [
                  ...incremental.restyled,
                  // What was laid out among what came.
                  ...(incremental.edit?.inserted.filter((element) => inputs.has(element)) ?? []),
                ].map((element) => [element, snapshotOf(element)]),
              ),
              edit: incremental.edit,
            }
          : undefined,
        retained: resolution
          ? undefined
          : sparseWalk
            ? withKeptFonts(withAddedFonts(previous?.retained, addedFonts), preservedNext)
            : withKeptFonts(
                retainPlacementInputs(
                  entries.map(([element, input]) => [element, input.style] as const),
                  bases,
                  preparedFields,
                  options.text,
                ),
                preservedNext,
              ),
      };
  }
  if (retainedWalk) fieldPlanStatistics.retained++;
  return {
    ...plan,
    removedIds,
    fieldBase,
    walk: retainedWalk,
    stableGeometry: !!previous && !!changes,
    // A modal rewrites the fields of what is outside it, kept or not.
    kept: new Map(
      modal ? [] : [...preservedNext].map(([root, subtree]) => [root, subtree.elements] as const),
    ),
  };
}

/** What a sparse walk kept or showed, among what the committed walk kept; what went is no longer kept. */
function mergePreserved(
  previous: ReadonlyMap<SceneTreeElement, PreservedSubtree> | undefined,
  next: ReadonlyMap<SceneTreeElement, PreservedSubtree>,
  removed: readonly SceneTreeElement[] | undefined,
  /** Planned again in this walk: a plan kept of it is of the screen as it was before. */
  rebuilt?: ReadonlySet<SceneTreeElement>,
): ReadonlyMap<SceneTreeElement, PreservedSubtree> | undefined {
  if (!next.size && !removed?.length && !rebuilt?.size) return previous;
  const merged = new Map(previous);
  for (const node of removed ?? []) merged.delete(node);
  for (const node of rebuilt ?? []) merged.delete(node);
  for (const [root, plan] of next) merged.set(root, plan);
  return merged.size ? merged : undefined;
}

/** The fonts of text that came stay among those a later commit checks. */
function withAddedFonts(
  retained: RetainedPlacement | undefined,
  added: ReadonlyMap<SceneNodeRef, number> | undefined,
): RetainedPlacement | undefined {
  if (!retained || !added?.size) return retained;
  return { ...retained, fonts: new Map([...retained.fonts, ...added]) };
}

/** The fonts of kept subtrees stay among those a later commit checks. */
function withKeptFonts(
  retained: RetainedPlacement | undefined,
  kept: ReadonlyMap<SceneTreeElement, PreservedSubtree>,
): RetainedPlacement | undefined {
  if (!retained || !kept.size) return retained;
  const fonts = new Map(retained.fonts);
  for (const subtree of kept.values())
    for (const [font, height] of subtree.fonts) fonts.set(font, height);
  return { ...retained, fonts };
}

/** The committed props of every laid-out element, and of those a kept root keeps. */
function snapshotsOf(
  entries: PlannedLayout["entries"],
  previous: PlacementWalk | undefined,
  restyled: ReadonlySet<SceneTreeElement> | undefined,
  kept: ReadonlyMap<SceneTreeElement, ReturnType<typeof snapshotOf>>,
): Map<SceneTreeElement, ReturnType<typeof snapshotOf>> {
  const snapshots = new Map<SceneTreeElement, ReturnType<typeof snapshotOf>>();
  for (const [element] of entries)
    snapshots.set(
      element,
      (previous && !restyled!.has(element) && previous.snapshots.get(element)) ||
        snapshotOf(element),
    );
  for (const [element, snapshot] of kept) snapshots.set(element, snapshot);
  return snapshots;
}

/** Merge a sparse walk's changes into the committed walk it extended. */
export function applyRetainedWalk(walk: PlacementWalk): void {
  if (!walk.local) return;
  const { bases, labels, visited, scrollChanges, snapshots, edit } = walk.local;
  if (edit) {
    for (const node of edit.removed) {
      walk.bases.delete(node);
      walk.contentLabels.delete(node);
      walk.parents.delete(node);
      walk.snapshots.delete(node);
    }
    // The parents of what was added are known, so the next commit can plan from them.
    for (const node of edit.inserted) {
      const parent = node.parent;
      walk.parents.set(node, placementAncestor(node, parent));
    }
  }
  for (const [node, snapshot] of snapshots) walk.snapshots.set(node, snapshot);
  if (scrollChanges)
    for (const [node, scroll] of scrollChanges) Object.assign(walk.parents.get(node)!, scroll);
  for (const [node, fields] of bases) walk.bases.set(node, fields);
  for (const node of visited) walk.contentLabels.delete(node);
  for (const [node, label] of labels) walk.contentLabels.set(node, label);
  walk.local = undefined;
}
