import type { SceneGraphPort } from "../scene/sceneGraph.types";
import type { Element } from "./node";

// Timers outlive an interrupted reveal. Detach clears the link so a pending
// repaint cannot keep a retired screen or its scene graph alive.
interface Reveal {
  node?: Element;
}
export interface MaskPaintState {
  pending?: Reveal;
  count: number;
  ownsPaint: boolean;
  hidden: boolean;
}

function hidden(node: Element) {
  return (
    node.hidden ||
    node.covered ||
    node.applied.visible === false ||
    node.applied.opacity === 0 ||
    !!node.compact?.gateHidden
  );
}

function stateOf(node: Element) {
  return (node.maskPaint ??= { count: 0, ownsPaint: false, hidden: hidden(node) });
}

function adjust(node: Element | undefined, delta: number) {
  for (let at = node; at && delta; at = at.nativeParent) {
    const state = stateOf(at);
    state.count += delta;
    if (state.hidden) return;
  }
}

// Counts follow the issued tree. A hidden group retains its local count but
// contributes zero to ancestors, so revealing a kept screen needs no walk.
export class MaskRepaint {
  private candidates: Reveal[] = [];

  sync(node: Element) {
    const ownsPaint =
      node.props.layout?.maskReadiness === true &&
      !node.props.layout.maskOverdue &&
      node.parent?.props.layout?.composedMask === true;
    if (!node.maskPaint && !ownsPaint) return;
    const state = stateOf(node);
    const wasHidden = state.hidden;
    const wasReady = state.ownsPaint;
    const before = wasHidden ? 0 : state.count;
    state.ownsPaint = ownsPaint;
    state.count += Number(ownsPaint) - Number(wasReady);
    state.hidden = hidden(node);
    const after = state.hidden ? 0 : state.count;
    adjust(node.nativeParent, after - before);
    if (after > 0 && (wasHidden || (ownsPaint && !wasReady)))
      this.candidates.push((state.pending ??= { node }));
  }

  move(node: Element, parent?: Element) {
    const previous = node.nativeParent;
    const state = node.maskPaint;
    if (previous === parent || !state?.count || state.hidden) return;
    if (parent && !isVisible(node)) this.candidates.push((state.pending ??= { node }));
    adjust(previous, -state.count);
    adjust(parent, state.count);
  }

  finish(port: SceneGraphPort) {
    if (!this.candidates.length) return;
    const candidates = this.candidates;
    this.candidates = [];
    const visible = checkReveals(candidates);
    if (visible()) port.requestMaskRepaint?.(visible);
  }
}

function isVisible(node: Element) {
  if (!node.attached || !node.maskPaint?.count) return false;
  for (let at: Element | undefined = node; at; at = at.nativeParent) {
    if (hidden(at)) return false;
    if (at === node.scene.root) return true;
  }
  return false;
}
function checkReveals(candidates: Reveal[]) {
  return () => candidates.some(({ node }) => node !== undefined && isVisible(node));
}
