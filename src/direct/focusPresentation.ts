import { YOGA_STYLE_KEYS } from "../layout/flexLayout";
import type { PresentedLabel } from "../layout/nativeNodeFields";
import type { CommittedGeometry } from "./engine.types";
import type { DirectPlacements } from "./placements";

import { placementId, type SceneTreeElement } from "../renderer/sceneElements";
import { sameFieldValue } from "../renderer/fieldWriter";
import { traceFocus } from "../scene/performanceTrace";
import type { SceneFields, SceneValue } from "../scene/sceneGraph.types";
import type { SceneFieldWrite } from "./engine.types";
import { CornerMask, type FieldTarget } from "./compactPaint";
import { FIELDS, type Element } from "./node";
import { paintExtent } from "./layout";
import type { DirectScene } from "./scene";

declare const __RNR_PERF_TRACE__: boolean;

// While the TV owns a focus request, only its presented fields are protected.
// The next confirming commit or the timeout reconciles those nodes through the
// ordinary field diff. The rest of the screen does not participate in rollback.
export class DirectFocusPresentation {
  private pending?: Set<FieldTarget>;
  private timer?: ReturnType<typeof setTimeout>;
  private holds?: () => boolean;
  constructor(
    private readonly scene: DirectScene,
    private readonly live: () => boolean,
    private readonly write: (node: FieldTarget, key: string, value: SceneValue) => void,
  ) {}
  ready = () =>
    this.live() &&
    !this.scene.error &&
    !this.scene.commitPending &&
    !this.scene.issuing &&
    !this.pending;
  private release(reconcile: boolean) {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.holds = undefined;
    this.scene.beforeFlush = undefined;
    const previous = this.pending;
    if (reconcile && previous?.size) this.scene.confirmingEarly = true;
    this.pending = undefined;
    if (previous)
      for (const node of previous) {
        const needsFields = !!node.earlyFields?.size;
        node.earlyFields = undefined;
        node.earlyBase = undefined;
        const owner = node instanceof CornerMask ? node.owner : node;
        if (reconcile && needsFields && owner.attached) this.scene.mark(owner, FIELDS);
      }
  }
  dispose() {
    this.release(false);
  }
  private settle = () => {
    if (!this.live() || this.scene.error) {
      this.release(false);
      return;
    }
    if (this.holds?.() || this.scene.commitPending || this.scene.issuing) {
      this.timer = setTimeout(this.settle, 50);
      return;
    }
    this.release(true);
    try {
      this.scene.flush();
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      if (this.scene.options.onError?.(error, "recoverable") !== true) this.scene.error = error;
    }
  };
  private start(holds?: () => boolean) {
    if (this.pending) return;
    this.pending = new Set();
    this.holds = holds;
    this.timer = setTimeout(this.settle, 250);
    this.scene.beforeFlush = () => {
      if (!this.holds?.()) this.release(true);
    };
  }
  private element(tree: SceneTreeElement) {
    const node = tree as FieldTarget;
    const owner = node instanceof CornerMask ? node.owner : node;
    if (owner.scene === this.scene && owner.attached && node.ref && !this.scene.underCover(owner))
      return node;
  }
  submit(
    writes: readonly SceneFieldWrite[],
    target?: SceneTreeElement,
    holds?: () => boolean,
    returning = false,
  ) {
    if (
      !this.live() ||
      this.scene.error ||
      this.scene.commitPending ||
      (this.scene.issuing && !returning) ||
      (target && this.pending)
    )
      return false;
    const focus = target && this.element(target);
    if (target && !focus) return false;
    const staged: { node: FieldTarget; key: string; value: SceneValue }[] = [];
    for (const item of writes) {
      const node = this.element(item.node);
      if (!node) return false;
      const fields: SceneFields = item.fields;
      for (const key in fields)
        if (!sameFieldValue(node.applied[key], fields[key]))
          staged.push({ node, key, value: fields[key] });
    }
    if (!staged.length) {
      if (focus)
        this.scene.port.batch(() => {
          RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
            traceFocus("issued", placementId(target!) ?? String(focus.ref!.id), "js");
          this.scene.port.set(focus.ref!, "gainFocus", true);
        });
      return true;
    }
    this.start(holds);
    this.scene.port.batch(() => {
      for (const { node, key, value } of staged) {
        this.pending!.add(node);
        const base = (node.earlyBase ??= Object.create(node.applied) as Record<string, SceneValue>);
        if (!Object.hasOwn(base, key)) base[key] = node.applied[key];
        (node.earlyFields ??= new Set()).add(key);
        try {
          this.write(node, key, value);
        } catch (error) {
          // A setter can throw after enqueueing. Reassert the touched field
          // even when React rendered the requested value.
          delete node.applied[key];
          (node.uncertainFields ??= new Set()).add(key);
          throw error;
        }
      }
      if (focus) {
        RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
          traceFocus("issued", placementId(target!) ?? String(focus.ref!.id), "js");
        this.scene.port.set(focus.ref!, "gainFocus", true);
      }
    });
    return true;
  }
}

// A variable-height title is predictable only when it is alone in flow in a
// fixed parent and its baseline cannot move any other view.
function wrappingTitle(node: Element, lineHeight: number, lines: unknown) {
  const style = node.style,
    rect = node.layout?.logicalRect ?? node.rect!,
    layout = node.layout;
  if (
    !layout?.measure ||
    typeof style.width !== "number" ||
    rect.width !== Math.fround(style.width) ||
    typeof lines !== "number" ||
    !(lineHeight > 0) ||
    rect.height !== Math.fround(Math.max(1, lines) * lineHeight) ||
    style.transform != null ||
    style.transformOrigin != null
  )
    return false;
  for (const key in style)
    if (key !== "width" && style[key] !== undefined && YOGA_STYLE_KEYS.has(key)) return false;
  const box = layout.parent,
    b = box?.style;
  if (
    !box?.fixedSize ||
    !b ||
    (b.flexDirection != null && b.flexDirection !== "column") ||
    (b.justifyContent != null && b.justifyContent !== "flex-start") ||
    (b.flexWrap != null && b.flexWrap !== "nowrap")
  )
    return false;
  for (const child of box.children)
    if (child !== layout && child.style.position !== "absolute") return false;
  for (let at: Element | undefined = node; at; at = at.parent)
    if (at.style.alignItems === "baseline" || at.style.alignSelf === "baseline") return false;
  return true;
}
export function directTitle(
  registry: DirectPlacements,
  _walk: CommittedGeometry,
  id: string,
): PresentedLabel | undefined {
  const placement = registry.get(id);
  const node = placement?.node as Element | undefined;
  if (
    !placement?.visible ||
    placement.modalBlocked ||
    node?.type !== "label" ||
    !node.rect ||
    !node.measured ||
    node.props.layout?.textRaster ||
    node.props.layout?.inlineRaster ||
    node.style.letterSpacing ||
    node.children.some((child) => child.kind !== "text") ||
    !node.applied.font ||
    typeof node.applied.font === "string"
  )
    return;
  const source = node.scene.options.text;
  if (source.preparedFieldFont && !source.observeLabelFont && !source.preparedFieldFont(node.style))
    return;
  const { style, rect } = node;
  const fixed = !!(
    node.layout?.fixedSize &&
    typeof style.width === "number" &&
    style.width > 0 &&
    typeof style.height === "number" &&
    style.height > 0
  );
  const lineHeight =
    typeof style.lineHeight === "number" ? style.lineHeight : node.measured.lineHeight;
  if (!fixed && !wrappingTitle(node, lineHeight, node.applied.numLines)) return;
  const display = node.scene.display;
  if (!fixed && display && node.layout?.logicalRect) {
    // Use the same measure constraint as the label commit. Its painted box
    // can be wider than the text constraint by part of a physical pixel.
    const { absoluteY } = node.layout;
    const density = display.density;
    if (node.displayTextPath && node.scene.displayForText(node)?.density !== density) return;
    const width = node.measured.width;
    if (width === undefined || width <= 0) return;
    const paintHeight = (height: number) =>
      Math.fround(
        paintExtent(absoluteY, Math.fround(height), Math.fround(density), true) * density,
      );
    if (paintHeight(node.layout.logicalRect.height) !== Math.fround(Number(node.applied.height)))
      return;
    return {
      node,
      fixed,
      style,
      metrics: display.metrics(style),
      width,
      paintHeight,
      lines: node.props.layout?.numberOfLines ?? 0,
      ellipsizeMode: node.props.layout?.ellipsizeMode,
    };
  }
  const paintStyle = display
    ? Object.assign(
        {},
        style,
        { fontSize: display.fontSize(style) },
        typeof style.lineHeight === "number"
          ? { lineHeight: style.lineHeight * display.density }
          : undefined,
      )
    : style;
  return {
    node,
    fixed,
    style: paintStyle,
    metrics: node.scene.fonts.metrics(paintStyle),
    width: rect.width * (display?.density ?? 1),
    lines: node.props.layout?.numberOfLines ?? 0,
    ellipsizeMode: node.props.layout?.ellipsizeMode,
  };
}
