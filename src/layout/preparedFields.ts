import type { LayoutRect, LayoutStyle } from "./flexLayout";
import { nativeNodeFields, type MeasuredLabel } from "./nativeNodeFields";
import type { TextMetricProvider } from "./textLayout";
import { captureStyle, hasOnlyBuiltinObjectPrototypeFields, sameStyle } from "./layoutReuse";
import type { LayoutStyleSnapshot } from "./layoutReuse";
import type { SceneTreeElement } from "../renderer/SceneRoot";
import type { SceneFields, SceneNodeRef } from "../scene/sceneGraph.types";

interface PreparedFields {
  fields: SceneFields;
  style?: LayoutStyleSnapshot;
  rect: LayoutRect;
  lines: unknown;
  content?: string;
  font?: SceneNodeRef;
  lineHeight?: number;
  effect?: SceneTreeElement;
}

const noKeys: ReadonlySet<string> = new Set();

/** Plain groups, rectangles and labels keep their field plans in the cache;
 * decorations, resources, wrappers, text bitmaps and other types do not. */
export function keepsPreparedFields(node: SceneTreeElement): boolean {
  const layout = node.props.layout;
  return (
    !layout?.resource &&
    !layout?.decoration &&
    !layout?.paintWrapper &&
    !layout?.textRaster &&
    (node.type === "group" || node.type === "rectangle" || node.type === "label")
  );
}

/** Native field plans of plain groups, rectangles and labels, reused while
 * every input of the plan is unchanged: style, rectangle, line limit, text,
 * the ready native font and its line height, and the effect child. */
export class PreparedFieldCache {
  private values = new WeakMap<SceneTreeElement, PreparedFields>();

  retained(node: SceneTreeElement, fields: SceneFields | undefined) {
    const prepared = this.values.get(node);
    return prepared?.fields === fields ? prepared : undefined;
  }

  begin(text: TextMetricProvider) {
    // Inherited Object.prototype fields can change any style lookup.
    const reusable = hasOnlyBuiltinObjectPrototypeFields();
    const heights = new Map<SceneNodeRef, number>();
    return (
      node: SceneTreeElement,
      style: LayoutStyle,
      rect: LayoutRect,
      content?: string,
      measuredLabel?: MeasuredLabel,
    ) => {
      const layout = node.props.layout;
      if (
        !keepsPreparedFields(node) ||
        (node.type === "label" && (!text.preparedFieldFont || content === undefined))
      )
        return nativeNodeFields(node, style, rect, text);

      let font: SceneNodeRef | undefined, lineHeight: number | undefined;
      if (node.type === "label") {
        font = text.preparedFieldFont!(style);
        // An invalidated font has no stable identity until it is prepared again.
        if (!font) return nativeNodeFields(node, style, rect, text, measuredLabel);
        lineHeight = heights.get(font);
        if (lineHeight === undefined) {
          lineHeight = text.metrics(style).lineHeight;
          heights.set(font, lineHeight);
        }
      }
      const effect = node.children.find(
        (child): child is SceneTreeElement => child.kind === "element" && child.type === "effect",
      );
      const lines = layout?.numberOfLines;
      const previous = this.values.get(node);
      if (
        reusable &&
        previous?.style &&
        previous.rect.x === rect.x &&
        previous.rect.y === rect.y &&
        previous.rect.width === rect.width &&
        previous.rect.height === rect.height &&
        Object.is(lines, previous.lines) &&
        content === previous.content &&
        font === previous.font &&
        Object.is(lineHeight, previous.lineHeight) &&
        effect === previous.effect &&
        sameStyle(style, previous.style, noKeys)
      )
        return previous.fields;
      const fields = nativeNodeFields(node, style, rect, text, measuredLabel);
      this.values.set(node, {
        fields,
        style: captureStyle(style, noKeys),
        rect,
        lines,
        content,
        font,
        lineHeight,
        effect,
      });
      return fields;
    };
  }
}
