import { DirectLayout, type LayoutNode } from "../direct/layout";
import type { LayoutStyle, LayoutRect } from "./flexLayout";
export type { LayoutStyle, LayoutRect };
export interface LayoutInput {
  readonly style: LayoutStyle;
  readonly children: readonly LayoutInput[];
  readonly text?: string;
}
export type TextMeasure = (
  node: LayoutInput,
  width: number | undefined,
  height: number | undefined,
) => { width: number; height: number };

/** Build a fresh Yoga tree for comparison with incremental updates. */
export function calculateFlexLayout(
  input: LayoutInput,
  viewport: { width: number; height: number },
  measureText?: TextMeasure,
) {
  const tree = new DirectLayout(viewport);
  const entries = new Map<LayoutInput, LayoutNode>();
  function add(item: LayoutInput, node: LayoutNode) {
    entries.set(item, node);
    tree.updateStyle(node, item.style);
    if (item.text !== undefined) {
      if (!measureText) throw Error("C04_TEXT_METRICS");
      tree.setMeasure(node, (width, height) => {
        const size = measureText(item, width, height);
        if (!Number.isFinite(size.width) || !Number.isFinite(size.height))
          throw Error("C04_TEXT_METRICS");
        return size;
      });
    }
    item.children.forEach((child, index) => {
      const next = tree.create();
      tree.insert(node, next, index);
      add(child, next);
    });
  }
  try {
    add(input, tree.root);
    tree.calculate();
    const result = new Map<LayoutInput, LayoutRect>();
    for (const [key, node] of entries) result.set(key, node.rect!);
    return result;
  } finally {
    tree.dispose();
  }
}
