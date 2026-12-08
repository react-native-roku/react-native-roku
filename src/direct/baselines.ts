import type { LayoutStyle } from "../layout/flexLayout";
import Yoga from "../layout/yoga";
import type { LayoutNode } from "./layout";

export interface BaselineIndex {
  line: boolean;
  selfAligned: number;
  alignsSelf?: boolean;
  branches?: Set<LayoutNode>;
  collected?: number;
}
const data = (node: LayoutNode) => (node.baseline ??= { line: false, selfAligned: 0 });
const indexed = (node: LayoutNode) => !!(node.baseline?.line || node.baseline?.branches?.size);
const participates = (style: LayoutStyle) =>
  style.alignSelf === "baseline" && style.position !== "absolute" && style.display !== "none";

// A measured leaf has its baseline at its bottom edge. A line with only that
// participant and fixed, independently aligned siblings has no separate
// ascent and descent to converge.
function hasSingleMeasuredBaseline(node: LayoutNode) {
  const { alignItems, flexDirection, flexWrap } = node.style;
  if (
    alignItems !== "baseline" ||
    (flexDirection !== "row" && flexDirection !== "row-reverse") ||
    (flexWrap !== undefined && flexWrap !== "nowrap") ||
    node.sensitive ||
    node.sensitiveChildren?.size
  )
    return false;
  let measured = false;
  for (const child of node.children) {
    if (child.hidden || child.style.position === "absolute") continue;
    const alignment = child.style.alignSelf;
    if (
      alignment === "center" ||
      alignment === "flex-start" ||
      alignment === "flex-end" ||
      alignment === "stretch"
    ) {
      if (!child.fixedSize) return false;
    } else {
      if (measured || !child.measure) return false;
      measured = true;
    }
  }
  return measured;
}

function connect(parent: LayoutNode | undefined, child: LayoutNode, add: boolean) {
  while (parent) {
    const was = indexed(parent);
    if (add) (data(parent).branches ??= new Set()).add(child);
    else parent.baseline?.branches?.delete(child);
    if (indexed(parent) === was) return;
    child = parent;
    parent = parent.parent;
  }
}

// Yoga 2 retains the result of its measuring pass on a baseline line. Match
// flexLayout's converged ascent plus descent, using only the indexed lines
// reachable from the formatting scopes changed in this commit.
export class BaselineScopes {
  private readonly pending = new Set<LayoutNode>();
  private readonly scopes = new Set<LayoutNode>();
  private readonly active: LayoutNode[] = [];
  private epoch = 0;

  visits = 0;

  private line(node: LayoutNode) {
    const on =
      !node.measure && (node.style.alignItems === "baseline" || !!node.baseline?.selfAligned);
    if (on === !!node.baseline?.line) return;
    const before = indexed(node);
    data(node).line = on;
    if (indexed(node) !== before) connect(node.parent, node, on);
    if (on) this.pending.add(node);
    else this.pending.delete(node);
  }
  private participant(parent: LayoutNode, delta: number) {
    data(parent).selfAligned += delta;
    this.line(parent);
  }
  styled(node: LayoutNode) {
    this.line(node);
    const after = participates(node.style);
    if (after !== !!node.baseline?.alignsSelf) {
      data(node).alignsSelf = after;
      if (node.parent) this.participant(node.parent, after ? 1 : -1);
    }
    if (node.baseline?.line) this.pending.add(node);
  }
  measurement(node: LayoutNode) {
    this.line(node);
  }
  link(parent: LayoutNode, child: LayoutNode, add: boolean) {
    if (indexed(child)) {
      connect(parent, child, add);
      if (add) this.scopes.add(child);
    }
    if (child.baseline?.alignsSelf) this.participant(parent, add ? 1 : -1);
  }
  forget(node: LayoutNode) {
    this.pending.delete(node);
    this.scopes.delete(node);
  }
  change(node: LayoutNode, root: LayoutNode) {
    if (!indexed(root)) return;
    let scope = node;
    for (let at: LayoutNode | undefined = node; at; at = at.parent) {
      if (at.hidden) return;
      if (at.baseline?.line) this.pending.add(at);
      if (scope === at && !at.fixedSize && at.parent) scope = at.parent;
    }
    if (indexed(scope)) this.scopes.add(scope);
  }
  private collect(node: LayoutNode) {
    const index = node.baseline;
    if (!index || node.hidden || index.collected === this.epoch) return;
    index.collected = this.epoch;
    this.visits++;
    if (index.line) this.pending.add(node);
    if (index.branches)
      for (const child of index.branches)
        if (!child.fixedSize || !child.rect || child.ownerStyleChanged) this.collect(child);
  }
  private attached(node: LayoutNode, root: LayoutNode) {
    for (let at: LayoutNode | undefined = node; at; at = at.parent) {
      if (at.hidden) return false;
      if (at === root) return true;
    }
    return false;
  }
  private invalidate(node: LayoutNode) {
    if (node.measure) node.yoga.markDirty();
    else {
      node.yoga.setDisplay(Yoga.DISPLAY_NONE);
      node.yoga.setDisplay(Yoga.DISPLAY_FLEX);
    }
  }
  private freshen(node: LayoutNode, reset: boolean) {
    if (node.hidden) return;
    this.visits++;
    if (node.baseline?.line && !hasSingleMeasuredBaseline(node)) this.active.push(node);
    this.invalidate(node);
    node.dirty = true;
    // Removing a Yoga child also clears its previous computed layout. This
    // matters for cyclic percentage descent: a warm initial geometry can still
    // differ from a fresh line after Yoga's eight convergence passes.
    let index = 0;
    for (const child of node.children)
      if (!child.hidden) {
        if (reset) node.yoga.removeChild(child.yoga);
        this.freshen(child, reset);
        if (reset) node.yoga.insertChild(child.yoga, index);
        index++;
      }
  }
  prepare(root: LayoutNode) {
    this.epoch++;
    this.visits = 0;
    this.active.length = 0;
    for (const scope of this.scopes) if (this.attached(scope, root)) this.collect(scope);
    this.scopes.clear();
    for (const line of this.pending)
      if (!line.baseline?.line || !this.attached(line, root) || hasSingleMeasuredBaseline(line))
        this.pending.delete(line);
    for (const line of this.pending) {
      let above = line.parent;
      while (above && !this.pending.has(above)) {
        above.dirty = true;
        above = above.parent;
      }
      if (!above)
        this.freshen(line, !!line.rect && (line.sensitive || !!line.sensitiveChildren?.size));
    }
    this.pending.clear();
  }
  private geometry() {
    const values: number[] = [];
    for (const line of this.active) {
      const { width, height } = line.yoga.getComputedLayout();
      this.visits++;
      values.push(width, height);
      for (const child of line.children)
        if (!child.hidden) {
          this.visits++;
          const { left, top } = child.yoga.getComputedLayout();
          values.push(left, top);
        }
    }
    return values;
  }
  settle(solve: () => void) {
    if (!this.active.length) return 0;
    const maxBaselinePasses = 8;
    let previous = this.geometry();
    for (let pass = 1; pass <= maxBaselinePasses; pass++) {
      for (const line of this.active) this.invalidate(line);
      solve();
      const next = this.geometry();
      if (next.every((value, i) => Math.abs(value - previous[i]) < 1e-6)) return pass;
      previous = next;
    }
    return maxBaselinePasses;
  }
}
