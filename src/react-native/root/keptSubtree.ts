import { YOGA_STYLE_KEYS } from "../../layout/flexLayout";
import type { LayoutRect, LayoutStyle } from "../../layout/flexLayout";
import { sameStyle } from "../../layout/layoutReuse";
import type { SceneTreeElement } from "../../renderer/SceneRoot";
import type { SceneFields, SceneNodeRef } from "../../scene/sceneGraph.types";
import type { NativePlacement } from "../nativeHostContext";
import {
  placementId,
  type CommittedPlacements,
  type LayoutDelivery,
  type PreservedSubtree,
  type CommittedProps,
} from "./placementWalk";

/** The Yoga inputs of a root that decide how its descendants are laid out. */
export const geometryKeys: Pick<ReadonlySet<string>, "has"> = {
  has: (key) => key === "display" || !YOGA_STYLE_KEYS.has(key),
};

/** Whether a root's own style lays its descendants out as the kept plan had them. */
export function sameGeometryStyle(style: LayoutStyle, kept: PreservedSubtree): boolean {
  return !!kept.rootStyle && sameStyle(style, kept.rootStyle, geometryKeys);
}

const elementsBelow = (root: SceneTreeElement) => {
  const found: SceneTreeElement[] = [];
  const collect = (node: SceneTreeElement) => {
    for (const child of node.children)
      if (child.kind === "element") {
        found.push(child);
        collect(child);
      }
  };
  collect(root);
  return found;
};

/** Where the plan of a subtree is read from: the committed walk, or a larger kept subtree. */
interface PlanSource {
  fields(element: SceneTreeElement): SceneFields | undefined;
  base(element: SceneTreeElement): SceneFields | undefined;
  rectangle(element: SceneTreeElement): LayoutRect | undefined;
  snapshot(element: SceneTreeElement): CommittedProps | undefined;
  label(element: SceneTreeElement): string | undefined;
  placement(id: string): NativePlacement | undefined;
  hiddenPlacement(id: string): NativePlacement | undefined;
}

const hiddenVersion = (placement: NativePlacement): NativePlacement => ({
  ...placement,
  visible: false,
  focusable: placement.focusable === undefined ? undefined : false,
  accessibilityHidden: true,
});

/**
 * The visible plan of everything below `root`, from the committed walk;
 * undefined when any of it is missing, or something in it relates to the rest
 * of the screen. Backgrounds, borders and resources have fields but no layout
 * of their own: they are planned from their parent's rectangle.
 */
export function preserveSubtree(
  committed: CommittedPlacements,
  root: SceneTreeElement,
  /** The root was planned hidden: keep that plan, which is no plan to show. */
  hiddenPlan = false,
): PreservedSubtree | undefined {
  const walked = committed.walk;
  if (!walked) return undefined;
  const rootId = placementId(root);
  const rootPlacement = typeof rootId === "string" ? committed.placements.get(rootId) : undefined;
  // What was planned below a hidden ancestor is the plan of a hidden screen.
  if (!hiddenPlan && rootPlacement?.visible === false) return undefined;
  return readSubtree(
    committed,
    root,
    {
      fields: (element) => walked.fields.get(element),
      base: (element) => walked.bases.get(element),
      rectangle: (element) => walked.rectangles.get(element),
      snapshot: (element) => walked.snapshots.get(element),
      label: (element) => walked.contentLabels.get(element),
      placement: (id) => committed.placements.get(id),
      hiddenPlacement: (id) => {
        const placement = committed.placements.get(id);
        return placement && hiddenVersion(placement);
      },
    },
    walked.plannedAt,
    walked.retained?.fonts,
    hiddenPlan,
  );
}

/**
 * The plan of a subtree inside a kept one, which has not changed since that
 * was planned although other parts of the kept subtree have. The committed walk
 * may hold a hidden screen's plan for it; the kept one holds the visible plan.
 */
export function preserveWithin(
  committed: CommittedPlacements,
  kept: PreservedSubtree,
  root: SceneTreeElement,
): PreservedSubtree | undefined {
  // A hidden plan holds no visible plan of what is below it.
  if (kept.plannedHidden || !kept.fields.has(root)) return undefined;
  return readSubtree(
    committed,
    root,
    {
      fields: (element) => kept.fields.get(element),
      base: (element) => kept.bases.get(element),
      rectangle: (element) => kept.rectangles.get(element),
      snapshot: (element) => kept.snapshots.get(element),
      label: (element) => kept.labels.get(element),
      placement: (id) => kept.placements.get(id),
      hiddenPlacement: (id) => kept.hiddenPlacements.get(id),
    },
    kept.plannedAt,
    kept.fonts,
  );
}

function readSubtree(
  committed: CommittedPlacements,
  root: SceneTreeElement,
  from: PlanSource,
  plannedAt: number | undefined,
  fonts: ReadonlyMap<SceneNodeRef, number> | undefined,
  plannedHidden = false,
): PreservedSubtree | undefined {
  const walked = committed.walk;
  const rootId = placementId(root);
  const rootPlacement = typeof rootId === "string" ? from.placement(rootId) : undefined;
  const rootRect = from.rectangle(root);
  const rootContext = walked?.parents.get(root);
  if (
    plannedAt === undefined ||
    !fonts ||
    !rootRect ||
    !rootContext ||
    !rootPlacement ||
    rootPlacement.handle !== root.handle
  )
    return undefined;
  const elements = elementsBelow(root);
  const fieldsOf = new Map<SceneTreeElement, SceneFields>();
  const bases = new Map<SceneTreeElement, SceneFields>();
  const rectangles = new Map<SceneTreeElement, LayoutRect>();
  const snapshots = new Map<SceneTreeElement, CommittedProps>();
  const labels = new Map<SceneTreeElement, string>();
  const placements = new Map<string, NativePlacement>();
  const hiddenPlacements = new Map<string, NativePlacement>();
  const callbacks: LayoutDelivery[] = [];
  for (const element of elements) {
    const native = from.fields(element);
    if (!native) return undefined;
    fieldsOf.set(element, native);
    const base = from.base(element),
      rect = from.rectangle(element),
      snapshot = from.snapshot(element);
    if (base) bases.set(element, base);
    // Laid-out elements have both; paint the renderer added has neither.
    if (!rect !== !snapshot) return undefined;
    if (rect && snapshot) {
      rectangles.set(element, rect);
      snapshots.set(element, snapshot);
    }
    const label = from.label(element);
    if (label !== undefined) labels.set(element, label);
    const id = placementId(element);
    if (typeof id !== "string") continue;
    const placement = from.placement(id);
    const accessibility = placement?.accessibility;
    if (
      !placement ||
      placement.handle !== element.handle ||
      // Relations and a modal scope reach across the screen.
      accessibility?.modal ||
      accessibility?.labelledBy.length ||
      accessibility?.describedBy.length
    )
      return undefined;
    placements.set(id, placement);
    hiddenPlacements.set(id, from.hiddenPlacement(id) ?? hiddenVersion(placement));
    const callback = element.props.layout?.onLayout;
    if (typeof callback === "function")
      callbacks.push({ id, rect: placement.local, callback: callback as (e: unknown) => void });
  }
  return {
    elements,
    fields: fieldsOf,
    bases,
    rectangles,
    snapshots,
    labels,
    placements,
    hiddenPlacements,
    callbacks,
    root: rootPlacement,
    rootRect,
    rootStyle: from.snapshot(root)?.style,
    rootContext,
    fonts,
    plannedAt,
    hidden: false,
    hasMask: elements.some((element) => element.type === "maskGroup"),
    ...(plannedHidden ? { plannedHidden, inner: preservedBelow(walked?.preserved, elements) } : {}),
  };
}

/** The kept plans of roots among `elements`: they still hold what a hidden screen was shown as. */
function preservedBelow(
  preserved: ReadonlyMap<SceneTreeElement, PreservedSubtree> | undefined,
  elements: readonly SceneTreeElement[],
): ReadonlyMap<SceneTreeElement, PreservedSubtree> | undefined {
  if (!preserved?.size) return undefined;
  const below = new Set(elements);
  const found = new Map<SceneTreeElement, PreservedSubtree>();
  for (const [root, plan] of preserved) if (below.has(root)) found.set(root, plan);
  return found.size ? found : undefined;
}

/** Whether the font metrics the kept plan was made with are the current ones. */
export function sameFonts(committed: CommittedPlacements, kept: PreservedSubtree): boolean {
  const retained = committed.walk?.retained;
  if (!retained) return false;
  for (const [font, height] of kept.fonts)
    if (!Object.is(retained.readLineHeight(font), height)) return false;
  return true;
}

/** Thrown while planning when a kept subtree cannot apply: the pass is made again without it. */
export class KeptSubtreeMismatch extends Error {
  constructor(readonly roots: readonly SceneTreeElement[]) {
    super("A kept subtree does not apply to the geometry it is shown in");
  }
}
