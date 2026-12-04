import {
  identityAffine,
  multiplyAffine,
  sceneAffine,
  sceneWorld,
  type Affine,
} from "../layout/affine";
import { styleTransformFields } from "../layout/transform";
import { displayDensity, snapDisplayFrame } from "../react-native/root/displayGeometry";
import type { SceneValue } from "../scene/sceneGraph.types";
import { FIELDS, type Element } from "./node";

const origin = { x: 0, y: 0, width: 0, height: 0 };

function linearTransform(node: Element): Affine | undefined {
  if (!node.style.transform) return;
  const fields = styleTransformFields(node.style, origin);
  if (!fields) return;
  const [a, b, c, d] = sceneAffine(fields);
  if (a !== 1 || b !== 0 || c !== 0 || d !== 1) return [a, b, c, d, 0, 0];
}

/** Track only the mounted text affected by each linear transform. */
export function indexDisplayText(node: Element) {
  const path: Element[] = [];
  for (let at: Element | undefined = node; at; at = at.parent) {
    if (!at.displayTextNodes) {
      at.displayTextNodes = new Set();
      at.displayTextTransform = linearTransform(at);
    }
    at.displayTextNodes.add(node);
    path.push(at);
  }
  node.displayTextPath = path;
  node.displayTextDensity = undefined;
}

export function forgetDisplayText(node: Element) {
  if (node.hasScaledLabelClip) setScaledLabelClip(node, false);
  for (const ancestor of node.displayTextPath!) {
    ancestor.displayTextNodes!.delete(node);
    if (!ancestor.displayTextNodes!.size) {
      ancestor.displayTextNodes = undefined;
      ancestor.displayTextTransform = undefined;
    }
  }
  node.displayTextPath = undefined;
}

function invalidateDisplayText(node: Element) {
  node.displayTextDensity = undefined;
  node.measured = undefined;
  node.scene.mark(node, FIELDS);
  // The scene may already have visited this node in its style pass. Mark its
  // Yoga leaf before the solve even when the transform changed later.
  if (node.flags & FIELDS && node.layout?.measure) node.scene.layout.markTextDirty(node.layout);
}

export function reparentDisplayText(branch: Element) {
  for (const node of Array.from(branch.displayTextNodes!)) {
    forgetDisplayText(node);
    indexDisplayText(node);
    invalidateDisplayText(node);
  }
}

export function updateDisplayTextTransform(node: Element) {
  const before = node.displayTextTransform;
  const after = linearTransform(node);
  if (
    before === after ||
    (before && after && before.every((value, index) => value === after[index]))
  )
    return;
  node.displayTextTransform = after;
  for (const text of node.displayTextNodes!) invalidateDisplayText(text);
}

export function displayTextDensity(node: Element) {
  if (node.displayTextDensity !== undefined) return node.displayTextDensity;
  const path = node.displayTextPath!;
  const resolution = node.scene.options.uiResolution!;
  let world = identityAffine;
  for (let i = path.length - 1; i >= 0; i--) {
    const transform = path[i].displayTextTransform;
    if (transform) world = multiplyAffine(world, transform);
  }
  return (node.displayTextDensity = displayDensity(world, resolution) || resolution.scale);
}

// A clip is snapped against its world origin. An ancestor can move it without
// changing the Label's local Yoga rectangle or effective font size.
export function setScaledLabelClip(node: Element, active: boolean) {
  if (!!node.hasScaledLabelClip === active) return;
  node.hasScaledLabelClip = active;
  const path = node.displayTextPath!;
  for (let i = 1; i < path.length; i++) {
    const ancestor = path[i];
    if (active) (ancestor.scaledLabelClips ??= new Set()).add(node);
    else if (ancestor.scaledLabelClips?.delete(node) && !ancestor.scaledLabelClips.size)
      ancestor.scaledLabelClips = undefined;
  }
}

function nearEdge(rounded: number, pixel: number, first: unknown, second?: number) {
  for (const candidate of [first, second])
    if (typeof candidate === "number" && candidate > 0 && Math.abs(rounded - candidate) < pixel)
      return candidate;
  return rounded;
}

/** Keep a Label's clip to the output-pixel edges after its ancestor scales it. */
export function snapScaledLabelClip(node: Element, fields: Record<string, SceneValue>) {
  const resolution = node.scene.options.uiResolution!;
  const path = node.displayTextPath!;
  let parent = identityAffine;
  for (let i = path.length - 1; i >= 1; i--) {
    const ancestor = path[i];
    const rect = ancestor.rect;
    if (!rect) continue;
    let local = styleTransformFields(ancestor.style, rect) ?? { translation: [rect.x, rect.y] };
    const scroll = ancestor.props.layout?.scrollTranslation;
    if (!ancestor.scrollByYoga && scroll && (scroll[0] || scroll[1])) {
      const [x, y] = local.translation as number[];
      local = Object.assign({}, local, {
        translation: [
          x + (Math.fround(rect.x + Math.fround(scroll[0])) - rect.x),
          y + (Math.fround(rect.y + Math.fround(scroll[1])) - rect.y),
        ],
      });
    }
    parent = sceneWorld(parent, local);
  }
  const logical = sceneWorld(parent, fields);
  if (
    logical[1] !== 0 ||
    logical[2] !== 0 ||
    logical[0] <= 0 ||
    logical[3] <= 0 ||
    parent[1] !== 0 ||
    parent[2] !== 0 ||
    parent[0] <= 0 ||
    parent[3] <= 0
  )
    return;
  const rect = node.rect!;
  const metrics = node.measured?.layout;
  const widthHint =
    node.style.alignSelf && node.style.alignSelf !== "stretch"
      ? metrics?.width
      : (node.layoutTextWidth ?? metrics?.width);
  const pixel = 1 / resolution.scale;
  const explicitWidth =
    node.layout?.fixedSize && node.style.minWidth == null && node.style.maxWidth == null
      ? node.style.width
      : undefined;
  const explicitHeight =
    node.layout?.fixedSize && node.style.minHeight == null && node.style.maxHeight == null
      ? node.style.height
      : undefined;
  const width = nearEdge(rect.width, pixel, explicitWidth, widthHint);
  const height = nearEdge(rect.height, pixel, explicitHeight, metrics?.height);
  fields.width = width;
  fields.height = height;
  fields.clippingRect = [0, 0, width, height];
  snapDisplayFrame(
    logical,
    logical,
    parent,
    { x: rect.x, y: rect.y, width, height },
    resolution,
    fields,
  );
}
