import { createElement as h, type ReactNode } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import {
  createPreparedSceneRoot,
  currentMutationStamp,
  unchangedSubtreeSize,
  type SceneTreeElement,
} from "./SceneRoot";

interface Stamped {
  kind: string;
  touched: number;
  reshaped: number;
  children: Stamped[];
}

/** The size of an unchanged subtree by walking every element of it. */
function reference(root: SceneTreeElement, stamp: number, self: boolean): number {
  let count = 0;
  const walk = (node: Stamped, own: boolean): boolean => {
    if ((own && node.touched > stamp) || node.reshaped > stamp) return false;
    for (const child of node.children)
      if (child.kind === "element") {
        count++;
        if (!walk(child, true)) return false;
      }
    return true;
  };
  return walk(root as unknown as Stamped, self) ? count : -1;
}

/** A small deterministic generator. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

interface Shape {
  readonly key: number;
  readonly color: string;
  readonly hidden: boolean;
  readonly children: readonly Shape[];
}

function shape(next: () => number, depth: number, used: Set<number>): Shape {
  let key = Math.floor(next() * 40);
  while (used.has(key)) key = (key + 1) % 1000;
  used.add(key);
  const count = depth >= 4 ? 0 : Math.floor(next() * 4);
  return {
    key,
    color: next() < 0.2 ? "a" : "b",
    hidden: next() < 0.1,
    children: Array.from({ length: count }, () => shape(next, depth + 1, used)),
  };
}

const view = (item: Shape): ReactNode =>
  h(
    "group",
    { key: item.key, fields: { color: item.color, visible: !item.hidden } },
    ...item.children.map(view),
  );

it("reads the state of a subtree in one step, as walking all of it does", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const next = random(seed);
    const port = new RecordingSceneGraph();
    let tree: readonly SceneTreeElement[] = [];
    const root = createPreparedSceneRoot(port, undefined, {
      prepareFields: () => new Map(),
      afterCommit: (committed) => {
        tree = committed;
      },
    });
    const stamps = [0];
    try {
      let current = shape(next, 0, new Set());
      for (let step = 0; step < 14; step++) {
        // Mostly small edits of what is there, sometimes a new tree.
        const edit = (item: Shape): Shape => ({
          ...item,
          color: next() < 0.1 ? (item.color === "a" ? "b" : "a") : item.color,
          children:
            next() < 0.08 ? item.children.slice(1) : item.children.map((child) => edit(child)),
        });
        current = next() < 0.15 ? shape(next, 0, new Set()) : edit(current);
        root.render(view(current));
        root.flush();
        stamps.push(currentMutationStamp());
        const all: SceneTreeElement[] = [];
        const collect = (node: SceneTreeElement) => {
          all.push(node);
          for (const child of node.children) if (child.kind === "element") collect(child);
        };
        for (const top of tree) collect(top);
        for (const element of all)
          for (const stamp of stamps.slice(-5))
            for (const self of [true, false])
              expect(unchangedSubtreeSize(element, stamp, self)).toBe(
                reference(element, stamp, self),
              );
      }
    } finally {
      root.unmount();
    }
  }
});
