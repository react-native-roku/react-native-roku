import { coveredCollectionLayouts } from "../react-native/nativeLayout";
import type { LayoutRect } from "../layout/flexLayout";
import { ORDER, STYLE, type Element } from "./node";
import type { DirectScene } from "./scene";

export interface CoveredWork {
  x: number;
  y: number;
  pending: boolean;
  ready?: boolean;
  collection?: boolean;
  running?: boolean;
  revealing?: boolean;
  layouts?: Map<Element, LayoutRect>;
}

// A list can schedule its next batch while visible and commit it under
// cover. In that case the list never called prepareCollectionUnderCover.
// Check each remaining branch at reveal, since the viewport or scroll
// translation may have changed since the work was first held.
export function onlyTrailingCells(screen: Element): boolean {
  if (!screen.heldNodes?.size || screen.heldRemovals?.size) return false;
  let last: Element | undefined;
  for (const held of screen.heldNodes) {
    let cell: Element | undefined = held;
    while (cell && cell !== screen && !cell.props.layout?.layoutOnlyCell) cell = cell.parent;
    if (!cell || cell === screen) return false;
    if (cell === last) continue;
    const content = cell.parent,
      viewport = content?.parent;
    const outer = viewport?.props.layout;
    const clip = outer?.style?.overflow;
    const width = viewport?.rect?.width;
    const x = cell.rect?.x,
      origin = content?.rect?.x;
    const offset = content?.props.layout?.scrollTranslation?.[0];
    if (
      !viewport ||
      !content ||
      !outer?.onLayout ||
      (viewport.flags | content.flags | cell.flags) & (ORDER | STYLE) ||
      content.props.layout?.style?.transform != null ||
      cell.props.layout?.style?.transform != null ||
      !coveredCollectionLayouts.has(outer.onLayout) ||
      (clip !== "hidden" && clip !== "scroll") ||
      !content?.props.layout?.focusScroll?.horizontal ||
      content.scrollByYoga ||
      width === undefined ||
      !(width > 0) ||
      x === undefined ||
      origin === undefined ||
      offset === undefined ||
      !(x + origin + offset >= width)
    )
      return false;
    last = cell;
  }
  return true;
}

/** A single idle turn for a fixed-size screen. Field work and attachments
 * each have a separate limit so a large group cannot monopolize the turn. */
export interface CoveredBatch {
  screen: Element;
  x: number;
  y: number;
  budget: number;
  attachments: number;
  revealing?: boolean;
}

/** Only schedule while a screen has work. Yield to active input and cancel
 * the subscription as well as the timer when the final screen leaves. */
export interface CoveredScreenQueue {
  readonly screens: Map<Element, CoveredWork>;
  readonly scene: DirectScene;
  readonly prepare: (screen: Element, work: CoveredWork) => void;
  timer?: ReturnType<typeof setTimeout>;
  resumeOnInput?: () => void;
}
export function scheduleCoveredWork(queue: CoveredScreenQueue) {
  if (queue.timer !== undefined || queue.resumeOnInput) return;
  queue.timer = setTimeout(() => {
    queue.timer = undefined;
    const input = queue.scene.options.input;
    if (input?.inputPending) {
      queue.resumeOnInput = input.subscribeActivity(() => {
        if (input.inputPending) return;
        queue.resumeOnInput?.();
        queue.resumeOnInput = undefined;
        scheduleCoveredWork(queue);
      });
      return;
    }
    for (const [screen, work] of queue.screens) {
      if (!work.pending) continue;
      if (queue.scene.issuing || queue.scene.commitPending || screen.covering) {
        scheduleCoveredWork(queue);
        return;
      }
      queue.prepare(screen, work);
      for (const entry of queue.screens.values()) {
        if (!entry.pending) continue;
        scheduleCoveredWork(queue);
        break;
      }
      return;
    }
  }, 16);
}
export function cancelCoveredWork(queue: CoveredScreenQueue) {
  if (queue.timer !== undefined) clearTimeout(queue.timer);
  queue.timer = undefined;
  queue.resumeOnInput?.();
  queue.resumeOnInput = undefined;
}

// A group can own many native children. Retire whole subtrees when they fit,
// otherwise remove a suffix of their children and continue next idle turn.
// Only walk groups React has already detached from the covered screen.
export function prepareRemoval(
  node: Element,
  preparation: CoveredBatch,
  removed: Element[],
): boolean {
  let start = node.children.length;
  while (start && preparation.budget) {
    const child = node.children[start - 1];
    if (child.kind === "element" && child.attached && !prepareRemoval(child, preparation, removed))
      break;
    start--;
  }
  if (preparation.budget) {
    preparation.budget--;
    return true;
  }
  // The whole group did not fit. Only detach the completed subtrees.
  for (const child of node.children.splice(start)) {
    child.parent = undefined;
    if (child.kind === "element" && child.attached) removed.push(child);
  }
  return false;
}
