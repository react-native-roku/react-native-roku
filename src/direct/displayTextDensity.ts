import {
  identityAffine,
  multiplyAffine,
  sceneAffine,
  sceneWorld,
  type Affine,
} from "../layout/affine";
import { styleTransformFields } from "../layout/transform";
import type { LayoutRect } from "../layout/flexLayout";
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
  if (node.flags & FIELDS && node.layout?.measure)
    node.scene.layout.markTextDirty(node.layout, !node.richText);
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
  const resolution = node.scene.displayResolution!;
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

function transformAt(node: Element, rect: LayoutRect) {
  const fields = styleTransformFields(node.style, rect) ?? { translation: [rect.x, rect.y] };
  const scroll = node.props.layout?.scrollTranslation;
  if (node.scrollByYoga || !scroll || (!scroll[0] && !scroll[1])) return fields;
  const [x, y] = fields.translation as number[];
  return Object.assign({}, fields, {
    translation: [
      x + (Math.fround(rect.x + Math.fround(scroll[0])) - rect.x),
      y + (Math.fround(rect.y + Math.fround(scroll[1])) - rect.y),
    ],
  });
}

/** The native parent includes each painted rectangle, pivot, and scroll offset. */
export function paintedTextParent(node: Element): Affine {
  const ancestors: Element[] = [];
  for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) ancestors.push(ancestor);
  let world = identityAffine;
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const ancestor = ancestors[i];
    if (ancestor.rect) world = sceneWorld(world, transformAt(ancestor, ancestor.rect));
  }
  return world;
}

/** Snap the authored edges, then offset the Label from its painted parent. */
export function snapScaledLabelClip(node: Element, fields: Record<string, SceneValue>) {
  const resolution = node.scene.displayResolution!;
  const path = node.displayTextPath!;
  let logicalParent = identityAffine;
  let paintedParent = identityAffine;
  for (let i = path.length - 1; i >= 1; i--) {
    const ancestor = path[i];
    const paintedRect = ancestor.rect;
    if (!paintedRect) continue;
    const logicalRect = ancestor.layout?.logicalRect ?? paintedRect;
    const paintedFields = transformAt(ancestor, paintedRect);
    const logicalFields =
      logicalRect === paintedRect ? paintedFields : transformAt(ancestor, logicalRect);
    logicalParent = sceneWorld(logicalParent, logicalFields);
    paintedParent = sceneWorld(paintedParent, paintedFields);
  }
  const rect = node.layout?.logicalRect ?? node.rect!;
  const logical = sceneWorld(logicalParent, transformAt(node, rect));
  if (
    logical[1] !== 0 ||
    logical[2] !== 0 ||
    logical[0] <= 0 ||
    logical[3] <= 0 ||
    paintedParent[1] !== 0 ||
    paintedParent[2] !== 0 ||
    paintedParent[0] <= 0 ||
    paintedParent[3] <= 0
  )
    return;
  const actual = sceneWorld(paintedParent, fields);
  fields.width = rect.width;
  fields.height = rect.height;
  fields.clippingRect = [0, 0, rect.width, rect.height];
  return snapDisplayFrame(logical, actual, paintedParent, rect, resolution, fields);
}
