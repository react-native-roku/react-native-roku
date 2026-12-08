import { createElement as h, useState } from "react";
import { expect, it } from "vitest";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Image } from "./image";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";

const normal = "0x1C2A38FF";
const highlight = "0x87CEFAFF";

/** A shelf of Pressables on a screen that also has text bitmaps, rounded
 * images and a mask. Their presence used to keep the committed walk from
 * being retained, which kept directional focus from being presented early. */
async function mountShelf() {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const font = scene.create("font");
  const lease = (uri: string) => ({
    image: { uri, width: 100, height: 30, inset: 1 },
    release() {},
  });
  const text = {
    prepare() {},
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 20,
    metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  };
  const root = createNativeRoot(scene, {
    viewport: { width: 600, height: 300 },
    input,
    graphics: { effects: true, composedMasks: true },
    text,
    textRaster: {
      acquire: async (request) => lease(`fixture:/${request.layout.text}`),
      acquirePixels: async (request) => lease(`fixture:/mask-${request.key}`),
      dispose() {},
    },
  });
  function Shelf() {
    const [selected, select] = useState(0);
    return h(
      View,
      { style: { width: 600, height: 300 } },
      h(
        View,
        { style: { flexDirection: "row", height: 70 } },
        h(Image, {
          source: { uri: "hero.jpg" },
          style: { width: 100, height: 60, borderRadius: 8 },
        }),
        h(
          View,
          { style: { width: 100, height: 60, borderRadius: 8, overflow: "hidden" } },
          h(View, { style: { width: 100, height: 60, backgroundColor: "#445566" } }),
        ),
        h(Text, { nativeID: "hero", style: { width: 300, height: 30, letterSpacing: 2 } }, "Hero"),
      ),
      h(Text, { nativeID: "title", style: { width: 200, height: 32 } }, `Card ${selected + 1}`),
      ...[0, 1, 2, 3].map((index) =>
        h(Pressable, {
          key: index,
          nativeID: `card-${index}`,
          style: (state: { focused: boolean }) => ({
            position: "absolute",
            width: 120,
            height: 70,
            left: 140 * index,
            top: 150,
            backgroundColor: state.focused ? highlight : normal,
          }),
          tvFocusPresentation: {
            restingColor: normal,
            focusedColor: highlight,
            label: { nativeID: "title", text: `Card ${index + 1}` },
          },
          onFocus: () => select(index),
        }),
      ),
    );
  }
  const node = (id: string) => [...scene.nodes.values()].find((native) => native.fields.id === id)!;
  root.render(h(Shelf));
  await root.whenCommitted();
  scene.emit(node("card-0"), "focusedChild", "card-0");
  await root.whenCommitted();
  scene.operations.length = 0;
  const keys = new RokuKeySession();
  return {
    scene,
    node,
    observe: (index: number) => scene.emit(node(`card-${index}`), "focusedChild", `card-${index}`),
    press(key: "right" | "left") {
      expect(keys.handle(key, true, (event) => input.dispatch(event))).toBe(true);
      keys.handle(key, false, (event) => input.dispatch(event));
    },
    committed: root.whenCommitted,
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

it("presents a directional move early on a screen with text bitmaps and masks", async () => {
  const shelf = await mountShelf();
  try {
    const { scene, node } = shelf;
    const before = scene.hostCommits;
    shelf.press("right");
    // One native batch: both cards' colors, the title and the focus request.
    expect(scene.hostCommits - before).toBe(1);
    expect(scene.operations.map(({ node, field, value }) => [node, field, value])).toEqual([
      [node("card-0").children[0].id, "color", normal],
      [node("card-1").children[0].id, "color", highlight],
      [node("title").id, "text", "Card 2"],
      [node("card-1").id, "gainFocus", true],
    ]);
    scene.operations.length = 0;
    shelf.observe(1);
    await shelf.committed();
    // React's commit agrees with what was presented and writes nothing more.
    expect(scene.operations).toEqual([]);
    expect(node("card-1").children[0].fields.color).toBe(highlight);
    expect(node("title").fields.text).toBe("Card 2");
  } finally {
    shelf.dispose();
  }
});
