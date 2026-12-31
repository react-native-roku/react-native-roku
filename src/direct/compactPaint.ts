import type { LayoutStyle } from "../layout/flexLayout";
import { paintsNothing, surfaceRadii } from "../graphics/surfaces";
import type { CompactPaint } from "../react-native/nativeLayout";
import type { SceneTreeElement } from "../renderer/sceneElements";
import type { SceneNodeRef, SceneValue } from "../scene/sceneGraph.types";
import type { Element } from "./node";
import { cornerGeometry, relativeSpace } from "./surfaces";

/** A physical corner participating in a router scroll. Materialize these only
 * for a compact clip below a scroll layer and an outer mask. Its field shadow
 * is the very same one the owner uses for normal paint. */
export class CornerMask implements SceneTreeElement {
  readonly kind = "element";
  readonly type = "maskGroup";
  readonly props = {};
  readonly children = [];
  readonly handle;
  earlyBase?: Record<string, SceneValue>;
  earlyFields?: Set<string>;
  uncertainFields?: Set<string>;
  constructor(
    readonly owner: Element,
    readonly ref: SceneNodeRef,
    readonly applied: Record<string, SceneValue>,
  ) {
    this.handle = { nativeRef: ref };
  }
}
export type FieldTarget = Element | CornerMask;

interface PaintWrite {
  part: number;
  field: string;
  value: SceneValue;
}

interface EffectStyle {
  width: number;
  color: string;
  radii: number[];
}

interface SharedEffect {
  key: string;
  style: EffectStyle;
  ref?: SceneNodeRef;
  configured?: boolean;
  users: number;
}

/** These immutable Effects are scene resources. Their targets hold field
 * references, so removing one rectangle cannot retire another's Effect. */
export interface PaintEffects {
  readonly shared: Map<string, SharedEffect>;
  readonly detached: Set<SharedEffect>;
  readonly unused: Set<SharedEffect>;
}

function paintRadii(style: LayoutStyle, width: number, height: number, inset = 0) {
  const radius = style.borderRadius;
  if (
    typeof radius === "number" &&
    Number.isFinite(radius) &&
    radius >= 0 &&
    style.borderTopLeftRadius == null &&
    style.borderTopRightRadius == null &&
    style.borderBottomLeftRadius == null &&
    style.borderBottomRightRadius == null
  ) {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2) - inset);
    return [r, r, r, r];
  }
  const radii = surfaceRadii(style, width, height);
  return inset ? radii.map((r) => Math.max(0, r - inset)) : radii;
}

/** Physical resources owned by one rounded paint input. The first ref is the
 * normal host handle. Children of the four masks attach under their decode gate. */
export class PaintResources {
  private readonly refs: SceneNodeRef[] = [];
  private readonly applied: Record<string, SceneValue>[] = [];
  private readonly pending: PaintWrite[] = [];
  private readonly observers: (() => void)[] = [];
  private linked = 0;
  private effect?: SharedEffect;
  private pendingEffect?: EffectStyle;
  private uncertainEffects?: Set<SharedEffect>;
  private maskParts?: CornerMask[];
  masks(owner: Element): readonly CornerMask[] {
    return (this.maskParts ??= this.refs
      .slice(0, 4)
      .map((ref, i) => new CornerMask(owner, ref, this.applied[i])));
  }
  get content() {
    return this.refs[4];
  }
  get gateHidden() {
    return this.applied[4]?.visible === false;
  }

  private field(part: number, field: string, value: SceneValue) {
    if (this.maskParts?.[part]?.earlyFields?.has(field)) return;
    const before = this.applied[part]?.[field];
    if (before === value || (before == null && value == null)) return;
    if (
      Array.isArray(value) &&
      Array.isArray(before) &&
      before.length === value.length &&
      value.every((v, i) => v === before[i])
    )
      return;
    this.pending.push({ part, field, value });
  }
  prepare(node: Element, paint: CompactPaint, fields: Record<string, SceneValue>) {
    this.pending.length = 0;
    const layout = node.props.layout!;
    if (paint.kind !== "corners") {
      const border = layout.border ?? 0;
      const leaf = paint.kind === "surface";
      const owner = leaf ? node.rect! : node.layoutOwner!.rect!;
      if (leaf && !layout.roundedSurfaceRect) {
        const density = node.scene.display?.density;
        const inset = density ? Math.round(border * density) / density : border;
        const width = Math.max(0, owner.width - 2 * inset),
          height = Math.max(0, owner.height - 2 * inset);
        this.field(1, "translation", [inset, inset]);
        this.field(
          1,
          "visible",
          width > 0 && height > 0 && !paintsNothing(paint.fill, border, paint.color),
        );
        this.field(1, "width", width);
        this.field(1, "height", height);
        this.field(1, "color", paint.fill);
      }
      const radii = paintRadii(
        (leaf ? layout.style : layout.radiusStyle)!,
        Math.max(owner.width, 2 * border),
        Math.max(owner.height, 2 * border),
        border,
      );
      const previous = this.effect?.style;
      const changed =
        this.uncertainEffects ||
        previous?.width !== border ||
        previous.color !== paint.color ||
        radii[0] !== previous.radii[0] ||
        radii[1] !== previous.radii[1] ||
        radii[2] !== previous.radii[2] ||
        radii[3] !== previous.radii[3];
      this.pendingEffect = changed ? { width: border, color: paint.color, radii } : undefined;
      return this.pending.length + Number(!!changed);
    }
    const { width, height } = node.rect!;
    const radii = paintRadii(layout.radiusStyle!, width, height);
    const space = relativeSpace(node, fields);
    for (let corner = 0; corner < 4; corner++) {
      const [offset, size] = cornerGeometry(
        corner,
        radii[corner],
        width,
        height,
        space?.x ?? 0,
        space?.y ?? 0,
        space?.scaleX ?? 1,
        space?.scaleY ?? 1,
      );
      if (corner) this.field(corner, "visible", true);
      this.field(corner, "maskOffset", offset);
      this.field(corner, "maskSize", size);
      this.field(corner, "maskUri", paint.enabled ? paint.corners[corner] : null);
    }
    this.field(4, "visible", paint.ready);
    return this.pending.length;
  }
  private partCount(node: Element, paint: CompactPaint) {
    return paint.kind === "corners"
      ? 5
      : paint.kind === "surface" && !node.props.layout?.roundedSurfaceRect
        ? 2
        : 1;
  }
  allocate(node: Element, paint: CompactPaint) {
    const port = node.scene.port;
    const parts = this.partCount(node, paint);
    if (!this.refs.length) this.refs.push(node.ref!);
    while (this.refs.length < parts) {
      this.refs.push(
        port.create(
          paint.kind === "corners" ? (this.refs.length === 4 ? "group" : "maskGroup") : "rectangle",
        ),
      );
    }
  }
  issue(node: Element, paint: CompactPaint, fresh: boolean) {
    const port = node.scene.port;
    const parts = this.partCount(node, paint);
    // A retained semantic View can acquire leaf paint after its children leave.
    if (this.refs.length < parts) this.allocate(node, paint);
    if (paint.kind === "corners" && this.observers.length < 8) {
      for (let i = this.observers.length; i < 8; i++) {
        const corner = i >> 1,
          axis = i % 2 === 0 ? "width" : "height";
        const ref = this.refs[corner];
        this.observers.push(
          port.subscribe(
            ref,
            axis === "width" ? "maskBitmapWidth" : "maskBitmapHeight",
            (value) => {
              const current = node.props.layout?.compactPaint;
              if (node.attached && current?.kind === "corners")
                current.observe(corner, axis, value);
            },
          ),
        );
      }
    }
    for (const { part, field, value } of this.pending) {
      // Child masks and the decode gate are allocated with the owner. A
      // later transition or retry must write even a value equal to a default.
      if (fresh && part > 0 && port.setInitial) port.setInitial(this.refs[part], field, value);
      else port.set(this.refs[part], field, value);
      (this.applied[part] ??= Object.create(null))[field] = value;
      this.maskParts?.[part]?.uncertainFields?.delete(field);
    }
    while (this.linked < parts - 1) {
      port.insert(this.refs[this.linked], this.refs[this.linked + 1]);
      this.linked++;
    }
    const style = this.pendingEffect;
    if (style) {
      const pool = (node.scene.paintEffects ??= {
        shared: new Map(),
        detached: new Set(),
        unused: new Set(),
      });
      const key = `${style.width}|${style.radii.join("|")}|${style.color}`;
      let effect = pool.shared.get(key);
      if (!effect) {
        effect = { key, style, users: 0 };
        pool.shared.set(key, effect);
        pool.unused.add(effect);
        pool.detached.add(effect);
      }
      const ref = (effect.ref ??= port.create("effect"));
      if (!effect.configured) {
        port.set(ref, "borderWidth", style.width);
        port.set(ref, "borderColor", style.color);
        port.set(ref, "borderRadius", style.radii);
        effect.configured = true;
      }
      const acquire = effect !== this.effect && !this.uncertainEffects?.has(effect);
      if (acquire) {
        effect.users++;
        pool.unused.delete(effect);
      }
      try {
        port.set(this.refs[parts - 1], "effect", ref);
      } catch (error) {
        // A throwing transport may have stored the new reference already.
        // Retain both bindings until a successful update or removal.
        if (acquire) (this.uncertainEffects ??= new Set()).add(effect);
        throw error;
      }
      this.releaseEffects(pool, effect);
      this.pendingEffect = undefined;
    }
    this.pending.length = 0;
  }
  removeLeafPaint(node: Element) {
    if (this.linked) node.scene.port.remove(node.ref!, this.refs[1]);
    else if (this.effect || this.uncertainEffects) node.scene.port.set(node.ref!, "effect", null);
    if (this.effect || this.uncertainEffects) this.releaseEffects(node.scene.paintEffects!);
  }
  retire() {
    for (const off of this.observers) off();
    this.observers.length = 0;
  }
  releaseEffects(pool: PaintEffects, keep?: SharedEffect) {
    if (this.effect && this.effect !== keep) {
      this.effect.users--;
      if (!this.effect.users) pool.unused.add(this.effect);
    }
    if (this.uncertainEffects) {
      for (const effect of this.uncertainEffects) {
        if (effect === keep) continue;
        effect.users--;
        if (!effect.users) pool.unused.add(effect);
      }
    }
    this.effect = keep;
    this.uncertainEffects = undefined;
  }
}
