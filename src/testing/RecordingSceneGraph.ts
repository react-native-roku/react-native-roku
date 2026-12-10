import {
  RokuHostError,
  type SceneFieldListener,
  type SceneGraphPort,
  type SceneNodeRef,
  type SceneValue,
} from "../scene/sceneGraph.types";
import { sceneGraphSchema } from "./sceneGraphSchema.generated";

export interface RecordingSceneGraphOptions {
  /**
   * Reject node types and field names that the pinned Roku SDK and this
   * package's BrightScript components do not define, and non-finite numbers.
   * Defaults to true. Turn it off only for tests that use synthetic node types.
   */
  readonly strict?: boolean;
}

// Fields every Task node has; Task is not a JSX intrinsic in the SDK manifest.
const TASK_FIELDS = ["control", "functionName", "state", "id"];
const resourceRefs = new WeakSet<object>();

const fieldsByType: ReadonlyMap<string, ReadonlySet<string>> = (() => {
  const sdk = sceneGraphSchema.sdk as Record<string, readonly string[]>;
  const map = new Map<string, Set<string>>();
  for (const [type, fields] of Object.entries(sdk)) map.set(type, new Set(fields));
  for (const [type, component] of Object.entries(sceneGraphSchema.native)) {
    // A component inherits its SDK base node's fields (Group, Audio, ...).
    const extended = component.extends ?? "Group";
    const base =
      extended === "Task"
        ? TASK_FIELDS
        : (sdk[extended.charAt(0).toLowerCase() + extended.slice(1)] ?? sdk.group ?? []);
    map.set(type, new Set([...base, ...component.fields]));
  }
  // The recording root stands in for the Scene the renderer attaches to.
  map.set("root", new Set([...(sdk.scene ?? []), ...(sdk.group ?? [])]));
  return map;
})();

function nonFiniteNumber(value: unknown, depth = 0): boolean {
  if (typeof value === "number") return !Number.isFinite(value);
  if (depth > 4 || value === null || typeof value !== "object") return false;
  // A native resource field holds a handle. Its recording parent and fields are
  // separate scene state, so validate those fields only when they are written.
  if (resourceRefs.has(value)) return false;
  return Object.values(value).some((entry) => nonFiniteNumber(entry, depth + 1));
}

export interface RecordedSceneNode extends SceneNodeRef {
  readonly fields: Record<string, SceneValue>;
  readonly children: RecordedSceneNode[];
  parent: RecordedSceneNode | null;
}

/** Host conformance adapter; its output is never device or performance evidence. */
export class RecordingSceneGraph implements SceneGraphPort {
  readonly root: RecordedSceneNode = {
    id: 0,
    type: "root",
    fields: {},
    children: [],
    parent: null,
  };
  readonly operations: Array<{
    operation: string;
    node: number;
    field?: string;
    value?: unknown;
  }> = [];
  readonly nodes = new Map<number, RecordedSceneNode>([[0, this.root]]);
  private nextId = 0;
  private readonly listeners = new Map<string, Set<SceneFieldListener>>();
  private readonly strict: boolean;
  hostCommits = 0;

  constructor(options: RecordingSceneGraphOptions = {}) {
    this.strict = options.strict ?? true;
  }

  private bitmapLabels?: WeakSet<SceneNodeRef>;
  createBitmapLabel(): RecordedSceneNode {
    const label = this.create("label");
    (this.bitmapLabels ??= new WeakSet()).add(label);
    return label;
  }
  create(type: string): RecordedSceneNode {
    if (this.strict && !fieldsByType.has(type))
      throw new RokuHostError(
        "TEST_UNKNOWN_NODE",
        `SceneGraph node type "${type}" is not defined by the Roku SDK or this package`,
      );
    const node: RecordedSceneNode = {
      id: ++this.nextId,
      type,
      fields: {},
      children: [],
      parent: null,
    };
    if (type === "font" || type === "effect") resourceRefs.add(node);
    this.nodes.set(node.id, node);
    this.operations.push({ operation: "create", node: node.id, value: type });
    return node;
  }

  set(ref: SceneNodeRef, field: string, value: SceneValue): void {
    const node = this.lookup(ref);
    if (this.strict) {
      const fields = fieldsByType.get(this.bitmapLabels?.has(node) ? "RNRBitmapLabel" : node.type);
      if (fields && !fields.has(field))
        throw new RokuHostError(
          "TEST_UNKNOWN_FIELD",
          `SceneGraph node type "${node.type}" has no field "${field}"`,
        );
      if (nonFiniteNumber(value))
        throw new RokuHostError(
          "TEST_NON_FINITE",
          `Field "${field}" on "${node.type}" received a non-finite number`,
        );
    }
    node.fields[field] = value;
    this.operations.push({ operation: "set", node: node.id, field, value });
  }

  insert(parentRef: SceneNodeRef, childRef: SceneNodeRef, beforeRef?: SceneNodeRef): void {
    const parent = this.lookup(parentRef),
      child = this.lookup(childRef);
    if (parent === child) throw new RokuHostError("TREE_CYCLE", "A node cannot own itself");
    for (let ancestor: RecordedSceneNode | null = parent; ancestor; ancestor = ancestor.parent) {
      if (ancestor === child)
        throw new RokuHostError("TREE_CYCLE", "Cannot attach an ancestor as a child");
    }
    if (beforeRef?.id === child.id) return;
    const before = beforeRef && this.lookup(beforeRef);
    if (before && before.parent !== parent)
      throw new RokuHostError("TREE_ANCHOR", "Insertion anchor has another parent");
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1);
    parent.children.splice(
      before ? parent.children.indexOf(before) : parent.children.length,
      0,
      child,
    );
    child.parent = parent;
    this.operations.push({
      operation: "insert",
      node: child.id,
      value: { parent: parent.id, before: before?.id },
    });
  }

  remove(parentRef: SceneNodeRef, childRef: SceneNodeRef): void {
    const parent = this.lookup(parentRef),
      child = this.lookup(childRef);
    if (child.parent !== parent)
      throw new RokuHostError("TREE_PARENT", "Removal parent does not own the node");
    parent.children.splice(parent.children.indexOf(child), 1);
    const retire = (node: RecordedSceneNode) => {
      for (const descendant of [...node.children]) retire(descendant);
      for (const key of this.listeners.keys())
        if (key.startsWith(`${node.id}:`)) this.listeners.delete(key);
      this.nodes.delete(node.id);
      node.parent = null;
    };
    retire(child);
    this.operations.push({ operation: "remove", node: child.id });
  }

  subscribe(ref: SceneNodeRef, field: string, listener: SceneFieldListener): () => void {
    this.lookup(ref);
    const key = `${ref.id}:${field}`;
    const callbacks = this.listeners.get(key) ?? new Set();
    callbacks.add(listener);
    this.listeners.set(key, callbacks);
    return () => {
      callbacks.delete(listener);
      if (callbacks.size === 0) this.listeners.delete(key);
    };
  }

  emit(ref: SceneNodeRef, field: string, value: unknown): void {
    if (!this.nodes.has(ref.id)) return;
    for (const listener of [...(this.listeners.get(`${ref.id}:${field}`) ?? [])]) listener(value);
  }

  batch(work: () => void): void {
    work();
    this.hostCommits++;
  }
  get listenerCount(): number {
    return [...this.listeners.values()].reduce((total, listeners) => total + listeners.size, 0);
  }

  snapshot(node = this.root): unknown {
    return {
      type: node.type,
      fields: { ...node.fields },
      children: node.children.map((child) => this.snapshot(child)),
    };
  }

  private lookup(ref: SceneNodeRef): RecordedSceneNode {
    const node = this.nodes.get(ref.id);
    if (!node || node !== ref)
      throw new RokuHostError("STALE_NODE", `Unknown or retired node ${ref.id}`);
    return node;
  }
}
