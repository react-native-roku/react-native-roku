import { warnOnce } from "../host/degrade";
import type { SceneRootOptions } from "./engine.types";
import { resolveReferences } from "../renderer/sceneElements";
import { RokuHostError, type SceneFields, type SceneGraphPort } from "../scene/sceneGraph.types";
import { InlineLines } from "./inlineLines";
import { FIELDS, type Element, type FieldChange } from "./node";
import { createDirectReconciler } from "./reconciler";
import { DirectScene } from "./scene";

const nonVisual = new Set(["font", "contentNode", "effect", "audio", "soundEffect"]);
const text = { prepare() {}, metrics: () => ({ lineHeight: 0, width: () => 0 }) };

function sameField(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (depth > 32 || !a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => sameField(item, b[index], depth + 1))
    );
  if (("id" in a && "type" in a) || ("id" in b && "type" in b)) return false;
  const before = a as Record<string, unknown>;
  const after = b as Record<string, unknown>;
  const keys = Object.keys(before);
  return (
    keys.length === Object.keys(after).length &&
    keys.every((key) => Object.hasOwn(after, key) && sameField(before[key], after[key], depth + 1))
  );
}

function diff(next: SceneFields, applied: SceneFields, uncertain?: Set<string>): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const key in applied) if (!(key in next)) changes.push({ key, value: null, remove: true });
  for (const key in next)
    if (uncertain?.has(key) || !sameField(applied[key], next[key]))
      changes.push({ key, value: next[key], remove: false });
  return changes;
}

class RawInlineLines extends InlineLines {
  private readonly authored: {
    ref?: import("../scene/sceneGraph.types").SceneNodeRef;
    applied: Record<string, import("../scene/sceneGraph.types").SceneValue>;
    changes: FieldChange[];
  }[] = [];
  private wanted = 0;

  prepareAuthored(fields: readonly SceneFields[]) {
    this.wanted = fields.length;
    this.structural = this.wanted !== this.authored.length;
    let writes = 0;
    for (const [index, next] of fields.entries()) {
      const line = (this.authored[index] ??= { applied: {}, changes: [] });
      line.changes = diff(next, line.applied);
      writes += line.changes.length;
    }
    return writes;
  }

  override issue(node: Element) {
    const { port } = node.scene;
    for (let i = 0; i < this.wanted; i++) {
      const line = this.authored[i];
      const ref = line.ref ?? port.create("multiStyleLabel");
      for (const change of line.changes) {
        port.set(ref, change.key, change.value);
        if (change.remove) delete line.applied[change.key];
        else line.applied[change.key] = change.value;
      }
      if (!line.ref) {
        port.insert(node.ref!, ref);
        line.ref = ref;
      }
      line.changes = [];
    }
    while (this.authored.length > this.wanted) {
      const removed = this.authored.pop()!;
      if (removed.ref) port.remove(node.ref!, removed.ref);
    }
    this.structural = false;
  }
}

/** Raw scene roots author native values directly. Only the nodes touched by
 * React or named by their optional synchronous preparation need writes. */
export class RawSceneFields {
  private prepared = new Set<Element>();

  constructor(private readonly options: SceneRootOptions) {}

  tree(scene: DirectScene) {
    return scene.root.children.filter((child): child is Element => child.kind === "element");
  }

  prepare(scene: DirectScene, reactCommit: boolean) {
    const prepare = this.options.prepareFields;
    if (!prepare) return;
    const requested = prepare(this.tree(scene), reactCommit);
    let next: ReadonlyMap<unknown, SceneFields> | undefined;
    if ("then" in requested) {
      // Keep a rejection handled without delaying or revisiting this commit.
      void Promise.resolve(requested).catch(() => undefined);
      warnOnce(
        "direct-raw-prepare",
        "DIRECT_RAW_ROOT",
        "Raw scene preparation returned a promise. The direct renderer uses authored fields for this commit.",
      );
    } else next = requested;
    for (const node of this.prepared) {
      if (next?.has(node)) continue;
      node.rawPreparedFields = undefined;
      scene.mark(node, FIELDS);
    }
    this.prepared.clear();
    if (next)
      for (const [node, fields] of next) {
        if (!node || typeof node !== "object" || !("scene" in node) || node.scene !== scene)
          continue;
        const element = node as Element;
        if (element.attached) {
          element.rawPreparedFields = fields;
          this.prepared.add(element);
          scene.mark(element, FIELDS);
        }
      }
  }

  changes(node: Element) {
    const fields = resolveReferences({
      ...node.props.fields,
      ...node.rawPreparedFields,
    }) as Record<string, import("../scene/sceneGraph.types").SceneValue>;
    if (
      node.type === "label" &&
      node.children.length &&
      !("text" in (node.rawPreparedFields ?? {}))
    ) {
      let value = "";
      for (const child of node.children) {
        if (child.kind !== "text")
          throw new RokuHostError("LABEL_CHILD", "Raw SceneGraph labels admit text children only");
        if (!child.hidden) value += child.text;
      }
      fields.text = value;
    }
    if (!nonVisual.has(node.type)) fields.visible = !node.hidden && fields.visible !== false;
    if (node.type === "inlineText") {
      const fields = this.options.inlineTextLines?.(node);
      if (!fields)
        throw new RokuHostError(
          "C04_INLINE_LAYOUT",
          "Inline paragraphs require measured native lines",
        );
      const lines = (node.lines ??= new RawInlineLines()) as RawInlineLines;
      node.scene.writes += lines.prepareAuthored(fields);
    }
    return diff(fields, node.applied, node.uncertainFields);
  }
}

export function createRawSceneRoot(
  port: SceneGraphPort,
  onError?: (error: Error, kind: "uncaught" | "caught" | "recoverable") => unknown,
  options: SceneRootOptions = {},
) {
  const raw = new RawSceneFields(options);
  // Raw fields have no logical viewport or font measurement.
  const scene = new DirectScene(
    port,
    { viewport: { width: 1, height: 1 }, text, onError, strictMode: options.strictMode },
    raw,
  );
  if (options.handover) scene.beforeRemoval = () => options.handover!(raw.tree(scene));
  if (options.afterCommit || options.afterIdleCommit)
    scene.published = (changed, removed) =>
      changed.length || removed.length
        ? () => options.afterCommit?.(raw.tree(scene))
        : () => options.afterIdleCommit?.();
  return createDirectReconciler(scene);
}
