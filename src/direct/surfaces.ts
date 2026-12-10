import { gradientFields } from "../graphics/gradient";
import { surfaceRadii } from "../graphics/surfaces";
import { identityAffine, nestedMaskSpace, sceneWorld } from "../layout/affine";
import { styleTransformFields } from "../layout/transform";
import type { SceneValue } from "../scene/sceneGraph.types";
import { Element, FIELDS } from "./node";
import { reorderPendingMask } from "./slots";
import type { LayoutRect } from "../layout/flexLayout";

export function roundedSurfaceInterior(owner: LayoutRect, border: number, density?: number) {
  const inset = density ? Math.round(border * density) / density : border;
  return {
    inset,
    width: Math.max(0, owner.width - 2 * inset),
    height: Math.max(0, owner.height - 2 * inset),
  };
}

export function paintRect(node: Element, owner: LayoutRect): LayoutRect {
  const props = node.props.layout;
  if (props?.vectorRect) return props.vectorRect;
  const edge = props?.decoration;
  const horizontal = edge === "Top" || edge === "Bottom";
  const vertical = edge === "Left" || edge === "Right";
  let thickness = Math.min(props?.thickness ?? 0, horizontal ? owner.height : owner.width);
  let border = edge === "surface" ? (props?.border ?? 0) : 0;
  const density = node.scene.display?.density;
  if (density && edge) {
    thickness = Math.round(thickness * density) / density;
    border = Math.round(border * density) / density;
  }
  return {
    x: edge === "Right" ? owner.width - thickness : border,
    y: edge === "Bottom" ? owner.height - thickness : border,
    width: vertical ? thickness : Math.max(0, owner.width - 2 * border),
    height: horizontal ? thickness : Math.max(0, owner.height - 2 * border),
  };
}

export function unregisterMask(node: Element) {
  for (const ancestor of node.maskPath ?? []) ancestor.relativeMasks?.delete(node);
  node.maskPath = undefined;
}

/** In Roku each inner mask's offsets are expressed in the outermost mask space.
 * Only a transform strictly below that outer mask can alter those offsets. */
export function registerMask(node: Element) {
  unregisterMask(node);
  const path: Element[] = [];
  let outer = -1;
  for (let at = node.parent; at; at = at.parent) {
    if (at.type === "maskGroup") outer = path.length;
    path.push(at);
  }
  if (outer < 0) return;
  path.length = outer;
  for (const ancestor of path) (ancestor.relativeMasks ??= new Set()).add(node);
  node.maskPath = path;
}

/** A reparented branch can gain or lose an outer mask anywhere above it. */
export function reparentMasks(node: Element) {
  if (node.type === "maskGroup") {
    if (node.props.layout?.composedMask) reorderPendingMask(node);
    registerMask(node);
    node.scene.mark(node, FIELDS);
  }
  for (const child of node.children) {
    if (child.kind === "element" && child.attached) reparentMasks(child);
  }
}

export function invalidateMasks(node: Element) {
  if (node.relativeMasks) for (const mask of node.relativeMasks) node.scene.mark(mask, FIELDS);
}

export function relativeSpace(node: Element, fields: Record<string, SceneValue>) {
  if (!node.maskPath) return;
  let world = identityAffine;
  for (let i = node.maskPath.length - 1; i >= 0; i--) {
    const at = node.maskPath[i];
    const rect = at.layout?.rect ?? (at.layoutOwner?.rect && paintRect(at, at.layoutOwner.rect));
    if (!rect) continue;
    const transform = styleTransformFields(at.style, rect);
    const scroll = at.scrollByYoga ? undefined : at.props.layout?.scrollTranslation;
    const base = transform?.translation as number[] | undefined;
    const local = Object.assign({}, transform, {
      translation: [
        (base?.[0] ?? rect.x) + (scroll?.[0] ?? 0),
        (base?.[1] ?? rect.y) + (scroll?.[1] ?? 0),
      ],
    });
    world = sceneWorld(world, local);
  }
  return nestedMaskSpace(identityAffine, sceneWorld(world, fields));
}

export function surfaceFields(node: Element, fields: Record<string, SceneValue>) {
  const layout = node.props.layout;
  if (!layout) return;
  const { width, height } = node.rect!;
  if (node.type === "effect") {
    if (layout.radiusStyle) {
      const inset = layout.insetBorder ?? 0;
      const surface =
        node.parent?.props.layout?.decoration === "surface" ? node.parent.rect : undefined;
      fields.borderRadius = surfaceRadii(
        layout.radiusStyle,
        (surface?.width ?? width) + 2 * inset,
        (surface?.height ?? height) + 2 * inset,
      ).map((radius) => Math.max(0, radius - inset));
    }
    if (layout.gradient) Object.assign(fields, gradientFields(layout.gradient, width, height));
  }
  if (layout.maskReadiness != null)
    fields.visible = fields.visible !== false && layout.maskReadiness;
  if (node.type !== "maskGroup" || layout.compactPaint) return;
  const relative = relativeSpace(node, fields);
  const sx = relative?.scaleX ?? 1,
    sy = relative?.scaleY ?? 1;
  let x = relative?.x ?? 0,
    y = relative?.y ?? 0;
  if (layout.composedMask || layout.fillBitmapMask) {
    fields.maskSize = [width * sx, height * sy];
    if (relative || layout.fillBitmapMask || node.applied.maskOffset !== undefined)
      fields.maskOffset = [x, y];
  }
  if (!layout.radiusStyle) return;
  const radii = surfaceRadii(layout.radiusStyle, width, height);
  if (!node.maskShape || radii.some((r, i) => r !== node.maskShape![i])) node.maskShape = radii;
  if (layout.corner == null) return;
  const [offset, size] = cornerGeometry(
    layout.corner,
    radii[layout.corner],
    width,
    height,
    x,
    y,
    sx,
    sy,
  );
  fields.maskOffset = offset;
  fields.maskSize = size;
}

export function cornerGeometry(
  corner: number,
  radius: number,
  width: number,
  height: number,
  x: number,
  y: number,
  sx: number,
  sy: number,
): [number[], number[]] {
  const right = corner === 1 || corner === 2,
    bottom = corner === 2 || corner === 3;
  x += sx * (radius ? (right ? width - radius : 0) : right ? width + 257 : -width - 257);
  y += sy * (radius ? (bottom ? height - radius : 0) : bottom ? height + 257 : -height - 257);
  return [
    [x, y],
    [(257 / 256) * radius * sx, (257 / 256) * radius * sy],
  ];
}
