import { identityAffine, multiplyAffine, sceneAffine, type Affine } from "../layout/affine";
import { styleTransformFields } from "../layout/transform";
import { displayDensity } from "../react-native/root/displayGeometry";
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
