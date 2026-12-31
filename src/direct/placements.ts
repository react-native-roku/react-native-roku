import { affineBounds, identityAffine, sceneWorld, type Affine } from "../layout/affine";
import type { LayoutRect } from "../layout/flexLayout";
import type { NativeInputTarget } from "../react-native/NativeInput";
import { coveredCollectionLayouts, type NativeLayout } from "../react-native/nativeLayout";
import type { NativePlacement } from "../react-native/nativeHostContext";
import type { CommittedGeometry, PlacementRegistry } from "./engine.types";
import type { FieldTarget } from "./compactPaint";
import { FIELDS, type Element } from "./node";
import { paintedAbove } from "../react-native/root/accessibilityScope";
import { DuplicateIDs } from "./duplicateIDs";
import { warnOnce } from "../host/degrade";

import { accessibleName, SpeechChanges, type AccessibleName } from "./accessibility";

interface PlacementState {
  name?: AccessibleName;
  nameEpoch?: number;
  id?: string;
  reservedFor?: string;
  order?: number;
  modalVersion?: number;
  tag?: number;
  local?: LayoutRect;
  layout?: NativeLayout;
  solved?: LayoutRect;
  parent?: PlacedElement;
  scrollX?: number;
  scrollY?: number;
  epoch: number;
  worldVersion: number;
  parentVersion?: number;
  worldDirty?: boolean;
  world: Affine;
  shown: boolean;
  maskPending?: boolean;
  hideAccessibilityChildren?: boolean;
  hidePointerChildren?: boolean;
  pointerHidden?: boolean;
  nearestID?: string;
  placement?: NativePlacement;
  delivered?: LayoutRect;
  callbackRect?: LayoutRect;
}
export interface PlacedElement extends Element {
  publishedPlacement?: PlacementState;
}
const initialState = (): PlacementState => ({
  epoch: -1,
  worldVersion: -1,
  worldDirty: true,
  world: identityAffine,
  shown: false,
});

const noGuides = new Map<string, never>();

function sameRect(a: LayoutRect, b: LayoutRect) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
export class DirectPlacements implements PlacementRegistry {
  private epoch = 0;
  private nameEpoch = 0;
  speech?: SpeechChanges;
  retireSpeech?: (id: string) => void;
  private live?: Set<PlacedElement>;
  private focusedSpeech?: PlacedElement;
  private readonly lookup = (id: string) => this.get(id);
  reader(enabled: boolean) {
    if (!enabled) {
      this.speech = undefined;
      this.focusedSpeech = undefined;
    } else if (!this.speech) {
      this.speech = new SpeechChanges();
      if (this.live) for (const node of this.live) this.speech.pending.add(node);
    }
  }
  focusSpeech(id?: string) {
    if (!this.speech) return;
    const next = id === undefined ? undefined : this.ids.get(id);
    const old = this.focusedSpeech;
    if (old && old !== next && !this.live?.has(old)) this.speech.forget(old);
    this.focusedSpeech = next;
    if (next) this.trackSpeech(next);
  }
  private trackSpeech(node: PlacedElement) {
    const state = node.publishedPlacement!;
    state.name = this.speech!.track(node, this.lookup);
    state.nameEpoch = this.nameEpoch;
  }
  speechEntries(nodes: readonly PlacedElement[], focused?: string | null) {
    const entries: [string, NativePlacement][] = [];
    for (const node of nodes) {
      const id = node.publishedPlacement?.id;
      if (!id || (!this.live?.has(node) && this.focusedSpeech !== node)) continue;
      this.trackSpeech(node);
      const placement = this.get(id);
      if (placement && id !== focused) entries.push([id, placement]);
    }
    entries.sort(
      (a, b) =>
        (a[1].node as PlacedElement).publishedPlacement!.order! -
        (b[1].node as PlacedElement).publishedPlacement!.order!,
    );
    return entries;
  }
  private name(node: PlacedElement, state: PlacementState) {
    if (!state.name || state.nameEpoch !== this.nameEpoch) {
      state.name = accessibleName(node, this.lookup);
      state.nameEpoch = this.nameEpoch;
    }
    return state.name;
  }
  navigationChanged = false;
  eligibilityChanged = false;
  private nextOrder = 0;
  private readonly modalScopes = new Set<PlacedElement>();
  private readonly focusableNodes = new Set<PlacedElement>();
  private activeModal?: PlacedElement;
  private modalVersion = 0;
  registrations?: ReadonlyMap<string | symbol, Pick<NativeInputTarget, "enabled" | "tag">>;
  focusTitleCount = 0;
  focusCandidates(
    guides: ReadonlyMap<string, unknown>,
    enabled: (id: string) => boolean,
    enabledTags?: ReadonlySet<number>,
  ) {
    const pool: [string, NativePlacement][] = [];
    let previous = -1,
      ordered = true;
    for (const [registration, target] of this.registrations ?? []) {
      const tagged = target.tag != null ? this.placedTags.get(target.tag) : undefined;
      const id = tagged ?? (typeof registration === "string" ? registration : undefined);
      if (
        id === undefined ||
        guides.has(id) ||
        !(tagged !== undefined ? (enabledTags?.has(target.tag!) ?? target.enabled()) : enabled(id))
      )
        continue;
      const placement = this.get(id);
      if (placement) {
        const order = (placement.node as PlacedElement).publishedPlacement!.order!;
        if (previous > order) ordered = false;
        previous = order;
        pool.push([id, placement]);
      }
    }
    for (const id of guides.keys()) {
      const placement = this.get(id);
      if (placement) pool.push([id, placement]);
    }
    // Equal spatial scores follow the registry's insertion order, independent
    // of the order in which React registered the corresponding input effects.
    if (!ordered || guides.size)
      pool.sort(
        (a, b) =>
          (a[1].node as PlacedElement).publishedPlacement!.order! -
          (b[1].node as PlacedElement).publishedPlacement!.order!,
      );
    return pool;
  }
  recoveryCandidate(enabled: (id: string) => boolean) {
    let best: string | undefined,
      top = Infinity,
      left = Infinity;
    for (const [id, placement] of this.focusCandidates(noGuides, enabled)) {
      if (placement.visible === false || placement.modalBlocked || placement.focusable === false)
        continue;
      const { x, y } = placement.global;
      if (y < top - 0.5 || (y <= top + 0.5 && x < left)) {
        best = id;
        top = y;
        left = x;
      }
    }
    return best;
  }
  private presentedGeometry = false;
  private presentedIneligible = false;
  presentationChanged(node: PlacedElement, ineligible = false) {
    if (!node.publishedPlacement) return;
    node.publishedPlacement.worldDirty = true;
    this.presentedGeometry = true;
    this.presentedIneligible ||= ineligible;
  }
  readonly removedIDs = new Set<string>();
  private readonly ids = new Map<string, PlacedElement>();
  // Reservations follow the pending host tree. Readers see only issued placements.
  private duplicates?: DuplicateIDs;
  renamed?: Map<string, string>;
  readonly owners = new Map<string, PlacedElement>();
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
  masks(layer: Element): FieldTarget[] {
    const result: FieldTarget[] = [];
    if (layer.relativeMasks)
      for (const mask of layer.relativeMasks) {
        if (mask.compact && mask.props.layout?.compactPaint?.kind === "corners")
          result.push(...mask.compact.masks(mask));
        else result.push(mask);
      }
    return result;
  }
  private geometry(): CommittedGeometry {
    return {
      retained: true,
      relativeMasks: (layer) => this.masks(layer as Element),
      fields: { get: (node) => (node as Element).earlyBase ?? (node as Element).applied },
    };
  }
  private resolve(node: PlacedElement): PlacementState {
    const state = (node.publishedPlacement ??= initialState());
    if (state.epoch === this.epoch) return state;
    const parent = state.parent;
    let above = parent?.publishedPlacement;
    if (parent && above?.epoch !== this.epoch) above = this.resolve(parent);
    if (state.worldDirty || state.parentVersion !== above?.worldVersion) {
      let gatedByMask = false;
      for (let wrapper = node.parent; wrapper?.layoutOnly; wrapper = wrapper.parent) {
        if (
          wrapper.props.layout?.layoutOnlyMaskGate &&
          wrapper.props.layout.maskReadiness === false
        ) {
          gatedByMask = true;
          break;
        }
      }
      state.world = sceneWorld(
        above?.world ?? identityAffine,
        node.logicalTextFields ?? node.applied,
      );
      state.shown =
        (above?.shown ?? true) &&
        !node.hidden &&
        (node.applied.visible !== false ||
          ((state.layout?.maskReadiness != null || gatedByMask) &&
            node.props.fields?.visible !== false)) &&
        state.layout?.style?.display !== "none";
      const props = state.layout;
      state.maskPending =
        above?.maskPending ||
        (props?.maskReadiness === false &&
          node.applied.visible === false &&
          node.props.fields?.visible !== false);
      state.hideAccessibilityChildren =
        !!above?.hideAccessibilityChildren ||
        !state.shown ||
        props?.importantForAccessibility === "no-hide-descendants" ||
        props?.accessibilityElementsHidden === true;
      const pointer = props?.pointerEvents;
      state.pointerHidden =
        !!above?.hidePointerChildren || pointer === "none" || pointer === "box-none";
      state.hidePointerChildren =
        !!above?.hidePointerChildren || pointer === "none" || pointer === "box-only";
      state.nearestID = state.id ?? above?.nearestID;
      state.worldVersion = this.epoch;
      state.parentVersion = above?.worldVersion;
      state.worldDirty = false;
      state.placement = undefined;
    }
    state.epoch = this.epoch;
    return state;
  }
  get(id: string): NativePlacement | undefined {
    const node = this.ids.get(id);
    if (!node) return;
    const cached = node.publishedPlacement;
    if (
      cached &&
      cached.epoch === this.epoch &&
      cached.modalVersion === this.modalVersion &&
      cached.placement
    )
      return cached.placement;
    const state = cached?.epoch === this.epoch ? cached : this.resolve(node);
    if (!state.local || (!node.ref && !node.layoutOnly)) return;
    const p = state.layout;
    if (state.modalVersion !== this.modalVersion) {
      state.modalVersion = this.modalVersion;
      state.placement = undefined;
    }
    if (state.placement) return state.placement;
    const blocked = this.activeModal && !inside(node, this.activeModal);
    const registry = this;
    const placement: NativePlacement = {
      node,
      handle: node.handle,
      local: state.local,
      global: affineBounds(state.world, state.local.width, state.local.height),
      world: state.world,
      visible: state.shown,
      maskPending: state.maskPending,
      parentID: state.parent?.publishedPlacement?.nearestID,
      focusable:
        typeof node.applied.focusable === "boolean" ? node.applied.focusable : p?.focusable,
      nativeTag: state.tag,
      focusEvents: p?.focusEvents,
      focusTargets: p?.focusTargets,
      view: p?.view,
      accessibility: p?.accessibility,
      get accessibilityLabel() {
        return registry.name(node, state).label;
      },
      pointerEvents: blocked || state.pointerHidden ? "none" : p?.pointerEvents,
      accessibilityHidden:
        !!blocked ||
        state.hideAccessibilityChildren ||
        p?.importantForAccessibility === "no" ||
        p?.accessible === false,
      modalBlocked: !!blocked,
      containsActiveModalScope: !!blocked && inside(this.activeModal!, node),
    };
    if (p?.accessibility?.labelledBy.length || p?.accessibility?.describedBy.length)
      Object.defineProperty(placement, "accessibility", {
        enumerable: true,
        get: () => this.name(node, state).semantics,
      });
    return (state.placement = placement);
  }
  private forget(node: PlacedElement, state: PlacementState) {
    if (state.id !== undefined && this.ids.get(state.id) === node) {
      this.ids.delete(state.id);
      this.retireSpeech?.(state.id);
    }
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
    let visible = true,
      parentID: string | undefined;
    for (let at: Element | undefined = node; at; at = at.parent) {
      if (at.hidden || at.applied.visible === false || at.compact?.gateHidden) visible = false;
      if (at !== node && parentID === undefined) parentID = at.placementID;
    }
    const rect = node.rect;
    let world: Affine | undefined;
    const readWorld = () => {
      if (world) return world;
      const chain: Element[] = [];
      for (let at: Element | undefined = node; at; at = at.parent) chain.push(at);
      world = identityAffine;
      for (let i = chain.length - 1; i >= 0; i--)
        world = sceneWorld(world, chain[i].logicalTextFields ?? chain[i].applied);
      return world;
    };
    return {
      node,
      handle: node.handle,
      view: node.props.layout?.view,
      modalBlocked: !!this.activeModal && !inside(node, this.activeModal),
      visible,
      parentID,
      focusable: typeof node.applied.focusable === "boolean" ? node.applied.focusable : undefined,
      local: rect,
      get global() {
        return affineBounds(readWorld(), rect.width, rect.height);
      },
      get world() {
        return readWorld();
      },
    };
  }
  reserve(
    dirty: readonly PlacedElement[],
    retired: readonly PlacedElement[],
    moved?: ReadonlySet<Element>,
  ) {
    if (moved) this.duplicates?.moved(moved);
    const release = (node: PlacedElement) => {
      this.duplicates?.release(node);
      if (node.placementID !== undefined && this.owners.get(node.placementID) === node)
        this.owners.delete(node.placementID);
      node.placementID = undefined;
    };
    for (const node of retired) {
      this.modalScopes.delete(node);
      this.focusableNodes.delete(node);
    }
    for (const node of dirty) {
      if (node.props.layout?.accessibility?.modal && node.attached) this.modalScopes.add(node);
      else if (this.modalScopes.size) this.modalScopes.delete(node);
      if (node.attached && (node.props.fields?.focusable ?? node.props.layout?.focusable) === true)
        this.focusableNodes.add(node);
      else if (this.focusableNodes.size) this.focusableNodes.delete(node);
    }
    if (this.modalScopes.size || this.activeModal) this.updateModal(dirty);
    this.removedIDs.clear();
    for (const node of retired) {
      if (node.placementID !== undefined) this.removedIDs.add(node.placementID);
      release(node);
    }
    for (const node of dirty)
      if (
        node.placementID !== undefined &&
        node.publishedPlacement?.reservedFor !== node.props.layout?.id
      )
        release(node);
    for (const node of dirty) {
      const id = node.props.layout?.id;
      if (
        !node.attached ||
        (!node.rect && !node.layoutOwner?.rect) ||
        id === undefined ||
        node.placementID !== undefined
      )
        continue;
      let available = id,
        number = 2;
      let owner: PlacedElement | undefined;
      while ((owner = this.owners.get(available))) {
        (this.duplicates ??= new DuplicateIDs()).collision(node, owner);
        available = id + "~" + number++;
      }
      if (available !== id)
        warnOnce(
          "direct-duplicate-id",
          "C03_VIEW_ID",
          'Repeated nativeID "' + id + '" uses a suffixed placement ID.',
        );
      this.removedIDs.delete(available);
      this.owners.set(available, node);
      node.placementID = available;
      (node.publishedPlacement ??= initialState()).reservedFor = id;
    }
    this.duplicates?.resolve(this.owners, this.removedIDs);
  }
  private updateModal(dirty: readonly PlacedElement[]) {
    let active: PlacedElement | undefined;
    let highest: number[] | undefined;
    for (const node of this.modalScopes) {
      let hidden = false;
      for (let at: Element | undefined = node; at; at = at.parent) {
        const layout = at.overrides?.layout ?? at.props.layout;
        if (
          // A covered screen can keep a removed native subtree until reveal.
          // Its detached React branch has already relinquished modal ownership.
          (!at.parent && at !== node.scene.root) ||
          at.hidden ||
          at.covered ||
          at.props.fields?.visible === false ||
          layout?.accessibilityElementsHidden ||
          layout?.importantForAccessibility === "no-hide-descendants"
        ) {
          hidden = true;
          break;
        }
      }
      if (hidden) continue;
      if (!active) {
        active = node;
        continue;
      }
      const path = modalPath(node);
      if (paintedAbove(path, (highest ??= modalPath(active)))) {
        active = node;
        highest = path;
      }
    }
    const changed = active !== this.activeModal;
    if (changed) {
      this.activeModal = active;
      this.modalVersion++;
      this.speech?.modalChanged();
      this.presentedGeometry = true;
      this.presentedIneligible ||= active !== undefined;
    }
    // An ownership or ancestry change can move existing controls across the
    // scope. Otherwise only newly eligible or edited controls need a fence.
    const moved =
      changed ||
      dirty.some(
        (node) => node.publishedPlacement?.parent && node.publishedPlacement.parent !== node.parent,
      );
    for (const node of moved ? this.focusableNodes : dirty) {
      if (!moved && !this.focusableNodes.has(node)) continue;
      const blocked = !!active && !inside(node, active);
      if (!!node.modalBlocked === blocked) continue;
      node.modalBlocked = blocked;
      node.scene.mark(node, FIELDS);
    }
  }
  publish(dirty: readonly PlacedElement[], retired: readonly PlacedElement[]) {
    this.renamed = undefined;
    if (!dirty.length && !retired.length) return [];
    // Labels can depend on any published text. A cached world transform
    // only needs its ancestors checked after an inherited change.
    this.nameEpoch++;
    if (this.presentedGeometry || retired.length) this.epoch = this.nameEpoch;
    this.navigationChanged = this.presentedGeometry;
    this.presentedGeometry = false;
    this.eligibilityChanged = this.presentedIneligible;
    this.presentedIneligible = false;
    this.walk = this.geometry();
    for (const node of retired) {
      const state = node.publishedPlacement;
      if (state?.id !== undefined) this.navigationChanged = true;
      if (this.speech) {
        this.speech.changed(node);
        this.speech.changed(node, true);
        if (state?.id !== undefined) this.speech.changed(state.id);
        this.speech.forget(node);
        this.speech.pending.delete(node);
        if (this.focusedSpeech === node) this.focusedSpeech = undefined;
      }
      this.live?.delete(node);
      if (state?.layout?.focusPresentation?.label) this.focusTitleCount--;
      if (state?.id !== undefined || state?.tag !== undefined) this.forget(node, state);
      node.publishedPlacement = undefined;
    }
    const callbacks: PlacedElement[] = [];
    for (const node of dirty) {
      if (!node.attached || (!node.ref && !node.layoutOnly)) continue;
      const state = (node.publishedPlacement ??= initialState()),
        p = node.overrides?.layout ?? node.props.layout;
      const id = node.placementID;
      const old = state.layout;
      const live = p?.accessibility?.live;
      if (live && live !== "none" && id !== undefined) {
        if (!this.live?.has(node)) {
          (this.live ??= new Set()).add(node);
          this.speech?.pending.add(node);
        }
      } else if (this.live?.delete(node) && node !== this.focusedSpeech) this.speech?.forget(node);
      if (this.speech) {
        this.speech.changed(node);
        if (id !== state.id) {
          if (id !== undefined) this.speech.changed(id);
          if (state.id !== undefined) this.speech.changed(state.id);
        }
      }
      if (!!old?.focusPresentation?.label !== !!p?.focusPresentation?.label)
        this.focusTitleCount += p?.focusPresentation?.label ? 1 : -1;
      const changedBox =
        state.solved !== node.rect &&
        (!state.solved || !node.rect || !sameRect(state.solved, node.rect));
      let changedExposure =
        state.parent !== node.parent ||
        old?.importantForAccessibility !== p?.importantForAccessibility ||
        old?.accessibilityElementsHidden !== p?.accessibilityElementsHidden ||
        old?.accessible !== p?.accessible ||
        old?.style?.display !== p?.style?.display;
      let changedSpace = state.parent !== node.parent || state.id !== id;
      // Registration cleanup already retires presses and requests on unmount.
      // A surviving control can also lose admission through its own fields or a
      // hidden/reparented ancestor. Only those publications need an input check.
      if (state.parent && changedSpace) this.eligibilityChanged = true;
      let changedEligibility = false;
      if (!changedSpace && node.pendingFields) {
        for (const { key, value } of node.pendingFields) {
          if (state.parent && (key === "focusable" || key === "visible") && value === false)
            this.eligibilityChanged = true;
          if (key === "visible") changedExposure = true;
          if (key === "focusable") changedEligibility = true;
          else if (
            key === "visible" ||
            key === "translation" ||
            key === "scale" ||
            key === "rotation" ||
            key === "scaleRotateCenter"
          ) {
            changedSpace = true;
          }
        }
      }
      // A new snapshot of this node can carry different event handlers or
      // accessibility semantics even when its box has stayed in place.
      state.placement = undefined;
      if (changedExposure) this.speech?.changed(node, true);
      if (changedSpace || changedExposure || old?.pointerEvents !== p?.pointerEvents) {
        // Resolving a descendant always resolves its parent first. A new
        // branch therefore cannot invalidate an existing world transform.
        if (state.worldVersion !== -1) this.epoch = this.nameEpoch;
        state.worldDirty = true;
      }
      if (!this.navigationChanged) {
        const prev = old?.focusTargets,
          next = p?.focusTargets;
        this.navigationChanged =
          changedSpace ||
          changedBox ||
          changedEligibility ||
          old?.view !== p?.view ||
          old?.nativeTag !== p?.nativeTag ||
          old?.focusable !== p?.focusable ||
          prev?.left !== next?.left ||
          prev?.right !== next?.right ||
          prev?.up !== next?.up ||
          prev?.down !== next?.down;
      }
      state.solved = node.rect;
      if (state.id !== id || state.tag !== (p?.nativeTag ?? undefined)) {
        if (
          state.id !== undefined &&
          id !== undefined &&
          state.id !== id &&
          state.tag !== undefined &&
          state.tag === p?.nativeTag
        )
          (this.renamed ??= new Map()).set(state.id, id);
        if (state.id !== undefined || state.tag !== undefined) this.forget(node, state);
        if (id !== undefined) {
          this.ids.set(id, node);
          state.order = this.nextOrder++;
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
      state.scrollX = scroll?.[0];
      state.scrollY = scroll?.[1];
      state.local =
        scroll && !node.scrollByYoga && r
          ? {
              x: Math.fround(r.x + Math.fround(scroll[0])),
              y: Math.fround(r.y + Math.fround(scroll[1])),
              width: r.width,
              height: r.height,
            }
          : r;
      if (p?.onLayout && state.local) {
        const logical = node.layout?.logicalRect;
        const rect =
          logical && scroll && !node.scrollByYoga
            ? {
                x: Math.fround(logical.x + Math.fround(scroll[0])),
                y: Math.fround(logical.y + Math.fround(scroll[1])),
                width: logical.width,
                height: logical.height,
              }
            : (logical ?? state.local);
        state.callbackRect = rect;
        if (!state.delivered || !sameRect(state.delivered, rect)) callbacks.push(node);
      }
    }
    return callbacks;
  }
  deliver(nodes: readonly PlacedElement[]) {
    for (const node of nodes) {
      if (!node.attached) continue;
      const state = this.resolve(node),
        rect = state.callbackRect,
        callback = node.props.layout?.onLayout;
      if (!rect || !callback || (state.delivered && sameRect(state.delivered, rect))) continue;
      if (!state.shown) {
        if (node.scene.deferCoveredLayout(node, rect))
          coveredCollectionLayouts.get(callback)?.(rect);
        continue;
      }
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

function inside(node: Element, ancestor: Element) {
  for (let at: Element | undefined = node; at; at = at.parent) if (at === ancestor) return true;
  return false;
}
function modalPath(node: Element) {
  const path: number[] = [];
  for (let at: Element | undefined = node; at?.parent; at = at.parent)
    path.push(at.parent.children.indexOf(at), Number(at.style.zIndex ?? 0));
  return path.reverse();
}
