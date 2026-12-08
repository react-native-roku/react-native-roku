import type { LayoutStyle } from "../layout/flexLayout";
import { FIELDS, STYLE, type Element } from "./node";

function baselineIn(path: readonly Element[]) {
  for (const ancestor of path) {
    const style = ancestor.props.layout?.style;
    if (style?.alignItems === "baseline" || style?.alignSelf === "baseline") return true;
  }
  return false;
}

/** A baseline line can derive its ascent from a descendant's physical position.
 * The same layer outside that line moves through its native translation alone. */
export function indexScroll(layer: Element) {
  const path: Element[] = [];
  for (let at: Element | undefined = layer; at; at = at.parent) {
    (at.scrollLayers ??= new Set()).add(layer);
    path.push(at);
  }
  layer.scrollPath = path;
  layer.scrollByYoga = baselineIn(path);
}
export function forgetScroll(layer: Element) {
  for (const at of layer.scrollPath!) {
    at.scrollLayers!.delete(layer);
    if (!at.scrollLayers!.size) at.scrollLayers = undefined;
  }
  layer.scrollPath = undefined;
  layer.scrollByYoga = false;
}
export function alignScrolls(ancestor: Element) {
  for (const layer of ancestor.scrollLayers!) {
    const baseline = baselineIn(layer.scrollPath!);
    if (baseline === layer.scrollByYoga) continue;
    layer.scrollByYoga = baseline;
    layer.scene.mark(layer, STYLE | FIELDS);
  }
}
export function reparentScrolls(branch: Element) {
  // Moving a layer also changes its membership in the former ancestor sets.
  for (const layer of Array.from(branch.scrollLayers!)) {
    const before = layer.scrollByYoga;
    forgetScroll(layer);
    indexScroll(layer);
    if (before !== layer.scrollByYoga) layer.scene.mark(layer, STYLE | FIELDS);
  }
}
export function baselineScrollStyle(style: LayoutStyle, offset: readonly number[]): LayoutStyle {
  const adjusted: Record<string, unknown> = Object.assign({}, style);
  if (typeof style.left === "number") adjusted.left = style.left + offset[0];
  if (typeof style.top === "number") adjusted.top = style.top + offset[1];
  return adjusted;
}
