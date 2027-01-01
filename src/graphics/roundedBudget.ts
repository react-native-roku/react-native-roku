import type { Element } from "../direct/node";
import type { DirectScene } from "../direct/scene";
import { warnOnce } from "../host/degrade";
import { affineBounds, identityAffine, sceneWorld, type Affine } from "../layout/affine";
import type { LayoutRect } from "../layout/flexLayout";
import type { SceneFields, SceneNodeRef } from "../scene/sceneGraph.types";
import { paintsNothing, surfaceRadii } from "./surfaces";

declare const __DEV__: boolean;

interface PaintedNode extends SceneNodeRef {
  readonly fields: SceneFields;
  readonly children: readonly PaintedNode[];
}

function intersection(a: LayoutRect, b: LayoutRect): LayoutRect | undefined {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  if (width > 0 && height > 0) return { x, y, width, height };
}

function roundedEffect(node: Element | PaintedNode): SceneFields | undefined {
  if ("applied" in node) {
    for (const child of node.children)
      if (child.kind === "element" && child.type === "effect") return child.applied;
    return;
  }
  const effect = node.fields.effect as PaintedNode | undefined;
  return effect?.type === "effect" ? effect.fields : undefined;
}

function compactHasRadius(node: Element): boolean {
  const layout = node.props.layout;
  const leaf = layout?.compactPaint?.kind === "surface";
  const style = leaf ? layout?.style : layout?.radiusStyle;
  const owner = leaf ? node.rect : node.layoutOwner?.rect;
  if (!owner || !style) return false;
  // Compact paint subtracts the border from the fitted corner radii.
  const border = layout?.border ?? 0;
  return surfaceRadii(style, owner.width, owner.height).some((radius) => radius > border);
}

function hasRadius(value: unknown) {
  return Array.isArray(value) ? value.some((r) => r > 0) : typeof value === "number" && value > 0;
}

function paintsGradient(colors: unknown) {
  return Array.isArray(colors) && colors.some((c) => typeof c === "string" && !c.endsWith("00"));
}

// An Effect strokes outside the Rectangle. A visible border can still be
// on screen after the inset fill has passed the edge of the viewport.
function paintBounds(world: Affine, width: number, height: number, border: number, color: string) {
  if (!(border > 0) || color.endsWith("00")) return affineBounds(world, width, height);
  const outer = sceneWorld(world, { translation: [-border, -border] });
  return affineBounds(outer, width + 2 * border, height + 2 * border);
}

/** Count visible draws, not distinct Effects. Many Rectangles can share one Effect. */
export function countRoundedRectangles(
  root: PaintedNode | Element,
  viewport: { width: number; height: number },
) {
  const groups: { id: string; count: number }[] = [];
  function visit(node: PaintedNode | Element, parent: Affine, clip: LayoutRect): number {
    const direct = "applied" in node;
    if (direct && (!node.attached || node.hidden || node.compact?.gateHidden)) return 0;
    const fields = direct ? node.applied : node.fields;
    if (fields.visible === false || Number(fields.opacity ?? 1) <= 0) return 0;
    // The children of a layout-only wrapper already carry its offset and clip.
    const world =
      direct && node.layoutOnly
        ? parent
        : sceneWorld(
            parent,
            direct && node.nativeTranslation
              ? { ...fields, translation: node.nativeTranslation }
              : fields,
          );
    const local = fields.clippingRect;
    if (Array.isArray(local) && local.length === 4) {
      const [x, y, width, height] = local;
      const bounds = affineBounds(sceneWorld(world, { translation: [x, y] }), width, height);
      const visible = intersection(clip, bounds);
      if (!visible) return 0;
      clip = visible;
    }
    let count = 0;
    const layout = direct ? node.props.layout : undefined;
    const paint = layout?.compactPaint;
    if (direct && paint?.kind === "surface" && !layout?.roundedSurfaceRect && node.rect) {
      // Compact leaf paint creates a second physical node outside the React tree.
      const border = layout?.border ?? 0;
      const density = node.scene.display?.density;
      const inset = density ? Math.round(border * density) / density : border;
      const width = node.rect.width - 2 * inset;
      const height = node.rect.height - 2 * inset;
      if (
        width > 0 &&
        height > 0 &&
        !paintsNothing(paint.fill, border, paint.color) &&
        compactHasRadius(node)
      ) {
        const surface = sceneWorld(world, { translation: [inset, inset] });
        if (intersection(clip, paintBounds(surface, width, height, border, paint.color))) count++;
      }
    } else if (node.type === "rectangle") {
      const compact = paint && paint.kind !== "corners" ? paint : undefined;
      const effect = compact ? undefined : roundedEffect(node);
      if (direct && compact ? compactHasRadius(node) : hasRadius(effect?.borderRadius)) {
        const width = Number(fields.width);
        const height = Number(fields.height);
        const border = Number(layout?.border ?? effect?.borderWidth ?? 0);
        const color = String(compact?.color ?? effect?.borderColor ?? "0x000000FF");
        if (
          width > 0 &&
          height > 0 &&
          (paintsGradient(effect?.gradientColors) ||
            !paintsNothing(String(fields.color ?? "0xFFFFFFFF"), border, color)) &&
          intersection(clip, paintBounds(world, width, height, border, color))
        )
          count++;
      }
    }
    for (const child of node.children)
      if (!("kind" in child) || child.kind === "element") count += visit(child, world, clip);
    if (count && node.type === "group" && typeof fields.id === "string")
      groups.push({ id: fields.id, count });
    return count;
  }
  const count = visit(root, identityAffine, { x: 0, y: 0, ...viewport });
  groups.sort((a, b) => b.count - a.count);
  return { count, groups: groups.slice(0, 3) };
}

interface Sampling {
  next: number;
  effects: Set<Element>;
  timer?: ReturnType<typeof setTimeout>;
  warned?: boolean;
}
const samples = /* @__PURE__ */ new WeakMap<DirectScene, Sampling>();

/** Wait for a quiet stretch after the commit, only while the scene uses effects. */
export function checkRoundedBudget(
  scene: DirectScene,
  created: readonly Element[],
  retired: readonly Element[],
): void {
  if (typeof __DEV__ === "undefined" || !__DEV__ || scene.raw) return;
  let sample = samples.get(scene);
  if (sample?.warned) return;
  if (!sample) samples.set(scene, (sample = { next: 0, effects: new Set() }));
  const state = sample;
  if (state.timer !== undefined) {
    clearTimeout(state.timer);
    state.timer = undefined;
  }
  if (!scene.root.children.length) {
    // Rendering null between screens does not reset the scene's cooldown.
    state.effects.clear();
    return;
  }
  // Compact surfaces use the shared pool. Ordinary Rectangle children have
  // their own Effect nodes. Neither requires a tree walk on a plain list.
  for (const node of retired) if (node.type === "effect") state.effects.delete(node);
  for (const node of created)
    if (node.type === "effect" && node.parent?.type === "rectangle") state.effects.add(node);
  if (!state.effects.size && !scene.paintEffects?.shared.size) return;
  state.timer = setTimeout(
    () => {
      state.timer = undefined;
      state.next = Date.now() + 1000;
      const { count, groups } = countRoundedRectangles(scene.root, scene.options.viewport);
      if (count <= 220) return;
      state.warned = true;
      state.effects.clear();
      const largest = groups.map(({ id, count }) => `${id} (${count})`).join(", ");
      warnOnce(
        "rounded-budget",
        "C03_ROUNDED_BUDGET",
        `${count} visible rounded rectangles. ` +
          (largest ? `Largest groups: ${largest}. ` : "") +
          "Use fewer rounded boxes on screen. Earlier draws can turn black near 248.",
      );
    },
    Math.max(150, state.next - Date.now()),
  );
}
