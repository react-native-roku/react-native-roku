import { createElement as h } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Text, View } from "./primitives";

type Mode = "tail" | "head" | "middle" | "clip";
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => Array.from(value).length * 10 }),
};

it.each([
  ["without", false],
  ["with", true],
])("applies ellipsizeMode and mode-only updates %s a retained font", async (_name, retained) => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 300, height: 200 },
    text: {
      ...text,
      ...(retained
        ? { preparedFieldFont: () => scene.root, readRetainedFontLineHeight: () => 20 }
        : {}),
    },
  });
  const render = async (ellipsizeMode: Mode | undefined, numberOfLines = 1) => {
    root.render(
      h(
        View,
        null,
        h(
          Text,
          { nativeID: "label", numberOfLines, ellipsizeMode, style: { width: 50 } },
          "abcdefgh ijk",
        ),
      ),
    );
    await root.whenCommitted();
    return [...scene.nodes.values()].find((node) => node.fields.id === "label")!.fields.text;
  };
  try {
    expect(await render(undefined)).toBe("abcd…");
    expect(await render("head")).toBe("…ijk");
    expect(await render("middle")).toBe("ab…jk");
    expect(await render("clip")).toBe("abcde");
    expect(await render("tail")).toBe("abcd…");
    // Multi-line head truncation falls back to tail.
    expect(await render("head", 2)).toBe("abcde\nfgh…");
  } finally {
    root.unmount();
  }
  expect(scene.nodes.size).toBe(1);
});

it("rejects an unknown ellipsizeMode while rendering", () => {
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, { viewport: { width: 300, height: 200 }, text });
  expect(() => root.render(h(Text, { ellipsizeMode: "start" as Mode }, "value"))).toThrow(
    "C04_TEXT_ELLIPSIS",
  );
  root.unmount();
  expect(scene.nodes.size).toBe(1);
});
