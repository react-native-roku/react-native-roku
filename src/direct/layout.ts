import type { LayoutRect, LayoutStyle } from "../layout/flexLayout";
import { siblingMoves } from "../renderer/siblingMoves";
import { resolveYogaStyle } from "../layout/logicalSpacing";
import Yoga, {
  createLayoutConfig,
  setMeasureFunc,
  yogaMemory,
  yogaNodeAddress,
  type YogaNode,
} from "../layout/yoga";
import { RokuHostError } from "../scene/sceneGraph.types";
import { BaselineScopes, type BaselineIndex } from "./baselines";
import { applyChangedStyle } from "./style";

type Measure = (width?: number, height?: number) => { width: number; height: number };
type TextCheck = { width: number; result: ReturnType<Measure> };

const empty: LayoutStyle = Object.freeze({});
// The FlatList wrapper's internal marker is invisible to style setters.
const horizontalCellMarker = Symbol.for("react-native-roku.horizontalCollectionCell");
type CellStyle = LayoutStyle & { [horizontalCellMarker]?: true };

export interface LayoutNode {
  readonly yoga: YogaNode;
  knownCellPointer?: number;
  // Local geometry shared by generated cells with the same definite item.
  itemBox?: typeof hiddenBox;
  /** Independent content root for a fixed item filled after its first layout. */
  contentRoot?: YogaNode;
  parent?: LayoutNode;
  readonly children: LayoutNode[];
  style: CellStyle;
  readonly appliedStyle: Record<string, unknown>;
  rect?: LayoutRect;
  logicalRect?: LayoutRect;
  absoluteX: number;
  absoluteY: number;
  // "children" means only descendants changed. A later edit to this node
  // must promote it to true even if an earlier edit already marked the path.
  dirty: boolean | "children";
  hidden: boolean;
  ownerStyleChanged: boolean;
  hiddenChildren: number;
  /** It has owned a child at some point, so it is not a plain leaf. */
  hadChildren: boolean;
  /** Out of flow with a size and place that depend only on its own style. */
  floating: boolean;
  frozen?: {
    x: number;
    y: number;
    rect: LayoutRect;
    parent?: LayoutNode;
    ownerRect?: LayoutRect;
    ownerStyle: number;
  };
  styleRevision: number;
  percentage: boolean;
  percentageChildren: number;
  measure?: Measure;
  measuredConstraint?: { width?: number; height: number };
  // Yoga 2 does not key every cached size by the owner size it used (percent
  // values, flex basis and margins on measured nodes). Index only the paths
  // to those nodes so a change can invalidate the affected formatting scope.
  sensitive: boolean;
  sensitiveChildren?: Set<LayoutNode>;
  fixedSize: boolean;
  baseline?: BaselineIndex;
  invalidatedAt: number;
}

function mark(node: LayoutNode | undefined) {
  if (!node) return;
  const propagate = !node.dirty && !node.hidden;
  node.dirty = true;
  if (!propagate) return;
  for (let parent = node.parent; parent && !parent.dirty; parent = parent.parent) {
    parent.dirty = "children";
    if (parent.hidden) break;
  }
}

function visibleIndex(parent: LayoutNode, index: number) {
  if (!parent.hiddenChildren) return index;
  if (index === parent.children.length) return index - parent.hiddenChildren;
  let position = index;
  for (let i = 0; i < index; i++) if (parent.children[i].hidden) position--;
  return position;
}

const hiddenBox = { left: 0, top: 0, width: 0, height: 0 };

function hasSensitiveLayout(node: LayoutNode) {
  return node.sensitive || !!node.sensitiveChildren?.size;
}

function indexSensitiveChild(parent: LayoutNode | undefined, child: LayoutNode, add: boolean) {
  while (parent) {
    const before = parent.sensitive || !!parent.sensitiveChildren?.size;
    if (add) (parent.sensitiveChildren ??= new Set()).add(child);
    else parent.sensitiveChildren?.delete(child);
    if ((parent.sensitive || !!parent.sensitiveChildren?.size) === before) break;
    child = parent;
    parent = parent.parent;
  }
}

function updateSensitivity(node: LayoutNode) {
  const style = node.style;
  let needsCorrection =
    node.percentage ||
    (typeof style.flex === "number" && style.flex > 0) ||
    (style.flexBasis != null && style.flexBasis !== "auto");
  if (node.measure) {
    for (const key in style) {
      if (key.startsWith("margin") && style[key] != null && style[key] !== 0) {
        needsCorrection = true;
        break;
      }
    }
  }
  if (node.sensitive === needsCorrection) return;
  node.sensitive = needsCorrection;
  if (!node.sensitiveChildren?.size) indexSensitiveChild(node.parent, node, needsCorrection);
}

// A fully specified box whose inner dimensions cannot depend on a sibling or
// owner. A percentage or flex constraint prevents it from isolating measures.
function fixesSize(style: LayoutStyle) {
  if (
    !(
      typeof style.width === "number" &&
      style.width >= 0 &&
      typeof style.height === "number" &&
      style.height >= 0
    ) ||
    style.flex ||
    style.flexGrow ||
    style.flexShrink ||
    style.flexBasis != null ||
    (style.aspectRatio != null && style.aspectRatio !== "auto")
  )
    return false;
  for (const key in style) {
    if (typeof style[key] === "string" && (style[key] as string).endsWith("%")) return false;
  }
  return true;
}

// An unrelated edit can dirty the root while a fixed box still gives
// its label the same constraints. Check at solve time so a later mutation
// in this commit, including a reparent, can invalidate the path.
function insideUnchangedBox(node: LayoutNode) {
  for (let at: LayoutNode | undefined = node; at; at = at.parent) {
    if (at.dirty || at.hidden || at.sensitive || at.ownerStyleChanged) return false;
    if (at.fixedSize) return true;
  }
  return false;
}

/** A fixed-height child of a nonwrapping column can get a definite width from
 * stretch all the way down from the viewport. Work inside that box cannot
 * change the available space above it. */
function keepsStretchedSize(node: LayoutNode, root: LayoutNode) {
  const style = node.appliedStyle;
  if (
    !node.rect ||
    typeof style.height !== "number" ||
    style.height < 0 ||
    style.minHeight != null ||
    style.maxHeight != null ||
    style.flex ||
    style.flexGrow ||
    style.flexShrink ||
    style.flexBasis != null
  )
    return false;
  for (let child = node; child !== root;) {
    const parent = child.parent;
    if (!parent) return false;
    const owner = parent.appliedStyle;
    const own = child.appliedStyle;
    const alignment = own.alignSelf ?? "auto";
    if (
      child.hidden ||
      child.percentage ||
      own.position === "absolute" ||
      own.aspectRatio != null ||
      own.minWidth != null ||
      own.maxWidth != null ||
      (own.width != null && own.width !== "auto") ||
      (owner.flexDirection !== undefined && owner.flexDirection !== "column") ||
      (owner.flexWrap !== undefined && owner.flexWrap !== "nowrap") ||
      (alignment === "auto" ? (owner.alignItems ?? "stretch") : alignment) !== "stretch"
    )
      return false;
    for (const key in own) if (key.startsWith("margin") && own[key] === "auto") return false;
    child = parent;
  }
  return true;
}

const fixedCellItemFields = new Set([
  "width",
  "height",
  "marginLeft",
  "marginTop",
  "marginRight",
  "marginBottom",
]);

function definiteItem(node: LayoutNode) {
  if (!node.fixedSize || node.hidden || node.measure) return false;
  for (const key in node.appliedStyle) {
    const value = node.appliedStyle[key];
    if (
      !fixedCellItemFields.has(key) ||
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < 0
    )
      return false;
  }
  return true;
}

// A measured leaf with a plain margin uses the same constraints inside an
// unchanged box. Keep percentage and flex constraints on the full Yoga path.
function needsCoveredOwner(node: LayoutNode): boolean {
  if (
    node.sensitive &&
    (!node.measure || node.percentage || node.style.flex || node.style.flexBasis != null)
  )
    return true;
  if (node.sensitiveChildren)
    for (const child of node.sensitiveChildren) if (needsCoveredOwner(child)) return true;
  return false;
}

// Collect disjoint boxes before touching Yoga. If a branch needs its owner
// to position it, discard the tentative roots below that owner and try the
// whole box. Any unresolved branch requires a full covered-screen solve.
function collectCoveredBoxes(node: LayoutNode, boxes: LayoutNode[]): boolean {
  if (!node.dirty || node.hidden) return true;
  if (!node.rect || node.ownerStyleChanged || node.frozen) return false;
  if (node.style[horizontalCellMarker]) {
    // Only independent contents can be finished without leaving dirty
    // wrappers for Back. A change in the row itself still needs the row.
    const item = node.children[0];
    if (
      node.dirty !== "children" ||
      node.children.length !== 1 ||
      !item.contentRoot ||
      !item.rect ||
      item.frozen ||
      node.yoga.isDirty()
    )
      return false;
    boxes.push(item);
    return true;
  }
  if (node.dirty === "children") {
    const start = boxes.length;
    let complete = true;
    for (const child of node.children) {
      if (child.dirty && !collectCoveredBoxes(child, boxes)) {
        complete = false;
        break;
      }
    }
    if (complete && boxes.length > start) return true;
    boxes.length = start;
  }
  const box = node.logicalRect ?? node.rect;
  if (
    !definiteItem(node) ||
    needsCoveredOwner(node) ||
    box.width !== node.appliedStyle.width ||
    box.height !== node.appliedStyle.height ||
    !node.yoga.isDirty()
  )
    return false;
  boxes.push(node);
  return true;
}

const defaultEdges = yogaMemory.rnrDefaultEdges;
const defaultMargin = 1;
const defaultPadding = 2;
const defaultBorder = 4;
const allEdgesDefault = defaultMargin | defaultPadding | defaultBorder;

function defaultEdgeGroups(applied: Record<string, unknown>) {
  let groups = allEdgesDefault;
  for (const key in applied) {
    if (applied[key] == null) continue;
    if (key.startsWith("margin")) groups &= ~defaultMargin;
    else if (key.startsWith("padding")) groups &= ~defaultPadding;
    else if (key.startsWith("border")) groups &= ~defaultBorder;
  }
  return groups;
}

/** The host owns node lifetime. Insert/remove affect Yoga immediately, readback
 * publishes parent-relative rectangles once after all mutations in the turn. */
export class DirectLayout {
  private readonly config = createLayoutConfig();
  readonly root: LayoutNode;
  private readonly moved: LayoutNode[] = [];
  private readonly changedScopes = new Set<LayoutNode>();
  private pendingCellSizes?: Set<LayoutNode>;
  private independentItems?: Set<LayoutNode>;
  private textChecks?: Set<LayoutNode>;
  // An absolutely positioned leaf takes no part in its siblings' flex line and
  // adds nothing to its parent's size. When the commit removes one and adds an
  // identical one, no other box moves, so the parent stays clean and the new
  // leaf takes the old box. Removals wait here until the commit shows whether
  // a twin replaces them.
  private departed?: Map<LayoutNode, LayoutNode[]>;
  private replacements?: { child: LayoutNode; former: LayoutNode; style: CellStyle }[];
  private checkedMeasures?: Map<LayoutNode, TextCheck>;
  /** Nodes inspected in cache invalidation and rectangle readback for the last solve. */
  visits = 0;
  calculations = 0;
  baselineSolves = 0;
  private baselines?: BaselineScopes;
  private lastCovered?: { node: LayoutNode; x: number; y: number };
  measures = 0;
  private lastItemBox?: typeof hiddenBox;
  private readonly paintScale: number;
  constructor(
    private viewport: { width: number; height: number },
    pointScaleFactor = 0,
  ) {
    // Keep Yoga's logical edges for layout events. Apply its physical grid
    // when reading the paint rectangle instead of rounding away that data.
    this.paintScale = pointScaleFactor ? Math.fround(pointScaleFactor) : 0;
    this.root = this.create();
    this.setViewport(viewport);
  }

  create(): LayoutNode {
    // As with scene elements, allocate only the common fields on creation.
    return {
      yoga: this.createYogaNode(),
      children: [],
      style: empty,
      appliedStyle: Object.create(null),
      absoluteX: 0,
      absoluteY: 0,
      dirty: true,
      hidden: false,
      ownerStyleChanged: false,
      hiddenChildren: 0,
      hadChildren: false,
      floating: false,
      styleRevision: 0,
      percentage: false,
      percentageChildren: 0,
      sensitive: false,
      fixedSize: false,
      invalidatedAt: 0,
      parent: undefined,
      rect: undefined,
      logicalRect: undefined,
      frozen: undefined,
      measure: undefined,
      measuredConstraint: undefined,
    };
  }

  private createYogaNode() {
    const node = Yoga.Node.createWithConfig(this.config);
    node.setPositionType(Yoga.POSITION_TYPE_RELATIVE);
    // A Yoga node occupies more than 32 bytes. Addresses above the initial
    // arena fall outside the optional table and use the ordinary lookup.
    if (defaultEdges) defaultEdges[yogaNodeAddress(node) >>> 5] = allEdgesDefault;
    return node;
  }
  setViewport(viewport: { width: number; height: number }) {
    if (!(
      viewport.width > 0 &&
      viewport.height > 0 &&
      Number.isFinite(viewport.width) &&
      Number.isFinite(viewport.height)
    ))
      throw new RokuHostError("C03_VIEWPORT", "Layout requires a finite, positive viewport");
    this.viewport = viewport;
    this.root.yoga.setWidth(viewport.width);
    this.root.yoga.setHeight(viewport.height);
    if (this.root.rect) {
      this.invalidateScope(this.root);
      mark(this.root);
    }
  }
  updateStyle(node: LayoutNode, authoredStyle: CellStyle) {
    const style: CellStyle = resolveYogaStyle(authoredStyle);
    const wasAbsolute = node.appliedStyle.position === "absolute";
    let changed: number;
    try {
      changed = applyChangedStyle(node.yoga, node.appliedStyle, style);
    } catch (error) {
      // A writer can reject a style after another one applied an edge.
      if (defaultEdges) defaultEdges[yogaNodeAddress(node.yoga) >>> 5] = 0;
      throw error;
    }
    if (node.style[horizontalCellMarker] || style[horizontalCellMarker])
      (this.pendingCellSizes ??= new Set()).add(node);
    node.style = style;
    if (changed) {
      if (node.contentRoot) this.joinItem(node);
      if (defaultEdges)
        defaultEdges[yogaNodeAddress(node.yoga) >>> 5] = defaultEdgeGroups(node.appliedStyle);
      if (node.parent?.style[horizontalCellMarker])
        (this.pendingCellSizes ??= new Set()).add(node.parent);
      if (this.baselines || style.alignItems === "baseline" || style.alignSelf === "baseline")
        (this.baselines ??= new BaselineScopes()).styled(node);
      const geometryChanged = (changed & 1) !== 0;
      if (geometryChanged) {
        node.ownerStyleChanged = true;
        node.styleRevision++;
      }
      let percentage = false;
      for (const key in node.appliedStyle) {
        const value = node.appliedStyle[key];
        if (typeof value === "string" && value.endsWith("%")) {
          percentage = true;
          break;
        }
      }
      if (percentage !== node.percentage) {
        node.percentage = percentage;
        if (node.parent) node.parent.percentageChildren += percentage ? 1 : -1;
      }
      const hidden = node !== this.root && style.display === "none";
      if (node.hidden !== hidden) {
        // A display:none child occupies no place in the flex line, including
        // gaps. Detach its root; Yoga retains the active descendants and caches.
        if (hidden && node.rect && !node.dirty && !node.ownerStyleChanged)
          node.frozen = {
            x: node.absoluteX,
            y: node.absoluteY,
            rect: node.rect,
            parent: node.parent,
            ownerRect: node.parent?.rect,
            ownerStyle: node.parent?.styleRevision ?? 0,
          };
        if (this.lastCovered?.node === node) this.lastCovered = undefined;
        node.hidden = hidden;
        const parent = node.parent;
        if (parent) {
          if (hidden) {
            (parent.contentRoot ?? parent.yoga).removeChild(node.yoga);
            parent.hiddenChildren++;
          } else {
            parent.hiddenChildren--;
            const index = parent.children.indexOf(node);
            (parent.contentRoot ?? parent.yoga).insertChild(node.yoga, visibleIndex(parent, index));
          }
        }
        mark(node.parent);
      }
      node.fixedSize = fixesSize(style);
      node.floating = node.appliedStyle.position === "absolute" && !node.percentage;
      updateSensitivity(node);
      // An established out-of-flow box changes its own geometry without
      // changing the space available to its in-flow siblings.
      const staysAbsolute = wasAbsolute && node.appliedStyle.position === "absolute";
      // Detached new nodes have no cached measurements. Insertion will
      // invalidate the parent once the child has an owner.
      if (node.parent || node.rect || this.baselines)
        this.invalidateScope(staysAbsolute && node.rect ? node : (node.parent ?? node));
      if (
        node.rect &&
        node.fixedSize &&
        hasSensitiveLayout(node) &&
        (geometryChanged || !node.frozen)
      )
        this.changedScopes.add(node);
      if (geometryChanged || !node.frozen) mark(node);
      if (node === this.root) this.setViewport(this.viewport);
    }
  }
  setMeasure(node: LayoutNode, measure: Measure) {
    if (node.children.length)
      throw new RokuHostError("C03_TEXT_CHILDREN", "Measured text cannot also own layout children");
    if (node.contentRoot) this.joinItem(node);
    const first = !node.measure;
    node.measure = measure;
    if (node.parent?.style[horizontalCellMarker])
      (this.pendingCellSizes ??= new Set()).add(node.parent);
    this.baselines?.measurement(node);
    updateSensitivity(node);
    if (first)
      setMeasureFunc(node.yoga, (w, wm, h, hm) => {
        this.measures++;
        const checked = this.checkedMeasures?.get(node);
        if (checked) this.checkedMeasures!.delete(node);
        const result =
          checked && wm === Yoga.MEASURE_MODE_EXACTLY && checked.width === w
            ? checked.result
            : node.measure!(
                wm === Yoga.MEASURE_MODE_UNDEFINED ? undefined : w,
                hm === Yoga.MEASURE_MODE_UNDEFINED ? undefined : h,
              );
        if (
          !Number.isFinite(result.width) ||
          !Number.isFinite(result.height) ||
          result.width < 0 ||
          result.height < 0
        )
          throw new RokuHostError(
            "C04_TEXT_METRICS",
            "Text measurement returned invalid dimensions",
          );
        // An exact-width measurement is reusable across a text edit only
        // when every cached measurement for this leaf had that exact width
        // and the callback's height result remains the same.
        const width = wm === Yoga.MEASURE_MODE_EXACTLY ? w : undefined;
        const constraint = node.measuredConstraint;
        if (!constraint) node.measuredConstraint = { width, height: result.height };
        else if (constraint.width !== width || constraint.height !== result.height)
          constraint.width = undefined;
        // A collapsed box has no vertical space for intrinsic text.
        return hm === Yoga.MEASURE_MODE_AT_MOST && h === 0
          ? { width: result.width, height: 0 }
          : result;
      });
    this.markTextDirty(node);
  }
  clearMeasure(node: LayoutNode) {
    node.yoga.unsetMeasureFunc();
    node.measure = undefined;
    if (node.parent?.style[horizontalCellMarker])
      (this.pendingCellSizes ??= new Set()).add(node.parent);
    node.measuredConstraint = undefined;
    this.textChecks?.delete(node);
    this.baselines?.measurement(node);
    updateSensitivity(node);
    this.invalidateScope(node);
    mark(node);
  }
  // Only height-independent text measurements may reuse an exact-width cache.
  markTextDirty(node: LayoutNode, mayKeepBox = false) {
    if (mayKeepBox && node.measuredConstraint?.width !== undefined && !this.baselines) {
      (this.textChecks ??= new Set()).add(node);
      return;
    }
    this.textChecks?.delete(node);
    node.measuredConstraint = undefined;
    node.yoga.markDirty();
    this.invalidateScope(node);
    mark(node);
  }
  /** Reorder the suffix after an already matched prefix. Layout order can
   * differ from native order because of paint wrappers and zIndex. */
  reorder(parent: LayoutNode, start: number, wanted: readonly LayoutNode[]) {
    const positions = new Map<LayoutNode, number>();
    for (let i = start; i < parent.children.length; i++) positions.set(parent.children[i], i);
    const previous = wanted.map((node) => positions.get(node) ?? -1);
    // A covered screen can still own children awaiting retirement. Leave
    // those children attached after the requested prefix until it catches up.
    let retained = 0;
    for (const index of previous) if (index >= 0) retained++;
    if (retained !== positions.size) {
      for (const child of wanted) {
        if (parent.children[start] !== child) this.insert(parent, child, start);
        start++;
      }
      return;
    }
    // Yoga takes numeric indices. Detach the moving children first so that
    // each insertion from the left lands at its final index.
    const moves = siblingMoves(previous);
    for (const i of moves) if (previous[i] >= 0) this.remove(parent, wanted[i]);
    for (let i = moves.length - 1; i >= 0; i--) {
      const at = moves[i];
      this.insert(parent, wanted[at], start + at);
    }
  }

  // Covered preparation can fill an already placed item over several turns.
  // Keep its size and margins in the row. Subsequent child edits then dirty
  // just the contents, which still use Yoga with the same exact dimensions.
  private startItem(node: LayoutNode) {
    const content = this.createYogaNode();
    content.setWidth(node.appliedStyle.width as number);
    content.setHeight(node.appliedStyle.height as number);
    node.contentRoot = content;
    (this.independentItems ??= new Set()).add(node);
  }

  private joinItem(node: LayoutNode) {
    const content = node.contentRoot!;
    let index = 0;
    for (const child of node.children) {
      if (child.hidden) continue;
      content.removeChild(child.yoga);
      node.yoga.insertChild(child.yoga, index++);
    }
    this.releaseContent(node);
    mark(node);
  }

  private releaseContent(node: LayoutNode) {
    this.independentItems!.delete(node);
    if (defaultEdges) defaultEdges[yogaNodeAddress(node.contentRoot!) >>> 5] = 0;
    Yoga.Node.destroy(node.contentRoot!);
    node.contentRoot = undefined;
  }

  insert(parent: LayoutNode, child: LayoutNode, index: number) {
    if (parent.measure)
      throw new RokuHostError("C03_TEXT_CHILDREN", "Measured text cannot also own layout children");
    if (child.parent) this.remove(child.parent, child);
    if (
      parent.rect &&
      !parent.children.length &&
      !parent.contentRoot &&
      parent.parent?.style[horizontalCellMarker] &&
      !this.baselines &&
      definiteItem(parent) &&
      !hasSensitiveLayout(child)
    )
      this.startItem(parent);
    if (child.hidden) parent.hiddenChildren++;
    else
      (parent.contentRoot ?? parent.yoga).insertChild(
        child.yoga,
        parent.hiddenChildren ? visibleIndex(parent, index) : index,
      );
    parent.children.splice(index, 0, child);
    parent.hadChildren = true;
    if (parent.style[horizontalCellMarker]) (this.pendingCellSizes ??= new Set()).add(parent);
    child.parent = parent;
    this.baselines?.link(parent, child, true);
    if (child.percentage) parent.percentageChildren++;
    const sensitive = hasSensitiveLayout(child);
    if (sensitive) indexSensitiveChild(parent, child, true);
    child.dirty = true;
    const departed = this.departed?.get(parent);
    if (
      departed &&
      !child.rect &&
      child.floating &&
      !child.hidden &&
      !child.measure &&
      !sensitive &&
      !this.baselines
    ) {
      match: for (let at = 0; at < departed.length; at++) {
        const former = departed[at];
        for (const key in former.appliedStyle)
          if ((former.appliedStyle[key] ?? null) !== (child.appliedStyle[key] ?? null))
            continue match;
        for (const key in child.appliedStyle)
          if (!(key in former.appliedStyle) && child.appliedStyle[key] != null) continue match;
        (this.replacements ??= []).push({ child, former, style: child.style });
        departed.splice(at, 1);
        if (departed.length === 0) this.departed?.delete(parent);
        return;
      }
    }
    this.invalidateScope(parent);
    if (child.rect && sensitive) this.changedScopes.add(child);
    mark(parent);
  }
  remove(parent: LayoutNode, child: LayoutNode) {
    const index = parent.children.indexOf(child);
    if (index < 0) return;
    if (child.contentRoot) this.joinItem(child);
    if (child.hidden) parent.hiddenChildren--;
    else (parent.contentRoot ?? parent.yoga).removeChild(child.yoga);
    parent.children.splice(index, 1);
    if (parent.style[horizontalCellMarker]) (this.pendingCellSizes ??= new Set()).add(parent);
    this.baselines?.link(parent, child, false);
    if (child.percentage) parent.percentageChildren--;
    const sensitive = hasSensitiveLayout(child);
    if (sensitive) indexSensitiveChild(parent, child, false);
    child.parent = undefined;
    if (
      child.rect &&
      child.floating &&
      !child.dirty &&
      !child.ownerStyleChanged &&
      !child.frozen &&
      !child.hidden &&
      !child.hadChildren &&
      !child.measure &&
      !sensitive &&
      parent.rect &&
      !this.baselines
    ) {
      const departed = (this.departed ??= new Map());
      const siblings = departed.get(parent);
      if (siblings) siblings.push(child);
      else departed.set(parent, [child]);
      return;
    }
    this.invalidateScope(parent);
    mark(parent);
  }

  private invalidateScope(node: LayoutNode) {
    // A fixed box ends the walk. Further edits inside it before the solve
    // share the same cache invalidation. Baselines still track each edit.
    if (!this.baselines && node.fixedSize && (!node.rect || this.changedScopes.has(node))) return;
    const checkCaches = this.root.rect && hasSensitiveLayout(this.root);
    if (!checkCaches && !this.baselines) return;
    let scope = node;
    while (scope.parent && !scope.fixedSize) {
      if (scope.hidden) return;
      if (scope.rect && scope.appliedStyle.position === "absolute") break;
      if (typeof scope.appliedStyle.height === "number" && keepsStretchedSize(scope, this.root))
        break;
      scope = scope.parent;
    }
    this.baselines?.change(node, this.root, scope);
    if (checkCaches && hasSensitiveLayout(scope)) this.changedScopes.add(scope);
  }

  private invalidateCaches(node: LayoutNode, inheritedOwnerChange = false) {
    this.visits++;
    if (!node.rect || node.hidden || node.invalidatedAt === this.calculations) return;
    node.invalidatedAt = this.calculations;
    if (node.sensitive) {
      if (node.measure) node.yoga.markDirty();
      else {
        // Only measured leaves accept markDirty. Both setters run before
        // Yoga reads display, so the node keeps its style and drops its cache.
        node.yoga.setDisplay(Yoga.DISPLAY_NONE);
        node.yoga.setDisplay(Yoga.DISPLAY_FLEX);
      }
      mark(node);
    }
    if (node.sensitiveChildren) {
      // Yoga can measure a percentage minimum against the available size above
      // a fixed row. Carry a changed constraint through intervening auto boxes.
      const changed = node.ownerStyleChanged || (inheritedOwnerChange && !node.fixedSize);
      for (const child of node.sensitiveChildren) {
        if (!child.fixedSize || changed) this.invalidateCaches(child, changed);
        else this.visits++;
      }
    }
  }

  /** The changed rectangles remain available until the next calculation. */
  calculate(covered?: { node: LayoutNode; x: number; y: number }): readonly LayoutNode[] {
    this.visits = 0;
    this.baselineSolves = 0;
    this.moved.length = 0;
    if (this.departed || this.replacements) {
      // A removal that no twin replaced changes the parent after all. So does
      // a replacement that stopped being the same plain leaf: the commit can
      // still give it children, text or another style after placing it.
      for (const parent of this.departed?.keys() ?? []) {
        this.invalidateScope(parent);
        mark(parent);
      }
      this.departed = undefined;
      const replacements = this.replacements;
      if (replacements) {
        let kept = 0;
        for (const replacement of replacements) {
          const { child } = replacement;
          const parent = child.parent;
          if (!parent) continue;
          if (
            !child.rect &&
            child.style === replacement.style &&
            child.floating &&
            !child.hadChildren &&
            !child.measure &&
            !child.hidden &&
            !hasSensitiveLayout(child)
          )
            replacements[kept++] = replacement;
          else {
            this.invalidateScope(parent);
            mark(parent);
          }
        }
        replacements.length = kept;
      }
    }
    // Reconnect before baseline discovery or any owner-dependent layout.
    if (this.independentItems?.size && (this.root.dirty || covered || this.baselines)) {
      for (const item of this.independentItems) {
        if (this.baselines || !item.parent?.style[horizontalCellMarker] || hasSensitiveLayout(item))
          this.joinItem(item);
      }
    }
    const knownYogaSizes = yogaMemory.rnrKnownSizes;
    if (knownYogaSizes && this.pendingCellSizes?.size)
      this.indexDefiniteCells(knownYogaSizes, this.pendingCellSizes);
    if (this.textChecks?.size) {
      // A wrapping text edit can dirty Yoga during this loop. Use the initial
      // geometry state when checking the other exact-width text caches.
      const geometryDirty = this.root.dirty;
      text: for (const node of this.textChecks) {
        const constraint = node.measuredConstraint;
        const box = node.logicalRect ?? node.rect;
        if (
          (!geometryDirty || insideUnchangedBox(node)) &&
          constraint?.width !== undefined &&
          box?.width === constraint.width &&
          node.measure &&
          !node.hidden
        ) {
          let exact = typeof node.style.width === "number";
          for (let child = node; !exact && child.parent; child = child.parent) {
            const owner = child.parent.style;
            const ownAlign = child.style.alignSelf;
            const align =
              ownAlign && ownAlign !== "auto" ? ownAlign : (owner.alignItems ?? "stretch");
            if (
              owner.flexDirection === "row" ||
              owner.flexDirection === "row-reverse" ||
              child.style.position === "absolute" ||
              align !== "stretch"
            )
              break;
            exact = typeof owner.width === "number";
          }
          if (exact) {
            const measurement = node.measure(constraint.width);
            if (
              Number.isFinite(measurement.width) &&
              measurement.width >= 0 &&
              measurement.height === constraint.height
            )
              continue text;
            // The height-independent probe already measured this width.
            // Reuse it on the first matching Yoga callback of this solve.
            (this.checkedMeasures ??= new Map()).set(node, {
              width: constraint.width,
              result: measurement,
            });
          }
        }
        this.markTextDirty(node);
      }
      this.textChecks.clear();
    }
    solve: {
      if (!this.root.dirty) break solve;
      this.calculations++;
      for (const scope of this.changedScopes) this.invalidateCaches(scope);
      this.changedScopes.clear();
      this.baselines?.prepare(this.root);
      try {
        this.root.yoga.calculateLayout(
          this.viewport.width,
          this.viewport.height,
          Yoga.DIRECTION_LTR,
        );
        if (this.baselines) {
          this.baselineSolves = this.baselines.settle(() =>
            this.root.yoga.calculateLayout(
              this.viewport.width,
              this.viewport.height,
              Yoga.DIRECTION_LTR,
            ),
          );
          this.calculations += this.baselineSolves;
          this.visits += this.baselines.visits;
        }
        // Readback can solve independent items using the same text probes.
        this.read(this.root, false);
      } finally {
        this.checkedMeasures?.clear();
      }
    }
    if (covered) {
      const { node, x, y } = covered;
      const previous = this.lastCovered;
      this.lastCovered = undefined;
      // The first paint-only batch can use the screen's final visible
      // geometry too. Any intervening solve, move or dirty branch rules it out.
      const frozen = node.frozen;
      const reuseVisible =
        !previous &&
        frozen &&
        !node.dirty &&
        !this.baselines &&
        node.hidden &&
        node.fixedSize &&
        frozen.x === x &&
        frozen.y === y &&
        frozen.parent === node.parent &&
        frozen.ownerStyle === (node.parent?.styleRevision ?? 0) &&
        frozen.ownerRect?.width === node.parent?.rect?.width &&
        frozen.ownerRect?.height === node.parent?.rect?.height;
      if (
        !reuseVisible &&
        (previous?.node !== node ||
          previous.x !== x ||
          previous.y !== y ||
          !this.solveCoveredBoxes(node))
      ) {
        // The detached root can lay out its children without affecting visible siblings.
        node.yoga.setDisplay(Yoga.DISPLAY_FLEX);
        try {
          this.solveBox(node, x, y);
        } finally {
          node.yoga.setDisplay(Yoga.DISPLAY_NONE);
        }
      }
      this.lastCovered = { node, x, y };
    }
    // A replacement the calculation did not read keeps the box of the leaf it
    // replaced: its parent stayed clean, so nothing around it changed.
    const replacements = this.replacements;
    if (replacements) {
      this.replacements = undefined;
      for (const { child, former } of replacements) {
        if (child.rect) continue;
        child.rect = former.rect;
        child.logicalRect = former.logicalRect;
        child.absoluteX = former.absoluteX;
        child.absoluteY = former.absoluteY;
        child.dirty = false;
        child.ownerStyleChanged = false;
        this.moved.push(child);
      }
    }
    return this.moved;
  }

  private solveCoveredBoxes(screen: LayoutNode) {
    if (this.baselines || !screen.hidden || !screen.fixedSize) return false;
    // The caller has verified this detached screen's last solved origin.
    // Paint and listener changes can arrive between structural batches.
    // A descendant layout change propagates at least "children" to the screen.
    if (!screen.dirty) return true;
    if (screen.dirty !== "children") return false;
    const boxes: LayoutNode[] = [];
    for (const child of screen.children)
      if (child.dirty && !collectCoveredBoxes(child, boxes)) return false;
    if (!boxes.length) return false;
    for (const box of boxes) {
      // Keep the owner's placement. Only the descendants get new rectangles.
      // Yoga's dirty ancestors still position this box on the next full solve.
      this.solveBox(box, box.absoluteX, box.absoluteY);
      for (let parent = box.parent; parent?.dirty; parent = parent.parent) {
        parent.dirty = false;
        if (parent === screen) break;
      }
    }
    return true;
  }

  private solveBox(node: LayoutNode, x: number, y: number) {
    (node.contentRoot ?? node.yoga).calculateLayout(
      node.style.width as number,
      node.style.height as number,
      Yoga.DIRECTION_LTR,
    );
    for (const child of node.children) this.read(child, false, x, y);
    node.dirty = false;
    this.calculations++;
  }

  private indexDefiniteCells(
    knownYogaSizes: NonNullable<typeof yogaMemory.rnrKnownSizes>,
    pending: Set<LayoutNode>,
  ) {
    cell: for (const cell of pending) {
      if (cell.knownCellPointer !== undefined) {
        knownYogaSizes.delete(cell.knownCellPointer);
        cell.knownCellPointer = undefined;
        cell.itemBox = undefined;
      }
      // Only the generated wrapper around one definite child in normal flow.
      if (
        !cell.style[horizontalCellMarker] ||
        cell.children.length !== 1 ||
        cell.appliedStyle.flexDirection !== "row" ||
        cell.appliedStyle.flexShrink !== 0
      )
        continue;
      for (const key in cell.appliedStyle)
        if (key !== "flexDirection" && key !== "flexShrink") continue cell;
      const child = cell.children[0];
      if (!definiteItem(child)) continue;
      const {
        width,
        height,
        marginLeft = 0,
        marginRight = 0,
        marginTop = 0,
        marginBottom = 0,
      } = child.appliedStyle as Record<string, number>;
      const outerWidth = width + marginLeft + marginRight;
      const outerHeight = height + marginTop + marginBottom;
      if (outerWidth <= 2 ** 24 && outerHeight <= 2 ** 24) {
        const pointer = yogaNodeAddress(cell.yoga);
        // The only child starts at its own margins. No alignment, padding,
        // flex, percentage or logical-direction inputs remain. Keep snapping
        // and descendant measurements local to each actual placement.
        const box = this.lastItemBox;
        cell.itemBox =
          box &&
          box.width === width &&
          box.height === height &&
          box.left === marginLeft &&
          box.top === marginTop
            ? box
            : (this.lastItemBox = { left: marginLeft, top: marginTop, width, height });
        cell.knownCellPointer = pointer;
        knownYogaSizes.set(pointer, { width: outerWidth, height: outerHeight });
      }
    }
    pending.clear();
  }

  private read(node: LayoutNode, ownerChanged: boolean, parentX = 0, parentY = 0) {
    this.visits++;
    let {
      left: x,
      top: y,
      width,
      height,
    } = node.hidden ? hiddenBox : (node.parent?.itemBox ?? node.yoga.getComputedLayout());
    const prev = node.rect;
    let logicalChanged = false;
    let logicalSizeChanged = false;
    let originChanged = false;
    if (this.paintScale) {
      const prior = node.logicalRect;
      logicalSizeChanged = !prior || prior.width !== width || prior.height !== height;
      logicalChanged = logicalSizeChanged || prior!.x !== x || prior!.y !== y;
      if (logicalChanged) node.logicalRect = { x, y, width, height };
      const absoluteX = parentX + x;
      const absoluteY = parentY + y;
      originChanged = node.absoluteX !== absoluteX || node.absoluteY !== absoluteY;
      node.absoluteX = absoluteX;
      node.absoluteY = absoluteY;
      // A sibling edit may make Yoga revisit an unchanged child. With
      // the same logical box and parent phase its previous paint is exact.
      // Installing or clearing a text measure marks the node dirty.
      if (prev && !node.dirty && !logicalChanged && !originChanged) {
        ({ x, y, width, height } = prev);
      } else {
        const text = node.measure !== undefined;
        width = paintExtent(absoluteX, width, this.paintScale, text);
        height = paintExtent(absoluteY, height, this.paintScale, text);
        x = paintEdge(x, this.paintScale, text ? -1 : 0);
        y = paintEdge(y, this.paintScale, text ? -1 : 0);
      }
    }
    const resized = !prev || prev.width !== width || prev.height !== height;
    const paintChanged = resized || prev!.x !== x || prev!.y !== y;
    if (paintChanged) {
      // The layout and paint boxes are immutable. Keep one object when
      // snapping left all four edges alone.
      const logical = node.logicalRect;
      node.rect =
        logical &&
        Object.is(logical.x, x) &&
        Object.is(logical.y, y) &&
        Object.is(logical.width, width) &&
        Object.is(logical.height, height)
          ? logical
          : { x, y, width, height };
    }
    if (paintChanged || logicalChanged) this.moved.push(node);
    // Yoga 2 can resolve a grandchild's percentage offset against constraints
    // from above an unchanged-size child (notably a wrapping/reversing row).
    // Background solves may visit this placeholder; keep edits on the detached real subtree.
    if (node.hidden) return;
    const frozen = node.frozen;
    const restored =
      frozen &&
      frozen.parent === node.parent &&
      frozen.ownerStyle === (node.parent?.styleRevision ?? 0) &&
      frozen.ownerRect?.width === node.parent?.rect?.width &&
      frozen.ownerRect?.height === node.parent?.rect?.height &&
      frozen.rect.width === width &&
      frozen.rect.height === height;
    node.frozen = undefined;
    const ownChanged = ((resized || logicalSizeChanged) && !restored) || node.ownerStyleChanged;
    node.ownerStyleChanged = false;
    if (
      ownChanged ||
      node.dirty ||
      originChanged ||
      (ownerChanged && node.percentageChildren > 0)
    ) {
      if (node.contentRoot?.isDirty()) {
        node.contentRoot.calculateLayout(
          node.appliedStyle.width as number,
          node.appliedStyle.height as number,
          Yoga.DIRECTION_LTR,
        );
        this.calculations++;
      }
      node.dirty = false;
      for (const child of node.children)
        this.read(child, ownChanged, node.absoluteX, node.absoluteY);
    }
  }
  destroy(node: LayoutNode) {
    if (node.parent) this.remove(node.parent, node);
    this.release(node);
  }
  private release(node: LayoutNode) {
    if (this.lastCovered?.node === node) this.lastCovered = undefined;
    if (node.contentRoot) this.releaseContent(node);
    if (node.sensitiveChildren) node.sensitiveChildren = undefined;
    // A retired parent can no longer receive a deferred invalidation.
    this.departed?.delete(node);
    this.changedScopes.delete(node);
    this.pendingCellSizes?.delete(node);
    if (node.knownCellPointer !== undefined)
      yogaMemory.rnrKnownSizes?.delete(node.knownCellPointer);
    this.textChecks?.delete(node);
    this.baselines?.forget(node);
    if (node.baseline) node.baseline = undefined;
    if (defaultEdges) defaultEdges[yogaNodeAddress(node.yoga) >>> 5] = 0;
    // Destroying a Yoga parent detaches its children. Release them
    // afterwards to avoid resetting the layout of each retiring child.
    Yoga.Node.destroy(node.yoga);
    for (const child of node.children) {
      child.parent = undefined;
      this.release(child);
    }
    node.children.length = 0;
  }
  dispose() {
    this.destroy(this.root);
    this.baselines = undefined;
    Yoga.Config.destroy(this.config);
  }
}

// Match the Yoga 2 physical edge policy. Measured leaves round toward the
// outside of fractional text bounds, including when an origin is negative.
const pixelEpsilon = 0.0001;

function paintEdge(value: number, scale: number, direction: -1 | 0 | 1) {
  const pixels = value * scale;
  const floor = Math.floor(pixels);
  const remainder = pixels - floor;
  const roundUp =
    remainder > 1 - pixelEpsilon ||
    (remainder >= pixelEpsilon &&
      (direction === 1 || (direction === 0 && remainder > 0.5 - pixelEpsilon)));
  return Math.fround((floor + Number(roundUp)) / scale);
}

export function paintExtent(origin: number, size: number, scale: number, text: boolean) {
  // Unit-scale boxes on whole pixels already have both edges on the
  // grid. Keep both endpoints within float32's exact integer range.
  if (
    scale === 1 &&
    Number.isInteger(origin) &&
    Number.isInteger(size) &&
    Math.abs(origin) + Math.abs(size) <= 2 ** 24
  )
    return size || 0;
  const fraction = (size * scale) % 1;
  const partial = fraction >= pixelEpsilon && fraction <= 1 - pixelEpsilon;
  return Math.fround(
    paintEdge(origin + size, scale, text ? (partial ? 1 : -1) : 0) -
      paintEdge(origin, scale, text ? -1 : 0),
  );
}
