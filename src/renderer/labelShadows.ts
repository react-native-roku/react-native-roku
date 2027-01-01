import type { SceneGraphPort, SceneNodeRef } from "../scene/sceneGraph.types";
import { sceneAffine, inverseAffine } from "../layout/affine";

/** Internal optimization between Direct and the SDK adapter. */
export interface RendererPort extends SceneGraphPort {
  /** Only for a node's first fields, before any earlier values need restoring. */
  setInitial?: SceneGraphPort["set"];
}

interface LabelShadow {
  readonly ref: SceneNodeRef;
  x: number;
  y: number;
  translation: readonly number[];
  clip?: readonly number[];
  scale?: readonly number[];
  rotation?: number;
}

function positionShadow(port: SceneGraphPort, shadow: LabelShadow) {
  port.set(shadow.ref, "translation", [
    shadow.translation[0] + shadow.x,
    shadow.translation[1] + shadow.y,
  ]);
}

/** A shifted Label's explicit clip stays on the foreground's box. Native
 * clip coordinates are in font pixels and include display-density scaling. */
function updateClip(port: SceneGraphPort, shadow: LabelShadow) {
  if (!shadow.clip) return;
  const inverse = inverseAffine(
    sceneAffine({
      scale: shadow.scale ?? [1, 1],
      rotation: shadow.rotation ?? 0,
    }),
  );
  if (!inverse) return;
  const [a, b, c, d] = inverse;
  const [left, top, width, height] = shadow.clip;
  port.set(shadow.ref, "clippingRect", [
    left - a * shadow.x - c * shadow.y,
    top - b * shadow.x - d * shadow.y,
    width,
    height,
  ]);
}

/** A shadow is a paint-only sibling, ordered immediately behind the foreground
 * Label in the same transaction. Its font and line fields come from the final
 * foreground plan, after display-density adjustments. Only the foreground owns
 * an id, focus, events and an entry in Yoga. */
export function withLabelShadows(port: RendererPort): RendererPort {
  const shadows = new WeakMap<SceneNodeRef, LabelShadow>();
  return {
    root: port.root,
    create: (type) => port.create(type),
    batch: (work) => port.batch(work),
    subscribe: (node, field, listener) => port.subscribe(node, field, listener),
    insert(parent, child, before) {
      port.insert(parent, child, before && (shadows.get(before)?.ref ?? before));
      const shadow = shadows.get(child);
      if (shadow) port.insert(parent, shadow.ref, child);
    },
    remove(parent, child) {
      const shadow = shadows.get(child);
      if (shadow) port.remove(parent, shadow.ref);
      port.remove(parent, child);
    },
    setInitial(node, field, value) {
      if (!port.setInitial || field === "rnrTextShadow" || shadows.has(node))
        this.set(node, field, value);
      else port.setInitial(node, field, value);
    },
    set(node, field, value) {
      let shadow = shadows.get(node);
      // A keyed shadow Label receives this renderer-owned field before its
      // ordinary fields or insertion. Removing the effect replaces the pair.
      if (field === "rnrTextShadow" && node.type === "label" && Array.isArray(value)) {
        const [color, x, y] = value;
        if (!shadow) {
          shadow = { ref: port.create("label"), x, y, translation: [0, 0] };
          shadows.set(node, shadow);
        }
        shadow.x = x;
        shadow.y = y;
        port.set(shadow.ref, "color", color);
        positionShadow(port, shadow);
        updateClip(port, shadow);
        return;
      }
      port.set(node, field, value);
      if (!shadow) return;
      if (field === "translation") {
        shadow.translation = Array.isArray(value) ? value : [0, 0];
        positionShadow(port, shadow);
      } else if (field === "clippingRect") {
        shadow.clip = Array.isArray(value) ? value : undefined;
        if (shadow.clip) updateClip(port, shadow);
        else port.set(shadow.ref, field, value);
      } else if (paintFields.has(field)) {
        port.set(shadow.ref, field, value);
        if (field === "scale") shadow.scale = Array.isArray(value) ? value : undefined;
        if (field === "rotation") shadow.rotation = Number(value ?? 0);
        if (shadow.clip && (field === "scale" || field === "rotation")) updateClip(port, shadow);
      }
    },
  };
}

const paintFields = new Set([
  "text",
  "font",
  "width",
  "height",
  "wrap",
  "numLines",
  "lineSpacing",
  "displayPartialLines",
  "horizAlign",
  "vertAlign",
  "visible",
  "opacity",
  "scale",
  "scaleRotateCenter",
  "rotation",
]);
