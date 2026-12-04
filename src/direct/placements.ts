import { affineBounds, identityAffine, sceneWorld, type Affine } from "../layout/affine";
import type { LayoutRect } from "../layout/flexLayout";
import type { NativeLayout } from "../react-native/nativeLayout";
import type { NativePlacement } from "../react-native/nativeHostContext";
import type { CommittedGeometry, PlacementRegistry } from "./engine.types";
import type { Element } from "./node";
import { warnOnce } from "../host/degrade";

interface PlacementState {
  id?: string;
  reservedFor?: string;
  tag?: number;
  local?: LayoutRect;
  layout?: NativeLayout;
  solved?: LayoutRect;
  parent?: PlacedElement;
  epoch: number;
  world: Affine;
  shown: boolean;
  nearestID?: string;
  placement?: NativePlacement;
  delivered?: LayoutRect;
}
interface PlacedElement extends Element {
  publishedPlacement?: PlacementState;
}
const stateOf = (node: PlacedElement) =>
  (node.publishedPlacement ??= {
    epoch: -1,
    world: identityAffine,
    shown: false,
  } as PlacementState);

function sameRect(a: LayoutRect | undefined, b: LayoutRect) {
  return !!a && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
export class DirectPlacements implements PlacementRegistry {
  private epoch = 0;
  navigationChanged = false;
  readonly removedIDs = new Set<string>();
  private readonly ids = new Map<string, PlacedElement>();
  // Reservations follow the pending host tree. Readers see only issued placements.
  private readonly owners = new Map<string, PlacedElement>();
  readonly placedTags = new Map<number, string>();
  readonly placements: PlacementRegistry = this;
  walk: CommittedGeometry;
  constructor() {
    this.walk = this.geometry();
  }
  has(id: string) {
    return this.ids.has(id);
  }
  *[Symbol.iterator](): Iterator<readonly [string, NativePlacement]> {
    for (const id of this.ids.keys()) {
      const placement = this.get(id);
      if (placement) yield [id, placement];
    }
  }
  tag(id: string) {
    return this.ids.get(id)?.publishedPlacement?.tag;
  }
  private geometry(): CommittedGeometry {
    return {
      rectangles: { get: (node) => (node as Element).rect },
      parents: {
        get: (node) => {
          const state = (node as PlacedElement).publishedPlacement;
          if (!state) return undefined;
          const scroll = state.layout?.scrollTranslation;
          return { parent: state.parent, scrollX: scroll?.[0], scrollY: scroll?.[1] };
        },
      },
      fields: { get: (node) => (node as Element).applied },
      bases: { get: (node) => ({ translation: (node as Element).baseTranslation ?? [0, 0] }) },
    };
  }
  private resolve(node: PlacedElement): PlacementState {
    const state = stateOf(node);
    if (state.epoch === this.epoch) return state;
    const above = state.parent && this.resolve(state.parent);
    state.world = sceneWorld(above?.world ?? identityAffine, node.applied);
    state.shown =
      (above?.shown ?? true) &&
      !node.hidden &&
      node.applied.visible !== false &&
      state.layout?.style?.display !== "none";
    state.nearestID = state.id ?? above?.nearestID;
    state.placement = undefined;
    state.epoch = this.epoch;
    return state;
  }
  get(id: string): NativePlacement | undefined {
    const node = this.ids.get(id);
    if (!node) return;
    const cached = node.publishedPlacement;
    if (cached && cached.epoch === this.epoch && cached.placement) return cached.placement;
    const state = this.resolve(node);
    if (!state.local || !node.ref) return;
    const p = state.layout;
    return (state.placement ??= {
      node,
      handle: node.handle,
      local: state.local,
      global: affineBounds(state.world, state.local.width, state.local.height),
      world: state.world,
      visible: state.shown,
      parentID: state.parent?.publishedPlacement?.nearestID,
      focusable:
        typeof node.applied.focusable === "boolean" ? node.applied.focusable : p?.focusable,
      nativeTag: state.tag,
      focusEvents: p?.focusEvents,
      focusTargets: p?.focusTargets,
      view: p?.view,
      accessibility: p?.accessibility,
      accessibilityLabel: p?.accessibilityLabel ?? p?.accessibility?.label,
      pointerEvents: p?.pointerEvents,
    });
  }
  private forget(node: PlacedElement, state: PlacementState) {
    if (state.id !== undefined && this.ids.get(state.id) === node) this.ids.delete(state.id);
    if (state.tag != null && this.placedTags.get(state.tag) === state.id)
      this.placedTags.delete(state.tag);
    state.id = undefined;
    state.tag = undefined;
  }
  // Called inside the native batch only when focus has a pending request.
  // The new handle exists here, and the old focused node is still attached.
  pending(id: string): NativePlacement | undefined {
    const node = this.owners.get(id);
    if (!node?.attached || !node.ref || !node.rect) return;
    const chain: Element[] = [];
    let visible = true,
      parentID: string | undefined;
    for (let at: Element | undefined = node; at; at = at.parent) {
      if (at.hidden || at.applied.visible === false) visible = false;
      if (at !== node && parentID === undefined) parentID = at.placementID;
      chain.push(at);
    }
    let world = identityAffine;
    for (let i = chain.length - 1; i >= 0; i--) world = sceneWorld(world, chain[i].applied);
    return {
      node,
      handle: node.handle,
      view: node.props.layout?.view,
      visible,
      parentID,
      focusable: typeof node.applied.focusable === "boolean" ? node.applied.focusable : undefined,
      local: node.rect,
      global: affineBounds(world, node.rect.width, node.rect.height),
      world,
    };
  }
  reserve(dirty: readonly PlacedElement[], retired: readonly PlacedElement[]) {
    const release = (node: PlacedElement) => {
      if (node.placementID !== undefined && this.owners.get(node.placementID) === node)
        this.owners.delete(node.placementID);
      node.placementID = undefined;
    };
    this.removedIDs.clear();
    for (const node of retired) {
      if (node.placementID !== undefined) this.removedIDs.add(node.placementID);
      release(node);
    }
    for (const node of dirty)
      if (node.publishedPlacement?.reservedFor !== node.props.layout?.id) release(node);
    for (const node of dirty) {
      const id = node.props.layout?.id;
      if (!node.attached || !node.rect || id === undefined || node.placementID !== undefined)
        continue;
      let available = id,
        number = 2;
      while (this.owners.has(available)) available = id + "~" + number++;
      if (available !== id)
        warnOnce(
          "direct-duplicate-id",
          "C03_VIEW_ID",
          "Repeated nativeID " + id + " uses a suffixed placement ID.",
        );
      this.removedIDs.delete(available);
      this.owners.set(available, node);
      node.placementID = available;
      stateOf(node).reservedFor = id;
    }
  }
  publish(dirty: readonly PlacedElement[], retired: readonly PlacedElement[]) {
    this.navigationChanged = retired.some((node) => node.publishedPlacement?.id !== undefined);
    if (!dirty.length && !retired.length) return [];
    this.epoch++;
    this.walk = this.geometry();
    for (const node of retired) {
      const state = node.publishedPlacement;
      if (state) this.forget(node, state);
      node.publishedPlacement = undefined;
    }
    const callbacks: PlacedElement[] = [];
    for (const node of dirty) {
      if (!node.attached || !node.ref) continue;
      const state = stateOf(node),
        p = node.props.layout;
      const id = node.placementID;
      if (!this.navigationChanged) {
        const old = state.layout,
          prev = old?.focusTargets,
          next = p?.focusTargets;
        this.navigationChanged =
          state.id !== id ||
          state.parent !== node.parent ||
          (state.solved !== node.rect && (!node.rect || !sameRect(state.solved, node.rect))) ||
          old?.view !== p?.view ||
          old?.nativeTag !== p?.nativeTag ||
          old?.focusable !== p?.focusable ||
          prev?.left !== next?.left ||
          prev?.right !== next?.right ||
          prev?.up !== next?.up ||
          prev?.down !== next?.down ||
          !!node.pendingFields?.some(
            ({ key }) =>
              key === "visible" ||
              key === "focusable" ||
              key === "translation" ||
              key === "scale" ||
              key === "rotation" ||
              key === "scaleRotateCenter",
          );
      }
      state.solved = node.rect;
      if (state.id !== id || state.tag !== (p?.nativeTag ?? undefined)) {
        this.forget(node, state);
        if (id !== undefined) {
          this.ids.set(id, node);
          state.id = id;
          if (p?.nativeTag != null) {
            state.tag = p.nativeTag;
            this.placedTags.set(p.nativeTag, id);
          }
        }
      }
      state.parent = node.parent;
      state.layout = p;
      const scroll = p?.scrollTranslation,
        r = node.rect;
      state.local =
        scroll && r
          ? {
              x: Math.fround(r.x + Math.fround(scroll[0])),
              y: Math.fround(r.y + Math.fround(scroll[1])),
              width: r.width,
              height: r.height,
            }
          : r;
      if (p?.onLayout && state.local && !sameRect(state.delivered, state.local))
        callbacks.push(node);
    }
    return callbacks;
  }
  deliver(nodes: readonly PlacedElement[]) {
    for (const node of nodes) {
      if (!node.attached) continue;
      const state = this.resolve(node),
        rect = state.local,
        callback = node.props.layout?.onLayout;
      if (!rect || !callback || !state.shown || sameRect(state.delivered, rect)) continue;
      state.delivered = rect;
      const failure = () =>
        warnOnce(
          "layout-callback",
          "C03_LAYOUT_CALLBACK",
          "A layout callback failed. Other observers still receive their measurements.",
        );
      try {
        const result: unknown = callback({
          nativeEvent: { layout: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } },
        });
        if (result && (typeof result === "object" || typeof result === "function"))
          void Promise.resolve(result).catch(failure);
      } catch {
        failure();
      }
    }
  }
}
