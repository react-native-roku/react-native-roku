import { nativeInlineTextLines } from "../layout/nativeNodeFields";
import { scaleTextPaint, type DisplayText } from "../react-native/root/displayText";
import type { SceneValue, SceneNodeRef } from "../scene/sceneGraph.types";
import type { Element, FieldChange } from "./node";

interface Line {
  ref?: SceneNodeRef;
  linked: boolean;
  fields: Record<string, SceneValue>;
  uncertain?: string;
  writes: FieldChange[];
}

/** The paragraph owns one physical MultiStyleLabel per visible line. */
export class InlineLines {
  private readonly lines: Line[] = [];
  structural = false;
  private count = 0;
  private revision = -1;
  private width = -1;
  private height = -1;
  private density?: number;
  private align: unknown;
  private complete = false;

  prepare(
    node: Element,
    same: (a: unknown, b: unknown) => boolean,
    display: DisplayText | undefined,
  ) {
    const { width, height } = node.rect!;
    const align = node.style.textAlign;
    if (
      this.complete &&
      this.revision === node.rasterRevision &&
      this.width === width &&
      this.height === height &&
      this.density === display?.density &&
      this.align === align
    )
      return 0;
    this.complete = false;
    this.revision = node.rasterRevision;
    this.width = width;
    this.height = height;
    this.density = display?.density;
    this.align = align;
    const fields = nativeInlineTextLines(
      node,
      node.style,
      node.rect!,
      node.scene.inlineMetrics(display),
    );
    this.count = fields.length;
    this.structural = this.count !== this.lines.length;
    let writes = 0;
    for (let i = 0; i < fields.length; i++) {
      const next = display
        ? scaleTextPaint(Object.assign({}, fields[i]), display.density)
        : fields[i];
      const line = (this.lines[i] ??= { linked: false, fields: {}, writes: [] });
      if (!line.linked) this.structural = true;
      line.writes.length = 0;
      for (const key in next)
        if (line.uncertain === key || !same(next[key], line.fields[key]))
          line.writes.push({ key, value: next[key], remove: false });
      for (const key in line.fields)
        if (!(key in next)) line.writes.push({ key, value: null, remove: true });
      if (line.uncertain && !(line.uncertain in next) && !(line.uncertain in line.fields))
        line.writes.push({ key: line.uncertain, value: null, remove: true });
      writes += line.writes.length;
    }
    return writes;
  }

  issue(node: Element) {
    if (this.complete) return;
    const { port } = node.scene;
    for (let i = 0; i < this.count; i++) {
      const line = this.lines[i];
      line.ref ??= port.create("multiStyleLabel");
      for (const change of line.writes) {
        try {
          port.set(line.ref, change.key, change.value);
        } catch (error) {
          line.uncertain = change.key;
          throw error;
        }
        if (line.uncertain === change.key) line.uncertain = undefined;
        if (change.remove) delete line.fields[change.key];
        else line.fields[change.key] = change.value;
      }
      if (!line.linked) {
        port.insert(node.ref!, line.ref);
        line.linked = true;
      }
    }
    while (this.lines.length > this.count) {
      const last = this.lines[this.lines.length - 1];
      if (last.linked) port.remove(node.ref!, last.ref!);
      this.lines.pop();
    }
    this.complete = true;
    this.structural = false;
  }
}
