declare const __RNR_PERF_TRACE__: boolean;
import { createContext, version as reactVersion, type ReactNode } from "react";
import Reconciler from "react-reconciler";
import {
  ConcurrentRoot,
  DefaultEventPriority,
  DiscreteEventPriority,
  NoEventPriority,
} from "react-reconciler/constants";
import {
  RokuHostError,
  type SceneFields,
  type SceneFieldListener,
  type SceneGraphPort,
  type SceneNodeRef,
  type SceneValue,
} from "../scene/sceneGraph.types";
import type { NativeLayout } from "../react-native/nativeLayout";
import { captureStyleOf, sameHostProps, type StyleCapture } from "./hostPropsEquality";

export interface SceneElementProps {
  readonly children?: ReactNode;
  readonly fields?: SceneFields;
  readonly events?: Readonly<Record<string, SceneFieldListener>>;
  readonly layout?: NativeLayout;
  readonly backgroundFields?: SceneFields;
}

export interface SceneTreeElement {
  readonly kind: "element";
  readonly hidden?: boolean;
  readonly type: string;
  readonly props: SceneElementProps;
  readonly handle: SceneHandle;
  /** The element it is a child of, if that is an element. */
  readonly parent?: SceneTreeElement;
  readonly children: readonly (
    SceneTreeElement | { readonly kind: "text"; readonly text: string; readonly hidden: boolean }
  )[];
}

export interface SceneRootOptions {
  /** Opt into React's development StrictMode effect/ref replay at the root. */
  strictMode?: boolean;
  prepareFields?(
    tree: readonly SceneTreeElement[],
    reactCommit?: boolean,
  ):
    | ReadonlyMap<SceneTreeElement, SceneFields>
    | Promise<ReadonlyMap<SceneTreeElement, SceneFields>>;
  /** Layout owns line fields; the reconciler owns their native lifetime. */
  inlineTextLines?(node: SceneTreeElement): readonly SceneFields[];
  afterCommit?(tree: readonly SceneTreeElement[]): void;
  /**
   * Called inside the native batch of a commit, once everything it creates and writes is in
   * place and before what it removes is: the place to give focus to a control that is
   * replacing one that is about to go, so that focus is never between the two.
   */
  handover?(tree: readonly SceneTreeElement[]): void;
  /** A React commit changed nothing in the tree, so there was nothing to write. */
  afterIdleCommit?(): void;
}

type PreparedFields = ReadonlyMap<SceneTreeElement, SceneFields>;
type SceneChanges = ReadonlySet<SceneTreeElement>;
interface PreparedSceneRootOptions extends SceneRootOptions {
  /** Retire an in-flight plan before deferring its replacement to the next microtask. */
  cancelPendingFields?(): void;
  prepareFields?(
    tree: readonly SceneTreeElement[],
    reactCommit?: boolean,
    changes?: SceneChanges,
    /** The commit before this one was never applied: `changes` include what it changed. */
    unapplied?: boolean,
    /** Elements that gained or lost children, and what was removed, since the last applied commit. */
    structure?: SceneStructure,
  ): PreparedFields | Promise<PreparedFields>;
}

/** Counters for tests and host benchmarks: how the commits that were applied wrote the native tree. */
export const sceneCommitStatistics = {
  /** Commits that visited the whole native tree. */
  full: 0,
  /** Commits that wrote only the fields of the nodes they changed. */
  stable: 0,
  /** Commits that created and removed nodes and wrote only the fields of what changed. */
  edited: 0,
};

const stableGeometry = new WeakMap<PreparedFields, Map<SceneTreeElement, SceneFields> | null>();
const generatedFields = new WeakSet<SceneFields>();
const keptSubtrees = new WeakMap<
  PreparedFields,
  ReadonlyMap<SceneTreeElement, readonly SceneTreeElement[]>
>();

/**
 * Only the native layout owner can attest that, below each given root, every
 * element's planned fields are the ones already applied and nothing else about
 * it changed: the commit then leaves those descendants alone.
 */
export function reuseKeptSubtrees(
  fields: PreparedFields,
  below: ReadonlyMap<SceneTreeElement, readonly SceneTreeElement[]>,
): void {
  keptSubtrees.set(fields, below);
}

/** Only the native layout owner can attest that it reused the committed geometry. */
export function reuseSceneGeometry(
  fields: PreparedFields,
  base?: Map<SceneTreeElement, SceneFields>,
): void {
  stableGeometry.set(fields, base ?? null);
}

/** Renderer-owned scalar inputs, detached from application objects. */
export function generatedSceneFields<T extends Readonly<Record<string, boolean | number | string>>>(
  fields: T,
): T {
  generatedFields.add(fields);
  return Object.freeze(fields);
}

export interface SceneHandle {
  readonly nativeRef: SceneNodeRef | null;
}

interface TextNode {
  readonly kind: "text";
  text: string;
  hidden: boolean;
}
interface ElementNode {
  readonly kind: "element";
  readonly type: string;
  props: SceneElementProps;
  /** Copies of the styles as last accepted, to tell a new props object that changes nothing. */
  styleCapture: StyleCapture;
  radiusCapture: StyleCapture;
  readonly children: HostChild[];
  background?: ElementNode;
  readonly handle: SceneHandle;
  ref: SceneNodeRef | null;
  hidden: boolean;
  /** Mutation stamp of the node's own props, and of its list of children. */
  touched: number;
  reshaped: number;
  /** The latest stamp of any element below it, and how many elements are below it. */
  below: number;
  size: number;
  parent?: ElementNode;
  appliedFields: SceneFields;
  appliedAuthoredFields?: SceneFields;
  appliedEvents?: SceneElementProps["events"];
  inlineLines: { ref: SceneNodeRef; fields: SceneFields }[];
  readonly subscriptions: Map<string, () => void>;
}
type HostChild = ElementNode | TextNode;
interface Parent {
  readonly children: HostChild[];
}
interface RootState extends Parent {
  readonly port: SceneGraphPort;
  realized: Map<ElementNode, SceneNodeRef>;
  parents: Map<ElementNode, SceneNodeRef>;
  orders: Map<SceneNodeRef, SceneNodeRef[]>;
  commit(reactCommit?: boolean, changes?: SceneChanges, structure?: SceneStructure): void;
  /** Whether no native error is waiting to be cleared by the next commit. */
  settled(): boolean;
  /** A commit that changed nothing: there is nothing to lay out or write. */
  idle(): void;
  /** Set while a commit is written: it hands focus over once its fields are written. */
  handover?: () => void;
  error: Error | null;
  errorGeneration: number;
  errorKind: "native" | "react" | null;
  generation: number;
  pending: Promise<void>;
  focusPresentation?: {
    nodes: Set<ElementNode>;
    timer: ReturnType<typeof setTimeout>;
    /** What the early writes put on each node. While `holds()` (the device has
     * not reported the focus the writes anticipate), a commit that is not about
     * that focus leaves these fields as written instead of reverting them. */
    values: Map<ElementNode, Record<string, SceneValue>>;
    holds: () => boolean;
    /** The rollback commit asserts every canonical field. */
    rollingBack?: boolean;
  };
}

const HOST_TYPES = new Set([
  "group",
  "rectangle",
  "label",
  "multiStyleLabel",
  "inlineText",
  "poster",
  "font",
  "video",
  "audio",
  "soundEffect",
  "RNRAnimatedImage",
  "contentNode",
  "effect",
  "maskGroup",
]);
const references = new WeakMap<object, SceneHandle>();
const elementsByHandle = new WeakMap<SceneHandle, ElementNode>();
const fieldForgets = new WeakMap<SceneRoot, (handle: SceneHandle, fields: string[]) => void>();
const opacityUpdates = new WeakMap<SceneRoot, (handle: SceneHandle, value: number) => boolean>();

export type FocusPresentationWrite = {
  readonly node: SceneTreeElement;
  readonly fields: Readonly<
    | { color: string }
    | { visible: boolean }
    | { text: string; numLines: number; height?: number }
    | {
        opacity?: number;
        visible?: boolean;
        translation?: readonly number[];
        maskOffset?: readonly number[];
        scale?: readonly number[];
        rotation?: number;
        scaleRotateCenter?: readonly number[];
      }
  >;
};
const focusPresentations = new WeakMap<
  SceneRoot,
  (
    target: SceneTreeElement,
    writes: readonly FocusPresentationWrite[],
    holdRollback?: () => boolean,
  ) => boolean
>();
const focusPresentationReadiness = new WeakMap<SceneRoot, () => boolean>();
export type SceneFieldWrite = {
  readonly node: SceneTreeElement;
  readonly fields: Readonly<Record<string, SceneValue>>;
};
const sceneFieldWrites = new WeakMap<SceneRoot, (writes: readonly SceneFieldWrite[]) => boolean>();

/** True when a presentation would not be declined for the root's own state: no
 * unfinished commit and no earlier presentation waiting for React. Callers check
 * it before doing any work to plan one. */
export function canSubmitFocusPresentation(root: SceneRoot): boolean {
  return focusPresentationReadiness.get(root)?.() ?? false;
}

/** Submit layout-owner-approved fields without synthesizing a focus observation. */
export function trySubmitFocusPresentation(
  root: SceneRoot,
  target: SceneTreeElement,
  writes: readonly FocusPresentationWrite[],
  holdRollback?: () => boolean,
): boolean {
  return focusPresentations.get(root)?.(target, writes, holdRollback) ?? false;
}

/**
 * Write layout-owner-approved fields of committed nodes in one native batch,
 * ahead of the React commit that owns them. Joins the presentation that is
 * waiting for React, if any. Declines (writing nothing) while a commit is
 * unfinished or a node is not realized. Writing nothing because every field
 * already has its value also succeeds.
 */
export function trySubmitSceneFields(root: SceneRoot, writes: readonly SceneFieldWrite[]): boolean {
  return sceneFieldWrites.get(root)?.(writes) ?? false;
}

/**
 * The render thread wrote these fields of a node behind the renderer's back:
 * stop treating them as applied, so the next write or commit asserts them again
 * instead of finding them equal to what it believes is there.
 */
export function forgetAppliedFields(root: SceneRoot, handle: SceneHandle, fields: string[]): void {
  fieldForgets.get(root)?.(handle, fields);
}

/** Internal native-host bridge. Decline unless the entire native commit is stable. */
export function tryUpdateCommittedOpacity(
  root: SceneRoot,
  handle: SceneHandle,
  value: number,
): boolean {
  return opacityUpdates.get(root)?.(handle, value) ?? false;
}

export function sceneNodeReference(handle: SceneHandle): Readonly<Record<string, unknown>> {
  const token = Object.freeze({});
  references.set(token, handle);
  return token;
}
function resolveReferences(value: unknown): unknown {
  if (value && typeof value === "object" && references.has(value)) {
    const ref = references.get(value)!.nativeRef;
    if (!ref)
      throw new RokuHostError("TREE_REFERENCE", "A field references an unrealized scene node");
    return ref;
  }
  if (Array.isArray(value)) return value.map(resolveReferences);
  if (value && typeof value === "object" && !("id" in value && "type" in value))
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, resolveReferences(entry)]),
    );
  return value;
}
const EMPTY_CONTEXT = Object.freeze({});
const ACTIVATION_FIELDS = new Set(["uri", "maskUri", "control"]);
let currentPriority: Reconciler.EventPriority = NoEventPriority;
/**
 * Microtasks React queued while a deferred handler runs, for `flushDeferred`.
 * The variable is shared by every root, on the assumption that one handler
 * runs at a time (handlers are synchronous, and `runDeferred` restores the
 * previous value when it returns). A microtask that another root queues from
 * inside a handler is held with this root's and is still run: `flushDeferred`
 * always empties the list, so that root's work only waits for this render.
 */
let heldMicrotasks: Array<() => void> | undefined;
/** Handlers of one native event reach `runDeferred` within this many ms. */
const sameEventWindowMs = 2;

function equalField(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (depth > 32 || !a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => equalField(item, b[index], depth + 1))
    );
  // Scene node references are capabilities, so retain their identity semantics.
  if (("id" in a && "type" in a) || ("id" in b && "type" in b)) return false;
  const entries = Object.entries(a),
    record = b as Record<string, unknown>;
  return (
    entries.length === Object.keys(b).length &&
    entries.every(
      ([key, value]) => Object.hasOwn(b, key) && equalField(value, record[key], depth + 1),
    )
  );
}

// The applied fields contain resolved values and snapshots of authored arrays.
// Reference tokens and general compound values need the full resolution path.
function sameScalarFieldInputs(fields: SceneFields, applied: SceneFields): boolean {
  const keys = Object.keys(fields);
  if (keys.length !== Object.keys(applied).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(applied, key)) return false;
    const value = fields[key],
      previous = applied[key];
    if (Array.isArray(value)) {
      if (
        !Array.isArray(previous) ||
        value.length !== previous.length ||
        Object.getPrototypeOf(value) !== Array.prototype ||
        Object.hasOwn(value, "constructor") ||
        Object.hasOwn(value, "map")
      )
        return false;
      for (let i = 0; i < value.length; i++) {
        const item: unknown = value[i];
        if (
          !Object.hasOwn(value, i) ||
          (item !== null && typeof item === "object") ||
          !Object.is(item, previous[i])
        )
          return false;
      }
    } else if (!Object.is(value, previous)) {
      return false;
    } else if (
      value &&
      typeof value === "object" &&
      (references.has(value) || !("id" in value && "type" in value))
    ) {
      return false;
    }
  }
  return true;
}

const textParents = new WeakMap<TextNode, ElementNode | RootState>();
// React performs the mutation phase synchronously between these two commit hooks.
let mutations:
  | {
      structural: boolean;
      nodes: Set<SceneTreeElement>;
      /** Elements that gained or lost children, when that is all that changed in structure. */
      edited: Set<ElementNode>;
      /** Elements that were removed from their parent. */
      removed: Set<ElementNode>;
    }
  | undefined;

function noteStructureChange(): void {
  if (mutations) mutations.structural = true;
}

/**
 * What a commit changed in structure that a native root can plan and write from
 * what changed: an element got a new child, or lost one. A parent that was moved,
 * hidden, or is not an element is no such change.
 */
export interface SceneStructure {
  readonly edited: ReadonlySet<SceneTreeElement>;
  readonly removed: ReadonlySet<SceneTreeElement>;
}

// Every change to a host element's props or children takes the next stamp, so a
// planner can tell that a subtree is as it was when it last planned it.
let mutationStamp = 0;

/** Note a mutation of `node` on every element above it, so a subtree's state is read in one step. */
function stampAbove(node: ElementNode, stamp: number): void {
  for (let above = node.parent; above; above = above.parent) above.below = stamp;
}
function touch(node: ElementNode): void {
  node.touched = ++mutationStamp;
  stampAbove(node, mutationStamp);
}
function reshape(parent: unknown): void {
  const node = parent as Partial<ElementNode>;
  if (node.kind !== "element") return;
  node.reshaped = ++mutationStamp;
  stampAbove(node as ElementNode, mutationStamp);
}
/** Count `delta` more elements below `node` and everything above it. */
function resize(node: ElementNode | undefined, delta: number): void {
  for (let at = node; at; at = at.parent) at.size += delta;
}
function adopt(parent: ElementNode | RootState, child: HostChild): void {
  if (child.kind !== "element" || child.parent === parent) return;
  if (child.parent) resize(child.parent, -(1 + child.size));
  const owner = "kind" in parent ? (parent as ElementNode) : undefined;
  child.parent = owner;
  resize(owner, 1 + child.size);
}
function release(parent: ElementNode | RootState, child: HostChild): void {
  if (child.kind !== "element" || child.parent !== parent) return;
  resize(child.parent, -(1 + child.size));
  child.parent = undefined;
}

/** The stamp of the latest mutation of any host element. */
export function currentMutationStamp(): number {
  return mutationStamp;
}

/**
 * Whether no element of the subtree has been mutated since `stamp`: its props,
 * its children, its text and its visibility are what they were. With `self`
 * false the root's own props may have changed (a display toggle), though not
 * its children.
 */
export function subtreeUnchangedSince(root: SceneTreeElement, stamp: number, self = true): boolean {
  return unchangedSubtreeSize(root, stamp, self) >= 0;
}

/**
 * The number of elements below the root when none of the subtree has been
 * mutated since `stamp` (see {@link subtreeUnchangedSince}), otherwise -1.
 */
export function unchangedSubtreeSize(root: SceneTreeElement, stamp: number, self = true): number {
  const node = root as unknown as ElementNode;
  return (self && node.touched > stamp) || node.reshaped > stamp || node.below > stamp
    ? -1
    : node.size;
}

function insert(parent: ElementNode | RootState, child: HostChild, before?: HostChild): void {
  if (before === child) return;
  const existing = parent.children.indexOf(child);
  if (existing >= 0) parent.children.splice(existing, 1);
  const index = before ? parent.children.indexOf(before) : parent.children.length;
  if (index < 0)
    throw new RokuHostError("TREE_ANCHOR", "React requested an absent insertion anchor");
  parent.children.splice(index, 0, child);
  if (child.kind === "text") textParents.set(child, parent);
  adopt(parent, child);
  reshape(parent);
}

const isElement = (parent: Parent | RootState): parent is ElementNode =>
  (parent as Partial<ElementNode>).kind === "element";

function insertCommitted(
  parent: ElementNode | RootState,
  child: HostChild,
  before?: HostChild,
): void {
  if (
    mutations &&
    child.kind === "element" &&
    isElement(parent) &&
    child.parent === undefined &&
    child.ref === null
  )
    mutations.edited.add(parent);
  else noteStructureChange();
  insert(parent, child, before);
}

function remove(parent: Parent, child: HostChild): void {
  const index = parent.children.indexOf(child);
  if (index < 0)
    throw new RokuHostError("TREE_PARENT", "React requested removal from an unrelated parent");
  parent.children.splice(index, 1);
  if (child.kind === "text" && textParents.get(child) === parent) textParents.delete(child);
  release(parent as ElementNode | RootState, child);
  reshape(parent);
  if (mutations && child.kind === "element" && isElement(parent)) {
    mutations.edited.add(parent);
    mutations.removed.add(child);
  } else noteStructureChange();
}

/** The early-written fields a commit must leave alone while the preview holds. */
function heldPreviewFields(root: RootState, node: ElementNode): SceneFields | undefined {
  const preview = root.focusPresentation;
  if (!preview || preview.rollingBack) return undefined;
  const held = preview.values.get(node);
  return held && preview.holds() ? held : undefined;
}

function updateFields(
  root: RootState,
  child: ElementNode,
  ref: SceneNodeRef,
  prepared: SceneFields | undefined,
): SceneFields | undefined {
  const { port } = root;
  const held = prepared && heldPreviewFields(root, child);
  const layoutFields = held ? { ...prepared, ...held } : prepared;
  const authored = child.props.fields;
  const inputs = { ...authored, ...layoutFields };
  const rawLabel =
    child.type === "label" && child.children.length > 0 && !("text" in (layoutFields ?? {}));
  const hasVisibility = !["font", "contentNode", "effect", "audio", "soundEffect"].includes(
    child.type,
  );
  // Only fold visibility into the raw input when it needs no reference resolution.
  const simpleVisibility = inputs.visible == null || typeof inputs.visible !== "object";
  const reuse = !rawLabel && simpleVisibility && (!("id" in inputs) || !("type" in inputs));
  if (reuse && hasVisibility) inputs.visible = !child.hidden && inputs.visible !== false;
  let fields: Record<string, import("../scene/sceneGraph.types").SceneValue> | undefined;
  if (!reuse || !sameScalarFieldInputs(inputs, child.appliedFields)) {
    fields = resolveReferences(inputs) as Record<
      string,
      import("../scene/sceneGraph.types").SceneValue
    >;
    if (rawLabel) {
      if (child.children.some((item) => item.kind !== "text"))
        throw new RokuHostError("LABEL_CHILD", "Raw SceneGraph labels admit text children only");
      fields = {
        ...fields,
        text: child.children
          .map((item) => (item.kind === "text" && !item.hidden ? item.text : ""))
          .join(""),
      };
    }
    if (!reuse && hasVisibility)
      fields = {
        ...fields,
        visible: !child.hidden && fields.visible !== false,
      };
    for (const field of Object.keys(child.appliedFields))
      if (!(field in fields)) port.set(ref, field, null);
    // Loading/playing can begin as soon as these fields are written. Install
    // subscriptions and geometry first, including for cached local images.
    for (const [field, value] of Object.entries(fields)) {
      if (ACTIVATION_FIELDS.has(field)) continue;
      if (!equalField(value, child.appliedFields[field])) port.set(ref, field, value);
    }
  }
  const eventInputs = child.props.events;
  const events = eventInputs ?? {};
  for (const [field, unsubscribe] of child.subscriptions) {
    if (!(field in events)) {
      unsubscribe();
      child.subscriptions.delete(field);
    }
  }
  for (const field of Object.keys(events)) {
    if (!child.subscriptions.has(field)) {
      child.subscriptions.set(
        field,
        port.subscribe(ref, field, (value) => {
          if (child.ref === ref && root.realized.get(child) === ref)
            child.props.events?.[field]?.(value);
        }),
      );
    }
  }
  child.appliedAuthoredFields = authored;
  child.appliedEvents = eventInputs;
  return fields;
}

function applyActivationFields(
  port: SceneGraphPort,
  child: ElementNode,
  ref: SceneNodeRef,
  fields: SceneFields | undefined,
): void {
  if (!fields) return;
  for (const field of ACTIVATION_FIELDS)
    if (field in fields && !equalField(fields[field], child.appliedFields[field]))
      port.set(ref, field, fields[field]);
  child.appliedFields = fields;
}

/** Text that the renderer draws as one bitmap: a poster of a single text style. */
export function isRasterText(node: SceneTreeElement): boolean {
  const layout = node.props.layout;
  return node.type === "poster" && layout?.textRaster === true && !layout.inlineRaster;
}

/** These generated host nodes carry immutable scalar native inputs. */
export function hasGeneratedSceneFields(node: SceneTreeElement): boolean {
  const { fields, events } = node.props;
  return (
    !!fields &&
    generatedFields.has(fields) &&
    (!events || Object.isFrozen(events)) &&
    (node.type === "group" ||
      node.type === "rectangle" ||
      node.type === "label" ||
      (node.type === "poster" && node.props.layout === plainImageLayout) ||
      isRasterText(node))
  );
}

/**
 * Whether the element and everything below it is paint that follows its
 * parent's rectangle (a background, a border side, a surface, a resource): it
 * takes no part in layout and has no placement of its own, so adding or
 * removing it changes only its own fields.
 */
export function isPaintSubtree(node: SceneTreeElement): boolean {
  const layout = node.props.layout;
  if (
    !layout ||
    layout.id !== undefined ||
    layout.accessibility ||
    layout.focusable !== undefined ||
    layout.paintWrapper ||
    !(layout.decoration || layout.resource)
  )
    return false;
  return node.children.every((child) => child.kind === "element" && isPaintSubtree(child));
}

/** The elements of the subtrees, parents first. */
export function subtreeElements(roots: Iterable<SceneTreeElement>): SceneTreeElement[] {
  const found: SceneTreeElement[] = [];
  const seen = new Set<SceneTreeElement>();
  const collect = (node: SceneTreeElement) => {
    if (seen.has(node)) return;
    seen.add(node);
    found.push(node);
    for (const child of node.children) if (child.kind === "element") collect(child);
  };
  for (const root of roots) collect(root);
  return found;
}

function commitStableFields(
  root: RootState,
  previous: PreparedFields,
  prepared: PreparedFields,
  changes: SceneChanges,
  sparse: boolean,
  /** Elements this commit made, written with their whole tree, and how many it added net. */
  made?: { readonly nodes: ReadonlySet<ElementNode>; readonly delta: number },
): boolean {
  if ((sparse ? previous : prepared).size + (made?.delta ?? 0) !== root.realized.size) return false;
  const affected: ElementNode[] = [];
  // Full commits retain nodes in native sibling order. Keep that write order
  // without allocating nodes, sorting siblings or rebuilding the ownership maps.
  for (const node of root.realized.keys()) {
    if (made?.nodes.has(node)) continue;
    const previewed = root.focusPresentation?.nodes.has(node);
    const changed = prepared.get(node);
    if (sparse && !changed && !previewed && !changes.has(node)) continue;
    const before = previous.get(node);
    const next = changed ?? (sparse ? before : undefined);
    if (!next || !before) return false;
    if (!hasGeneratedSceneFields(node)) {
      // Authored fields that are not renderer-generated scalars (decorations'
      // effects, masks, app host nodes) cannot be compared cheaply; the field
      // writer compares them with what was applied, so it sees every node a
      // commit changed or replanned.
      if (root.focusPresentation?.nodes.has(node) || changes.has(node) || next !== before) {
        // A paragraph's native lines are written only by a full commit.
        if (node.type === "inlineText") return false;
        affected.push(node);
      }
      continue;
    }
    if (root.focusPresentation) {
      const inputs = { ...node.props.fields, ...next, ...heldPreviewFields(root, node) };
      if (inputs.visible == null || typeof inputs.visible !== "object")
        inputs.visible = !node.hidden && inputs.visible !== false;
      const events = Object.keys(node.props.events ?? {});
      if (
        (node.type !== "label" || "text" in next) &&
        !("type" in inputs && "id" in inputs) &&
        sameScalarFieldInputs(inputs, node.appliedFields) &&
        events.length === node.subscriptions.size &&
        events.every((field) => node.subscriptions.has(field))
      )
        continue;
    }
    // A prepared change may come from a different node or from native font
    // readiness. A reconciler mutation alone is insufficient to identify it.
    const authored = node.props.fields!;
    const applied = node.appliedAuthoredFields;
    const authoredChanged =
      changes.has(node) &&
      (!applied ||
        !generatedFields.has(applied) ||
        node.props.events !== node.appliedEvents ||
        (node.type === "label" && !("text" in next)) ||
        (authored !== applied && !sameScalarFieldInputs(authored, applied)));
    if (previewed || authoredChanged || (next !== before && !sameScalarFieldInputs(next, before)))
      affected.push(node);
  }
  if (affected.length)
    root.port.batch(() => {
      for (const node of affected) {
        const ref = root.realized.get(node)!;
        applyActivationFields(
          root.port,
          node,
          ref,
          updateFields(
            root,
            node,
            ref,
            prepared.get(node) ?? (sparse ? previous.get(node) : undefined),
          ),
        );
      }
      // Whatever a control needs to take focus is written: it can be given it in this batch.
      root.handover?.();
    });
  return true;
}

/** Put a parent's native children in `order`, moving as few as it takes. */
function reorderNative(
  port: SceneGraphPort,
  parentRef: SceneNodeRef,
  order: readonly SceneNodeRef[],
  previous: readonly SceneNodeRef[] | undefined,
): void {
  if (
    previous &&
    previous.length === order.length &&
    !previous.some((ref, index) => ref !== order[index])
  )
    return;
  const desired = new Set(order),
    working = previous?.filter((ref) => desired.has(ref)) ?? [];
  let before: SceneNodeRef | undefined;
  for (let index = order.length - 1; index >= 0; index--) {
    const ref = order[index],
      current = working.indexOf(ref);
    if (current < 0 || working[current + 1] !== before) {
      port.insert(parentRef, ref, before);
      if (current >= 0) working.splice(current, 1);
      const position = before ? working.indexOf(before) : working.length;
      working.splice(position, 0, ref);
    }
    before = ref;
  }
}

/** The element children of a parent in native order: by zIndex, then as authored. */
function nativeChildren(parent: Parent): ElementNode[] {
  return parent.children
    .filter((child): child is ElementNode => child.kind === "element")
    .map((node, index) => ({ node, index, z: Number(node.props.layout?.style?.zIndex ?? 0) }))
    .sort((a, b) => a.z - b.z || a.index - b.index)
    .map((entry) => entry.node);
}

/** Whether the element is part of the mounted tree. */
function attached(root: RootState, node: ElementNode): boolean {
  let top = node;
  while (top.parent) top = top.parent;
  return root.children.includes(top);
}

/** Text draws its own runs: what is below it has no native nodes of its own. */
const drawsItsOwnText = (node: ElementNode) =>
  node.type === "label" ||
  node.type === "multiStyleLabel" ||
  node.type === "inlineText" ||
  !!node.props.layout?.textRaster;

/** The elements of a subtree that have a native node, parents first. */
function nativeSubtree(node: ElementNode): ElementNode[] {
  const found = [node];
  if (!drawsItsOwnText(node))
    for (const child of node.children)
      if (child.kind === "element") found.push(...nativeSubtree(child));
  return found;
}

/**
 * Write a commit that only added and removed paint (a background, a border, an
 * image) below elements that stay: create and place what is new, remove what
 * left, and leave every other node alone. Returns the elements that left, or
 * undefined, having written nothing, when the commit is more than that.
 */
function commitEdits(
  root: RootState,
  prepared: ReadonlyMap<SceneTreeElement, SceneFields>,
  structure: SceneStructure,
  inlineTextLines: SceneRootOptions["inlineTextLines"],
): { gone: ElementNode[]; made: Set<ElementNode>; removeNative(): void } | undefined {
  const { port } = root;
  const edited = [...structure.edited].filter((node) =>
    attached(root, node as ElementNode),
  ) as ElementNode[];
  const made = new Set<ElementNode>();
  const inserted: ElementNode[] = [];
  const editedSet = new Set(edited);
  for (const parent of edited) {
    if (!root.realized.has(parent)) {
      // It came in a commit still in flight, below something that is created with it.
      let top = parent;
      while (top.parent && !root.realized.has(top.parent)) top = top.parent;
      if (top.parent && editedSet.has(top.parent)) continue;
      return undefined;
    }
    for (const child of parent.children) {
      if (child.kind !== "element" || root.realized.has(child)) continue;
      inserted.push(child);
      for (const node of nativeSubtree(child)) {
        if (!prepared.has(node)) return undefined;
        made.add(node);
      }
    }
  }
  const gone: ElementNode[] = [];
  for (const removed of structure.removed as ReadonlySet<ElementNode>) {
    if (removed.parent !== undefined) return undefined;
    if (!root.realized.has(removed)) continue;
    for (const node of nativeSubtree(removed)) if (root.realized.has(node)) gone.push(node);
  }
  const roots = new Set(structure.removed as ReadonlySet<ElementNode>);
  /** The native removals, which the caller writes after the fields, once focus has moved on. */
  const removals: Array<() => void> = [];
  port.batch(() => {
    for (const node of gone) {
      const ref = root.realized.get(node);
      if (ref && (node.type === "video" || node.type === "audio" || node.type === "soundEffect"))
        removals.push(() => port.set(ref, "control", "stop"));
    }
    for (const node of gone) {
      for (const unsubscribe of node.subscriptions.values()) unsubscribe();
      node.subscriptions.clear();
    }
    for (const node of gone) {
      const ref = root.realized.get(node)!;
      if (roots.has(node)) {
        const parentRef = root.parents.get(node)!;
        removals.push(() => port.remove(parentRef, ref));
      }
      root.realized.delete(node);
      root.parents.delete(node);
      root.orders.delete(ref);
      node.ref = null;
      node.inlineLines = [];
    }
    // Fields can refer to nodes below, so all of them exist before any is written.
    const create = (node: ElementNode) => {
      node.ref ??= port.create(node.type === "inlineText" ? "group" : node.type);
      if (!drawsItsOwnText(node))
        for (const child of node.children) if (child.kind === "element") create(child);
    };
    const attach = (node: ElementNode, parentRef: SceneNodeRef) => {
      const ref = node.ref!;
      root.realized.set(node, ref);
      root.parents.set(node, parentRef);
      const fields = updateFields(root, node, ref, prepared.get(node));
      if (node.type === "inlineText") {
        // The lines of a paragraph are nodes of their own, made from its layout.
        const lines = inlineTextLines?.(node);
        if (!lines)
          throw new RokuHostError(
            "C04_INLINE_LAYOUT",
            "Inline paragraphs require measured native lines",
          );
        node.inlineLines = lines.map((lineFields) => {
          const line = { ref: port.create("multiStyleLabel"), fields: lineFields };
          for (const [name, value] of Object.entries(lineFields)) port.set(line.ref, name, value);
          port.insert(ref, line.ref);
          return line;
        });
        root.orders.set(
          ref,
          node.inlineLines.map((line) => line.ref),
        );
      } else {
        const children = drawsItsOwnText(node) ? [] : nativeChildren(node);
        for (const child of children) attach(child, ref);
        const order = children.map((child) => child.ref!);
        root.orders.set(ref, order);
        reorderNative(port, ref, order, undefined);
      }
      applyActivationFields(port, node, ref, fields);
    };
    for (const parent of edited) {
      // Created with what it is below.
      if (!root.realized.has(parent)) continue;
      const parentRef = root.realized.get(parent)!;
      const children = nativeChildren(parent);
      for (const child of children) if (!root.realized.has(child)) create(child);
      for (const child of children) if (!root.realized.has(child)) attach(child, parentRef);
      const order = children.map((child) => child.ref!);
      const previous = root.orders.get(parentRef);
      root.orders.set(parentRef, order);
      reorderNative(port, parentRef, order, previous);
    }
  });
  return {
    gone,
    made,
    removeNative() {
      for (const remove of removals) remove();
    },
  };
}

function commitTree(
  root: RootState,
  prepared: ReadonlyMap<SceneTreeElement, SceneFields> = new Map(),
  inlineTextLines?: SceneRootOptions["inlineTextLines"],
  kept?: ReadonlyMap<SceneTreeElement, readonly SceneTreeElement[]>,
): void {
  const { port } = root;
  const realized = new Map<ElementNode, SceneNodeRef>(),
    parents = new Map<ElementNode, SceneNodeRef>();
  const orders = new Map<SceneNodeRef, SceneNodeRef[]>();
  port.batch(() => {
    const allocate = (parent: Parent) => {
      for (const child of parent.children)
        if (child.kind === "element") {
          child.ref ??= port.create(child.type === "inlineText" ? "group" : child.type);
          if (
            child.type !== "label" &&
            child.type !== "multiStyleLabel" &&
            child.type !== "inlineText" &&
            !child.props.layout?.textRaster
          )
            allocate(child);
        }
    };
    allocate(root);
    /** Carry the last commit's nodes below a kept root over, with no write to any of them. */
    const adopt = (ref: SceneNodeRef, below: readonly SceneTreeElement[]) => {
      // A held focus preview rewrites fields of nodes it covers.
      if (root.focusPresentation) return false;
      for (const node of below)
        if (!root.realized.has(node as ElementNode) || !root.parents.has(node as ElementNode))
          return false;
      for (const node of below) {
        const element = node as ElementNode;
        const nodeRef = root.realized.get(element)!;
        realized.set(element, nodeRef);
        parents.set(element, root.parents.get(element)!);
        const order = root.orders.get(nodeRef);
        if (order) orders.set(nodeRef, order);
      }
      const own = root.orders.get(ref);
      if (own) orders.set(ref, own);
      return true;
    };
    const visit = (parent: Parent, parentRef: SceneNodeRef) => {
      const children = parent.children
        .filter((child): child is ElementNode => child.kind === "element")
        .map((node, index) => ({
          node,
          index,
          z: Number(node.props.layout?.style?.zIndex ?? 0),
        }))
        .sort((a, b) => a.z - b.z || a.index - b.index)
        .map((entry) => entry.node);
      for (const child of parent.children) {
        if (child.kind === "text" && child.text.trim())
          throw new RokuHostError("RAW_TEXT", "Scene text must be inside a label");
      }
      for (const child of children) {
        const ref = (child.ref ??= port.create(child.type === "inlineText" ? "group" : child.type));
        realized.set(child, ref);
        parents.set(child, parentRef);
        const fields = updateFields(root, child, ref, prepared.get(child));
        if (child.type === "inlineText") {
          const lines = inlineTextLines?.(child);
          if (!lines)
            throw new RokuHostError(
              "C04_INLINE_LAYOUT",
              "Inline paragraphs require measured native lines",
            );
          const previous = child.inlineLines;
          child.inlineLines = lines.map((fields, index) => {
            const line = previous[index] ?? { ref: port.create("multiStyleLabel"), fields: {} };
            for (const name of Object.keys(line.fields))
              if (!(name in fields)) port.set(line.ref, name, null);
            for (const [name, value] of Object.entries(fields))
              if (!equalField(value, line.fields[name])) port.set(line.ref, name, value);
            if (!previous[index]) port.insert(ref, line.ref);
            line.fields = fields;
            return line;
          });
          for (const line of previous.slice(lines.length)) port.remove(ref, line.ref);
          orders.set(
            ref,
            child.inlineLines.map((line) => line.ref),
          );
        } else if (
          child.type !== "label" &&
          child.type !== "multiStyleLabel" &&
          !child.props.layout?.textRaster
        ) {
          const below = kept?.get(child as SceneTreeElement);
          if (!below || !adopt(ref, below)) visit(child, ref);
        }
        applyActivationFields(port, child, ref, fields);
      }
      // Reparent/reorder live nodes before removing obsolete ancestors.
      const order = children.map((child) => child.ref!);
      orders.set(parentRef, order);
      reorderNative(port, parentRef, order, root.orders.get(parentRef));
    };
    visit(root, port.root);
    root.handover?.();
    const liveRefs = new Set(realized.values());
    // Stop decoders before removing any ancestor (ports may retire descendants
    // immediately). A write requests release; it is not a stop acknowledgement.
    for (const [node, ref] of root.realized)
      if (
        !realized.has(node) &&
        (node.type === "video" || node.type === "audio" || node.type === "soundEffect")
      )
        port.set(ref, "control", "stop");
    for (const [node, ref] of root.realized) {
      if (realized.has(node)) continue;
      for (const unsubscribe of node.subscriptions.values()) unsubscribe();
      node.subscriptions.clear();
      const parentRef = root.parents.get(node)!;
      if (parentRef === port.root || liveRefs.has(parentRef)) port.remove(parentRef, ref);
      node.ref = null;
      node.inlineLines = [];
    }
  });
  root.realized = realized;
  root.parents = parents;
  root.orders = orders;
}

type HostConfig = Reconciler.HostConfig<
  string,
  SceneElementProps,
  RootState,
  ElementNode,
  TextNode,
  never,
  never,
  never,
  SceneHandle,
  Readonly<Record<string, never>>,
  never,
  ReturnType<typeof setTimeout>,
  -1,
  null
>;

declare const __DEV__: boolean;

// Plain group paint has the same placement and lifetime as a decoration
// child, without scheduling a separate React element for every style callback.
export const plainBackgroundLayout = Object.freeze({ decoration: "background" });
// A square-corner Image poster paints inside its semantic wrapper.
export const plainImageLayout = Object.freeze({ decoration: "background" });

function sceneNode(type: string, props: SceneElementProps): ElementNode {
  const node: ElementNode = {
    kind: "element",
    type,
    props,
    styleCapture: captureStyleOf(props.layout?.style),
    radiusCapture: captureStyleOf(props.layout?.radiusStyle),
    children: [],
    ref: null,
    hidden: false,
    touched: ++mutationStamp,
    reshaped: mutationStamp,
    below: 0,
    size: 0,
    appliedFields: {},
    inlineLines: [],
    subscriptions: new Map(),
    handle: {
      get nativeRef() {
        return node.ref;
      },
    },
  };
  elementsByHandle.set(node.handle, node);
  return node;
}

function updateBackground(node: ElementNode, fields: SceneFields | undefined): void {
  const background = node.background;
  if (fields && background) {
    if (background.props.fields !== fields) {
      background.props = { fields, layout: plainBackgroundLayout };
      touch(background);
      mutations?.nodes.add(background);
    }
    return;
  }
  if (fields) {
    const background = sceneNode("rectangle", { fields, layout: plainBackgroundLayout });
    node.background = background;
    node.children.unshift(background);
    adopt(node, background);
    reshape(node);
    if (mutations) mutations.edited.add(node);
  } else if (background) {
    node.background = undefined;
    remove(node, background);
  }
}

const configuration: HostConfig & { rendererVersion: string; rendererPackageName: string } = {
  rendererVersion: reactVersion,
  rendererPackageName: "react-native-roku",
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: true,
  createInstance(type, props) {
    if (!HOST_TYPES.has(type))
      throw new RokuHostError("UNSUPPORTED_NODE", `Scene node ${type} has no admitted renderer`);
    const node = sceneNode(type, props);
    updateBackground(node, props.backgroundFields);
    return node;
  },
  createTextInstance: (text) => ({ kind: "text", text, hidden: false }),
  appendInitialChild: insert,
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  getRootHostContext: () => EMPTY_CONTEXT,
  getChildHostContext: (context) => context,
  getPublicInstance: (instance) =>
    instance.kind === "element" ? instance.handle : { nativeRef: null },
  prepareForCommit: () => {
    RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      console.log("RNR_T react-commit-start " + Date.now());
    mutations = { structural: false, nodes: new Set(), edited: new Set(), removed: new Set() };
    return null;
  },
  resetAfterCommit(root) {
    const changes = mutations;
    mutations = undefined;
    RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__) {
      console.log(
        "RNR_T react-commit-end s=" +
          !!changes?.structural +
          " n=" +
          (changes?.nodes.size ?? 0) +
          " " +
          Date.now(),
      );
    }
    // A commit that changed nothing (every update had the values its node had) has
    // nothing to lay out or write. The one before it, still in flight or failed, is left as it is.
    if (
      changes &&
      !changes.structural &&
      changes.nodes.size === 0 &&
      changes.edited.size === 0 &&
      root.settled()
    ) {
      root.idle();
      return;
    }
    root.commit(
      true,
      changes?.structural === false ? changes.nodes : undefined,
      changes?.structural === false && changes.edited.size
        ? { edited: changes.edited, removed: changes.removed }
        : undefined,
    );
  },
  preparePortalMount: () => undefined,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  supportsMicrotasks: true,
  scheduleMicrotask: (callback) => {
    // While an observation's handlers run, React's render waits for the next
    // task (see runDeferred), so its microtask is held until then.
    if (heldMicrotasks) heldMicrotasks.push(callback);
    else void Promise.resolve().then(callback);
  },
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: () => undefined,
  afterActiveInstanceBlur: () => undefined,
  prepareScopeUpdate: () => {
    throw new RokuHostError("UNSUPPORTED_SCOPE", "React Scope requires an adapter");
  },
  getInstanceFromScope: () => null,
  detachDeletedInstance: () => undefined,
  appendChild: insertCommitted,
  appendChildToContainer: insertCommitted,
  insertBefore: insertCommitted,
  insertInContainerBefore: insertCommitted,
  removeChild: remove,
  removeChildFromContainer: remove,
  resetTextContent: (node) => {
    noteStructureChange();
    for (const child of [...node.children]) release(node, child);
    reshape(node);
    node.children.length = 0;
  },
  commitTextUpdate: (node, _previous, text) => {
    const parent = textParents.get(node);
    // A label or a text bitmap is measured again from its own text, which the
    // layout owner can do without a structural commit.
    if (parent && "kind" in parent && (parent.type === "label" || isRasterText(parent)))
      mutations?.nodes.add(parent);
    else noteStructureChange();
    reshape(parent);
    node.text = text;
  },
  commitUpdate: (node, _type, _previous, props) => {
    // A parent that rendered again built these props from the same values (a new
    // style object, a new inline callback). The node keeps the new handlers, and
    // nothing is laid out, planned or written for it.
    if (
      sameHostProps(node.props, props, node.styleCapture, node.radiusCapture, (fields) =>
        generatedFields.has(fields),
      )
    ) {
      node.props = props;
      return;
    }
    node.styleCapture = captureStyleOf(props.layout?.style);
    node.radiusCapture = captureStyleOf(props.layout?.radiusStyle);
    mutations?.nodes.add(node);
    touch(node);
    if (node.background || props.backgroundFields) updateBackground(node, props.backgroundFields);
    node.props = props;
  },
  hideInstance: (node) => {
    noteStructureChange();
    touch(node);
    node.hidden = true;
  },
  hideTextInstance: (node) => {
    noteStructureChange();
    reshape(textParents.get(node));
    node.hidden = true;
  },
  unhideInstance: (node) => {
    noteStructureChange();
    touch(node);
    node.hidden = false;
  },
  unhideTextInstance: (node) => {
    noteStructureChange();
    reshape(textParents.get(node));
    node.hidden = false;
  },
  clearContainer: (root) => {
    noteStructureChange();
    reshape(root);
    root.children.length = 0;
  },
  NotPendingTransition: null,
  HostTransitionContext: createContext(null) as unknown as HostConfig["HostTransitionContext"],
  setCurrentUpdatePriority: (priority) => {
    currentPriority = priority;
  },
  getCurrentUpdatePriority: () => currentPriority,
  resolveUpdatePriority: () => currentPriority || DefaultEventPriority,
  resetFormInstance: () => {
    throw new RokuHostError("UNSUPPORTED_FORM", "DOM forms are not SceneGraph nodes");
  },
  // React scheduling/profiling callback; this does not acknowledge physical presentation.
  requestPostPaintCallback: (callback) => {
    setTimeout(() => callback(Date.now()), 0);
  },
  shouldAttemptEagerTransition: () => false,
  trackSchedulerEvent: () => undefined,
  resolveEventType: () => null,
  resolveEventTimeStamp: () => Date.now(),
  maySuspendCommit: () => false,
  preloadInstance: () => true,
  startSuspendingCommit: () => undefined,
  suspendInstance: () => undefined,
  waitForCommitToBeReady: () => null,
};

const reconciler = Reconciler(configuration);
if (typeof __DEV__ !== "undefined" && __DEV__) {
  // Pinned reconciler 0.33 reads identity from HostConfig and takes no argument.
  // Its published type still describes the preceding DevTools API.
  (reconciler.injectIntoDevTools as unknown as () => boolean)();
}

export interface SceneRoot {
  portal(element: ReactNode, key: string): ReactNode;
  render(element: ReactNode): void;
  runSync(work: () => void): void;
  flush(): void;
  refreshNative(): void;
  whenCommitted(): Promise<void>;
  unmount(): void;
  readonly mounted: boolean;
}

/** What the native root and `NativeInput` use beyond the public `SceneRoot`. */
export interface InternalSceneRoot extends SceneRoot {
  /**
   * Run event handlers whose React updates render afterwards, from a microtask
   * queued once they have run, so the native writes the handlers make commit
   * as a transaction before the render writes anything (see queueDeferredFlush).
   * `after` runs once that render has finished. Inside a synchronous batch it is
   * the same as running the work and then `after`. Any other entry to the root
   * renders the waiting updates first, so nothing is reordered.
   */
  runDeferred(work: () => void, after?: () => void): void;
  /** Restore coordinates the native focus router may have written behind React's back. */
  restoreScrollFields(
    fields: readonly (readonly [SceneTreeElement, "translation" | "maskOffset"])[],
  ): void;
  /** Render updates that deferred handlers are waiting to render, if any. */
  settleDeferred(): void;
}

export function createSceneRoot(
  port: SceneGraphPort,
  onError: (error: Error, kind: "uncaught" | "caught" | "recoverable") => unknown = () => undefined,
  options: SceneRootOptions = {},
): SceneRoot {
  return createPreparedSceneRoot(port, onError, options);
}

/** Hermes can reject native operations with a plain {message, stack} object. */
function nativeCommitError(reason: unknown): Error {
  if (reason instanceof Error) return reason;
  if (typeof reason === "string") return new Error(reason);
  const readText = (key: string): string | undefined => {
    if (typeof reason !== "object" || reason === null) return undefined;
    try {
      const value = Reflect.get(reason, key);
      return typeof value === "string" && value ? value : undefined;
    } catch {
      return undefined;
    }
  };
  const message = readText("message");
  const stack = readText("stack");
  // Some SDK errors call themselves TypeError and put the actual cause in stack.
  const error = new Error(
    message === "TypeError" && stack && !stack.includes("\n")
      ? stack
      : (message ?? "Native scene preparation or commit failed"),
  );
  if (stack && stack !== error.message) error.stack += "\nNative stack: " + stack;
  return error;
}

export function createPreparedSceneRoot(
  port: SceneGraphPort,
  onError: (error: Error, kind: "uncaught" | "caught" | "recoverable") => unknown = () => undefined,
  options: PreparedSceneRootOptions = {},
): InternalSceneRoot {
  let mounted = true;
  let retiring = false;
  let syncDepth = 0;
  let committedGeneration = -1;
  let committedFields: PreparedFields | undefined;
  // What every React commit since the last applied one changed. A commit that
  // arrives while the one before it is still in flight replaces it, so it has
  // to bring what that one changed along; undefined when that is not known.
  let sinceApplied:
    | {
        nodes: Set<SceneTreeElement>;
        edited: Set<SceneTreeElement>;
        removed: Set<SceneTreeElement>;
      }
    | undefined;
  const state: RootState = {
    port,
    children: [],
    realized: new Map(),
    parents: new Map(),
    orders: new Map(),
    error: null,
    errorGeneration: -1,
    errorKind: null,
    generation: 0,
    pending: Promise.resolve(),
    settled: () => !state.error && state.errorKind === null,
    idle() {
      // The render changed nothing to write, but its effects ran, and a
      // component may have asked for the commit in order to follow it up.
      // Give a caller already waiting another turn to see that follow-up. A
      // commit still in flight or failed is passed on as it is.
      state.pending = state.pending.then(() => undefined);
      void state.pending.catch(() => undefined);
      options.afterIdleCommit?.();
    },
    commit(reactCommit = false, changes, structure) {
      const generation = ++state.generation;
      const followsApplied = committedGeneration === generation - 1;
      if (!changes || state.error || (!followsApplied && !sinceApplied)) sinceApplied = undefined;
      else {
        const before = followsApplied ? undefined : sinceApplied;
        sinceApplied = {
          nodes: new Set([...(before?.nodes ?? []), ...changes]),
          edited: new Set([...(before?.edited ?? []), ...(structure?.edited ?? [])]),
          removed: new Set([...(before?.removed ?? []), ...(structure?.removed ?? [])]),
        };
      }
      const settledChanges = sinceApplied?.nodes;
      const settledStructure = sinceApplied?.edited.size ? sinceApplied : undefined;
      const tree = state.children.filter((child): child is ElementNode => child.kind === "element");
      const apply = (fields: ReadonlyMap<SceneTreeElement, SceneFields>) => {
        if (generation !== state.generation) return;
        const preview = state.focusPresentation;
        const base = stableGeometry.get(fields);
        // What left the tree has no fields to keep.
        const gone = settledStructure ? subtreeElements(settledStructure.removed) : [];
        if (base) for (const node of gone) base.delete(node);
        let written = false;
        // Focus moves to the control that replaces the one with it once what that control needs
        // is written, and before the old one is removed: at most once, in the commit's batch.
        let handed = false;
        state.handover = () => {
          if (handed) return;
          handed = true;
          options.handover?.(tree);
        };
        try {
          if (
            settledChanges &&
            committedFields &&
            stableGeometry.has(fields) &&
            (base == null || base === committedFields)
          ) {
            if (settledStructure) {
              // One native batch: what is added and written, then focus, then what is removed.
              port.batch(() => {
                const edits = base
                  ? commitEdits(state, fields, settledStructure, options.inlineTextLines)
                  : undefined;
                written =
                  !!edits &&
                  commitStableFields(state, committedFields!, fields, settledChanges, true, {
                    nodes: edits.made,
                    // What went is no longer among the committed fields.
                    delta: edits.made.size,
                  });
                if (written) state.handover?.();
                edits?.removeNative();
              });
            } else
              written = commitStableFields(
                state,
                committedFields,
                fields,
                settledChanges,
                base != null,
              );
          }
          if (written) sceneCommitStatistics[settledStructure ? "edited" : "stable"]++;
          else {
            sceneCommitStatistics.full++;
            const complete = base ? new Map(base) : undefined;
            if (complete) for (const [node, next] of fields) complete.set(node, next);
            commitTree(
              state,
              complete ?? fields,
              options.inlineTextLines,
              keptSubtrees.get(fields),
            );
          }
        } finally {
          state.handover = undefined;
        }
        if (base) {
          if (generation !== state.generation) return;
          for (const [node, next] of fields) base.set(node, next);
        }
        if (
          preview &&
          state.focusPresentation === preview &&
          (preview.rollingBack || !preview.holds())
        ) {
          clearTimeout(preview.timer);
          state.focusPresentation = undefined;
        }
        options.afterCommit?.(tree);
        committedGeneration = generation;
        sinceApplied = undefined;
        committedFields = base ?? fields;
        if (
          !retiring &&
          state.errorGeneration < generation &&
          (state.errorKind !== "react" || reactCommit)
        ) {
          state.error = null;
          state.errorKind = null;
        }
      };
      const fail = (error: unknown) => {
        if (generation !== state.generation) return;
        state.error = nativeCommitError(error);
        state.errorGeneration = generation;
        state.errorKind = "native";
        const failure = state.error;
        // A handler that returns true has taken the error over (the
        // application's error screen); it is not rethrown into the runtime.
        if (onError(failure, "uncaught") === true) state.error = null;
        throw failure;
      };
      try {
        const prepareAndApply = () => {
          if (generation !== state.generation) return;
          const fields =
            options.prepareFields?.(
              tree,
              reactCommit,
              settledChanges,
              !followsApplied,
              settledStructure,
            ) ?? new Map();
          if (fields instanceof Promise) return fields.then(apply);
          apply(fields);
        };
        // There is already a screen on display. Several React updates can replace
        // a pending layout in the same turn. Only the last needs fonts and fields.
        if (
          options.cancelPendingFields &&
          reactCommit &&
          !followsApplied &&
          committedGeneration >= 0 &&
          !retiring &&
          !state.error &&
          state.errorKind === null
        ) {
          options.cancelPendingFields();
          state.pending = Promise.resolve().then(prepareAndApply).catch(fail);
        } else {
          const applied = prepareAndApply();
          state.pending = applied ? applied.catch(fail) : Promise.resolve();
        }
      } catch (error) {
        // React may commit a query/store update outside a caller's runSync.
        // Keep preparation failures on the same observed error channel as
        // asynchronous font/layout failures instead of throwing from a task.
        state.pending = Promise.resolve().then(() => fail(error));
      }
      // Surface through whenCommitted/onError, without an unhandled background rejection.
      void state.pending.catch(() => undefined);
    },
  };
  const container = reconciler.createContainer(
    state,
    ConcurrentRoot,
    null,
    options.strictMode ?? false,
    null,
    "roku-",
    (error) => {
      state.error = error;
      state.errorGeneration = state.generation;
      state.errorKind = "react";
      if (onError(error, "uncaught") === true) state.error = null;
    },
    (error) => onError(error, "caught"),
    (error) => onError(error, "recoverable"),
    () => undefined,
  );
  const flush = () => {
    syncDepth++;
    try {
      reconciler.flushSyncWork();
      reconciler.flushPassiveEffects();
    } finally {
      syncDepth--;
    }
    if (state.error) {
      const error = state.error;
      state.error = null;
      throw error;
    }
  };
  const assertMounted = () => {
    if (!mounted) throw new RokuHostError("RETIRED_ROOT", "A retired React root cannot be reused");
  };
  // Updates made by deferred handlers wait here for their render.
  let deferred:
    | {
        held: Array<() => void>;
        after: Array<() => void>;
        /** Counts the handlers that ran; only the latest queued flush renders. */
        ticket: number;
        /** When the latest handler returned. */
        returnedAt: number;
      }
    | undefined;
  // Deferred handlers on the stack. Their updates, and the microtask React
  // queues for them, still go to `deferred`, so it must outlive a flush that
  // one of them causes (for example by asking for focus, which waits for the
  // commit).
  let handlerDepth = 0;
  const flushDeferred = () => {
    const waiting = deferred;
    if (!waiting) return;
    const insideHandler = handlerDepth > 0;
    // A running handler goes on collecting into the same wait: only what it
    // has made so far renders now, and the rest renders when it returns.
    if (!insideHandler) deferred = undefined;
    // Every callback runs even if an earlier one throws: the `after` callbacks
    // include the replay of queued remote keys, which must not be lost. The
    // first error is rethrown once everything has run.
    let failure: { error: unknown } | undefined;
    const attempt = (work: () => void) => {
      try {
        work();
      } catch (error) {
        failure ??= { error };
      }
    };
    attempt(() => {
      if (mounted) flush();
    });
    // React's own scheduled work must run, or it would wait for it forever.
    // Running it can queue more, and the array stays in use by a handler
    // that is still running, so empty it in place until nothing is left.
    while (waiting.held.length) for (const callback of waiting.held.splice(0)) attempt(callback);
    if (!insideHandler) for (const callback of waiting.after.splice(0)) attempt(callback);
    if (failure) throw failure.error;
  };
  /**
   * Render the waiting updates from a microtask queued after the handlers ran.
   * Microtasks run in the order they were queued, and the handlers' native
   * writes opened the SDK transaction, whose commit was queued when its first
   * write was made, before this one. The render therefore starts only after
   * that transaction committed, whatever order the runtime runs timers in. A
   * handler of the same drain that runs later queues a newer flush, so the
   * render also follows any transaction that handler opened.
   */
  const queueDeferredFlush = (waiting: NonNullable<typeof deferred>) => {
    const ticket = ++waiting.ticket;
    void Promise.resolve().then(() => {
      if (deferred !== waiting || waiting.ticket !== ticket) return;
      try {
        flushDeferred();
      } catch (error) {
        // A microtask cannot throw to the host. Report it as an uncaught error,
        // as a timer callback would have.
        setTimeout(() => {
          throw error;
        }, 0);
      }
    });
  };
  const root: InternalSceneRoot = {
    portal(element, key) {
      assertMounted();
      return reconciler.createPortal(element, state, null, key) as unknown as ReactNode;
    },
    render(element) {
      assertMounted();
      flushDeferred();
      reconciler.updateContainerSync(element, container, null, null);
      flush();
    },
    runSync(work) {
      assertMounted();
      if (syncDepth) {
        work();
        return;
      }
      flushDeferred();
      syncDepth++;
      try {
        reconciler.flushSyncFromReconciler(work);
      } finally {
        syncDepth--;
      }
      flush();
    },
    runDeferred(work, after) {
      assertMounted();
      if (syncDepth) {
        work();
        after?.();
        return;
      }
      // A wait left by an earlier call is rendered first when that call returned
      // a moment ago; handlers of one native event (the blur and the focus of one
      // move) arrive together and render together. A microtask can run late on
      // a Roku, so a call that arrives later than that belongs to another task
      // and must see that task's render, as it would have without deferral.
      if (
        deferred &&
        handlerDepth === 0 &&
        performance.now() - deferred.returnedAt > sameEventWindowMs
      )
        flushDeferred();
      const waiting = (deferred ??= { held: [], after: [], ticket: 0, returnedAt: 0 });
      if (after) waiting.after.push(after);
      const priority = currentPriority,
        held = heldMicrotasks;
      syncDepth++;
      handlerDepth++;
      currentPriority = DiscreteEventPriority;
      heldMicrotasks = waiting.held;
      try {
        work();
      } finally {
        heldMicrotasks = held;
        currentPriority = priority;
        handlerDepth--;
        syncDepth--;
        waiting.returnedAt = performance.now();
        queueDeferredFlush(waiting);
      }
    },
    settleDeferred: flushDeferred,
    restoreScrollFields(fields) {
      assertMounted();
      flushDeferred();
      // A pending commit may include newer offsets or a replacement subtree.
      // Let its current geometry win when we cannot use the committed plan.
      const prepared = committedFields;
      if (!prepared || committedGeneration !== state.generation || state.error) {
        for (const [node, field] of fields) forgetAppliedFields(root, node.handle, [field]);
        state.commit();
        return;
      }
      port.batch(() => {
        for (const [node, field] of fields) {
          const element = elementsByHandle.get(node.handle);
          if (!element?.ref || state.realized.get(element) !== element.ref) continue;
          const value = heldPreviewFields(state, element)?.[field] ?? prepared.get(node)?.[field];
          if (value === undefined) continue;
          try {
            port.set(element.ref, field, value);
            element.appliedFields = { ...element.appliedFields, [field]: value };
          } catch (error) {
            forgetAppliedFields(root, node.handle, [field]);
            throw error;
          }
        }
      });
    },
    flush() {
      flushDeferred();
      flush();
    },
    refreshNative() {
      assertMounted();
      flushDeferred();
      state.commit();
    },
    async whenCommitted() {
      flushDeferred();
      let pending: Promise<void>;
      do {
        pending = state.pending;
        await pending;
      } while (pending !== state.pending);
      if (state.error) throw state.error;
    },
    unmount() {
      if (!mounted) return;
      flushDeferred();
      retiring = true;
      try {
        reconciler.updateContainerSync(null, container, null, null);
        flush();
      } finally {
        mounted = false;
        if (state.focusPresentation) clearTimeout(state.focusPresentation.timer);
        state.focusPresentation = undefined;
      }
    },
    get mounted() {
      return mounted;
    },
  };
  const presentationReady = () =>
    mounted &&
    !retiring &&
    !state.error &&
    committedGeneration === state.generation &&
    !state.focusPresentation;
  focusPresentationReadiness.set(root, presentationReady);
  /** Start waiting for React to commit what an early write changed. Reconcile an
   * unacknowledged write through the ordinary layout/field path. The rollback
   * is a full commit. It is first considered 250 ms after the write, and then
   * every 50 ms for as long as the caller still waits for the device (a focus
   * request, whose own 250 ms window starts after its first turn) or another
   * commit is unfinished. That commit (or the observation that follows)
   * carries the final fields, and a second commit would only supersede it and
   * delay everything queued behind it. */
  const openPreview = (holdRollback?: () => boolean) => {
    const previews = new Set<ElementNode>();
    const settle = () => {
      if (!mounted || state.focusPresentation?.timer !== timer) return;
      if (state.error) {
        // A failed root has nothing to roll back to; stop waiting.
        state.focusPresentation = undefined;
        return;
      }
      if (holdRollback?.() || committedGeneration !== state.generation) {
        timer = setTimeout(settle, 50);
        state.focusPresentation.timer = timer;
        return;
      }
      if (state.focusPresentation) state.focusPresentation.rollingBack = true;
      state.commit();
    };
    let timer = setTimeout(settle, 250);
    return (state.focusPresentation = {
      nodes: previews,
      timer,
      values: new Map(),
      holds: () => holdRollback?.() === true,
    });
  };
  /** Write fields that differ from the applied ones; the next commit owns them. */
  const writePreview = (
    preview: NonNullable<RootState["focusPresentation"]>,
    staged: ReadonlyArray<{ element: ElementNode; ref: SceneNodeRef; fields: SceneFields }>,
  ) => {
    for (const { element, ref, fields } of staged) {
      for (const [field, value] of Object.entries(fields)) {
        if (equalField(value, element.appliedFields[field])) continue;
        preview.nodes.add(element);
        preview.values.set(element, { ...preview.values.get(element), [field]: value });
        const applied = { ...element.appliedFields };
        try {
          port.set(ref, field, value);
          applied[field] = value;
        } catch (error) {
          // The port may have thrown after a native set. Require the next
          // commit to assert the canonical field again.
          delete applied[field];
          throw error;
        } finally {
          element.appliedFields = applied;
        }
      }
    }
  };
  const stage = (writes: readonly { node: SceneTreeElement; fields: SceneFields }[]) => {
    const staged: Array<{ element: ElementNode; ref: SceneNodeRef; fields: SceneFields }> = [];
    for (const { node, fields } of writes) {
      const element = elementsByHandle.get(node.handle);
      if (!element?.ref || state.realized.get(element) !== element.ref) return undefined;
      staged.push({ element, ref: element.ref, fields });
    }
    return staged;
  };
  focusPresentations.set(root, (target, writes, holdRollback) => {
    if (!presentationReady()) return false;
    const focus = elementsByHandle.get(target.handle);
    if (!focus?.ref || state.realized.get(focus) !== focus.ref) return false;
    const staged = stage(writes);
    if (!staged) return false;
    const preview = openPreview(holdRollback);
    port.batch(() => {
      writePreview(preview, staged);
      port.set(focus.ref!, "gainFocus", true);
    });
    return true;
  });
  sceneFieldWrites.set(root, (writes) => {
    if (!mounted || retiring || state.error || committedGeneration !== state.generation)
      return false;
    const staged = stage(writes);
    if (!staged) return false;
    if (
      staged.every(({ element, fields }) =>
        Object.entries(fields).every(([field, value]) =>
          equalField(value, element.appliedFields[field]),
        ),
      )
    )
      return true;
    const preview = state.focusPresentation ?? openPreview();
    port.batch(() => writePreview(preview, staged));
    return true;
  });
  fieldForgets.set(root, (handle, fields) => {
    const node = elementsByHandle.get(handle);
    if (!node) return;
    const applied = { ...node.appliedFields };
    for (const field of fields) delete applied[field];
    node.appliedFields = applied;
    node.appliedAuthoredFields = undefined;
  });
  opacityUpdates.set(root, (handle, value) => {
    if (!mounted || retiring || state.error || committedGeneration !== state.generation)
      return false;
    const node = elementsByHandle.get(handle);
    if (!node || !node.ref || state.realized.get(node) !== node.ref) return false;
    if (!Object.is(node.appliedFields.opacity, value)) {
      node.appliedAuthoredFields = undefined;
      port.batch(() => port.set(node.ref!, "opacity", value));
      // A later full commit must compare against the field actually written.
      node.appliedFields = { ...node.appliedFields, opacity: value };
    }
    return true;
  });
  return root;
}
