import { createElement as h } from "react";
import { expect, it } from "vitest";
import { rows } from "../../examples/tv-reference/src/data";
import { Row } from "../../examples/tv-reference/src/Row";
import { NativeInput } from "../react-native/NativeInput";
import { recordingRasters } from "../react-native/incrementalCommit.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";

it("draws normal reference cards in six direct nodes with shared rounded effects", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 1100, height: 700 },
    graphics: { effects: true, composedMasks: true },
    textRaster: recordingRasters().provider,
    text: { prepare() {}, metrics: () => ({ lineHeight: 28, width: (s) => s.length * 11 }) },
  });
  const find = (id: string) => [...scene.nodes.values()].find((node) => node.fields.id === id)!;
  const contents = (node: RecordedSceneNode): RecordedSceneNode[] => [
    node,
    ...node.children.flatMap(contents),
  ];
  try {
    root.render(
      h(Row, {
        title: "Continue watching",
        prefix: "card",
        row: 0,
        items: rows[0].slice(0, 2),
        onOpen() {},
        width: 1100,
      }),
    );
    await root.whenCommitted();
    const first = find("card:0:0"),
      second = find("card:0:1");
    for (const [index, card] of [first, second].entries()) {
      const descendants = contents(card);
      expect(descendants.filter(({ type }) => type === "maskGroup")).toHaveLength(1);
      expect(descendants.filter(({ type }) => type === "poster")).toHaveLength(1);
      expect(descendants.find(({ type }) => type === "label")?.fields.text).toBe(
        rows[0][index].title,
      );
      expect(card.fields.focusable).toBe(true);
      if (process.env.RNR_TEST_ENGINE === "direct") {
        expect(descendants.length).toBeLessThanOrEqual(6);
        const mask = descendants.find(({ type }) => type === "maskGroup")!;
        expect(mask.parent).toBe(card);
        expect(mask.fields.clippingRect).toEqual([0, 0, 260, 238]);
        const label = descendants.find(({ type }) => type === "label")!;
        expect(label.parent?.type).toBe("maskGroup");
        expect(label.fields.translation).toEqual([12, 158]);
      }
    }
    if (process.env.RNR_TEST_ENGINE === "direct") {
      expect(second.parent).toBe(first.parent);
      const ring = (id: string) => {
        const node = find(`ring:${id}`);
        expect(node.type).toBe("rectangle");
        expect(node.parent?.fields.id).toBe(id);
        expect(node.fields.translation).toEqual([4, 4]);
        expect(node.fields.width).toBe(252);
        expect(node.fields.height).toBe(230);
        expect(node.children).toHaveLength(0);
        return node.fields.effect as RecordedSceneNode;
      };
      const effect = ring("card:0:0");
      expect(ring("card:0:1")).toBe(effect);
      expect(scene.nodes.get(effect.id)).toBe(effect);
    }
  } finally {
    root.unmount();
    input.dispose();
  }
  expect(scene.nodes.size).toBe(1);
});
