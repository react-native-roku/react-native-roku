import { createElement as h } from "react";
import { expect, it } from "vitest";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";

/** A text provider whose font is stable, so a commit's native fields can be retained. */
const textFor = (scene: RecordingSceneGraph) => ({
  prepare() {},
  font: () => scene.root,
  preparedFieldFont: () => scene.root,
  readRetainedFontLineHeight: () => 20,
  fontAsset: () => "pkg:/fonts/test.ttf",
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
});
const resting = "0x1C2A38FF";
const lit = "0x87CEFAFF";

/**
 * Three cards, each with a focus ring that is always laid out. The ring's
 * opacity is rendered from the card's focused state, and the card names it as
 * its focus presence. With `colors`, the card also changes its background.
 */
function Shelf({ colors, scale, title }: { colors?: boolean; scale?: boolean; title?: string[] }) {
  return h(
    View,
    { style: { width: 640, height: 200 } },
    title ? h(Text, { nativeID: "title", style: { width: 200, height: 24 } }, title[0]) : null,
    [0, 1, 2].map((index) =>
      h(Pressable, {
        key: index,
        nativeID: `card-${index}`,
        style: ({ focused }: { focused: boolean }) => ({
          position: "absolute",
          left: index * 140,
          top: 20,
          width: 120,
          height: 80,
          ...(colors ? { backgroundColor: focused ? lit : resting } : {}),
          ...(scale ? { transform: [{ scale: focused ? 1.1 : 1 }] } : {}),
        }),
        tvFocusPresentation: {
          presence: { nativeID: `ring-${index}`, opacity: { focused: 1, resting: 0 } },
          ...(title && colors ? { label: { nativeID: "title", text: title[index] } } : {}),
        },
        children: ({ focused }: { focused: boolean }) =>
          h(View, {
            nativeID: `ring-${index}`,
            style: {
              position: "absolute",
              left: 0,
              top: 0,
              width: 120,
              height: 80,
              opacity: focused ? 1 : 0,
            },
          }),
      }),
    ),
  );
}

const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
};

it("shows the ring of the card that takes focus in the same batch as the focus request, without waiting for React", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    input,
    text: textFor(scene),
    viewport: { width: 640, height: 360 },
  });
  const keys = new RokuKeySession();
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  try {
    root.render(h(Shelf));
    await settle(root);
    input.observeFocus("card-0", true);
    await settle(root);
    expect(node("ring-0").fields.opacity).toBe(1);
    expect(node("ring-1").fields.opacity).toBe(0);
    scene.operations.length = 0;
    const before = scene.hostCommits;
    keys.handle("right", true, (event) => input.dispatch(event));
    // One native batch carries the old ring off, the new ring on and the request.
    expect(scene.hostCommits - before).toBe(1);
    expect(
      scene.operations.map(({ node: id, field, value }) => [
        scene.nodes.get(id)?.fields.id,
        field,
        value,
      ]),
    ).toEqual([
      ["ring-0", "opacity", 0],
      ["ring-1", "opacity", 1],
      ["card-1", "gainFocus", true],
    ]);
    // React's render of the same move agrees and writes nothing more.
    scene.operations.length = 0;
    input.observeFocus("card-1", true);
    await settle(root);
    expect(scene.operations).toEqual([]);
    expect(node("ring-1").fields.opacity).toBe(1);
    expect(node("ring-0").fields.opacity).toBe(0);
  } finally {
    root.unmount();
    input.dispose();
  }
});

it("does not present a ring whose committed opacity is not the resting value it names", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    input,
    text: textFor(scene),
    viewport: { width: 640, height: 360 },
  });
  const keys = new RokuKeySession();
  function Wrong() {
    return h(
      View,
      { style: { width: 640, height: 200 } },
      [0, 1].map((index) =>
        h(
          Pressable,
          {
            key: index,
            nativeID: `card-${index}`,
            style: { position: "absolute", left: index * 140, top: 20, width: 120, height: 80 },
            tvFocusPresentation: {
              presence: { nativeID: `ring-${index}`, opacity: { focused: 1, resting: 0 } },
            },
          },
          // Renders 0.5 at rest, not the 0 the presence promises.
          h(View, { nativeID: `ring-${index}`, style: { width: 10, height: 10, opacity: 0.5 } }),
        ),
      ),
    );
  }
  try {
    root.render(h(Wrong));
    await settle(root);
    input.observeFocus("card-0", true);
    await settle(root);
    scene.operations.length = 0;
    keys.handle("right", true, (event) => input.dispatch(event));
    // Only the focus request: the commit would not agree with a ring write.
    expect(scene.operations.map((op) => op.field)).toEqual(["gainFocus"]);
  } finally {
    root.unmount();
    input.dispose();
  }
});

async function routed(
  props: { colors?: boolean; scale?: boolean; title?: string[] } = {},
  density?: number,
) {
  const input = new NativeInput();
  const keys = new RokuKeySession();
  const scene: RoutedSceneGraph = new RoutedSceneGraph((event) =>
    keys.handle(String(event.key), event.press === true, (e) => input.dispatch(e), routeOf(event)),
  );
  const root = createNativeRoot(scene, {
    input,
    text: textFor(scene),
    viewport: { width: 640, height: 360 },
    uiResolution: density
      ? { width: 1280, height: 720, scale: density, pixelScale: [density, density], offset: [0, 0] }
      : undefined,
  });
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  root.render(h(Shelf, props));
  await settle(root);
  scene.router.setFocus(node("card-0"));
  scene.router.flush();
  await settle(root);
  return {
    scene,
    input,
    root,
    node,
    close() {
      root.unmount();
      input.dispose();
    },
  };
}

it("writes the focus ring, the background and the scale on the render thread at move time", async () => {
  const f = await routed({ colors: true, scale: true });
  try {
    const { scene, node } = f;
    const paint = (id: string) => node(id).children[0];
    scene.operations.length = 0;
    scene.router.press("right");
    // The router applied its writes before JavaScript heard of the move.
    expect(f.input.focusedID).toBe("card-0");
    expect(node("ring-0").fields.opacity).toBe(0);
    expect(node("ring-1").fields.opacity).toBe(1);
    expect(paint("card-1").fields.color).toBe(lit);
    expect(paint("card-0").fields.color).toBe(resting);
    expect(node("card-1").fields.scale).toEqual([1.1, 1.1]);
    expect(node("card-0").fields.scale).toEqual([1, 1]);
    const final = {
      ring: [node("ring-0").fields.opacity, node("ring-1").fields.opacity],
      color: [paint("card-0").fields.color, paint("card-1").fields.color],
      scale: [node("card-0").fields.scale, node("card-1").fields.scale],
    };
    scene.router.flush();
    await settle(f.root);
    expect(f.input.focusedID).toBe("card-1");
    // React renders the same final values.
    expect({
      ring: [node("ring-0").fields.opacity, node("ring-1").fields.opacity],
      color: [paint("card-0").fields.color, paint("card-1").fields.color],
      scale: [node("card-0").fields.scale, node("card-1").fields.scale],
    }).toEqual(final);
  } finally {
    f.close();
  }
});

it("skips unrelated paint but repairs a named ring while the device is ahead", async () => {
  const f = await routed();
  const cards = [0, 1].map((index) =>
    h(Pressable, {
      key: index,
      nativeID: `card-${index}`,
      style: { position: "absolute", left: index * 140, width: 120, height: 80 },
      tvFocusPresentation: {
        presence: { nativeID: `badge-${index}`, opacity: { focused: 1, resting: 0 } },
      },
    }),
  );
  const update = async (opacity: number, badge: number) => {
    f.root.render(
      h(
        View,
        { style: { width: 640, height: 200 } },
        ...cards,
        h(View, { nativeID: "badge-0", style: { width: 8, height: 8, opacity: 1 } }),
        h(View, { nativeID: "badge-1", style: { width: 8, height: 8, opacity: badge } }),
        h(View, { nativeID: "other", style: { width: 8, height: 8, opacity } }),
      ),
    );
    await settle(f.root);
  };
  try {
    await update(1, 0);
    f.scene.router.setFocus(f.node("card-0"));
    f.scene.router.flush();
    await settle(f.root);
    f.scene.router.press("right");
    expect(f.scene.router.physical).toBe(f.node("card-1"));
    expect(f.input.focusedID).toBe("card-0");
    const count = f.scene.published.length;
    await update(0.5, 0);
    expect(f.node("other").fields.opacity).toBe(0.5);
    expect(f.scene.published).toHaveLength(count);
    expect(f.node("badge-1").fields.opacity).toBe(1);
    await update(0.5, 0.25);
    expect(f.scene.published).toHaveLength(count + 1);
    expect(f.node("badge-1").fields.opacity).toBe(1);
    expect(f.node("badge-0").fields.opacity).toBe(0);
    f.scene.router.flush();
    await settle(f.root);
    expect(f.input.focusedID).toBe("card-1");
  } finally {
    f.close();
  }
});

it("puts the device's focus look back on top of a commit that began before JavaScript heard of the latest move", async () => {
  const f = await routed();
  try {
    const { scene, node } = f;
    scene.router.press("right");
    scene.router.press("right");
    expect(scene.router.physical).toBe(node("card-2"));
    // JavaScript hears of the first move only (blur, focus, key) and renders it.
    scene.router.flush(3);
    await settle(f.root);
    expect(f.input.focusedID).toBe("card-1");
    // React painted card 1; the router's own report corrects it to the device.
    expect(node("ring-1").fields.opacity).toBe(0);
    expect(node("ring-2").fields.opacity).toBe(1);
    scene.router.flush();
    await settle(f.root);
    expect(f.input.focusedID).toBe("card-2");
    expect([0, 1, 2].map((index) => node(`ring-${index}`).fields.opacity)).toEqual([0, 0, 1]);
  } finally {
    f.close();
  }
});

it("prepares both directions of a presence even when another named view is absent", async () => {
  const f = await routed();
  try {
    f.root.render(
      h(
        View,
        { style: { width: 640, height: 200 } },
        [0, 1].map((index) =>
          h(Pressable, {
            key: index,
            nativeID: `item-${index}`,
            style: { position: "absolute", left: index * 140, width: 120, height: 80 },
            tvFocusPresentation: {
              presence: [
                { nativeID: "unmounted", visible: { focused: true, resting: false } },
                {
                  nativeID: `badge-${index}`,
                  opacity: { focused: 0.75, resting: 0.25 },
                  visible: { focused: true, resting: false },
                },
              ],
            },
            children: ({ focused }: { focused: boolean }) =>
              h(View, {
                nativeID: `badge-${index}`,
                style: { width: 10, height: 10, opacity: focused ? 0.75 : 0.25 },
              }),
          }),
        ),
      ),
    );
    await settle(f.root);
    f.scene.router.setFocus(f.node("item-0"));
    f.scene.router.flush();
    await settle(f.root);
    f.scene.router.press("right");
    expect(f.node("badge-0").fields).toMatchObject({ opacity: 0.25, visible: false });
    expect(f.node("badge-1").fields).toMatchObject({ opacity: 0.75, visible: true });
    f.scene.router.press("left");
    expect(f.node("badge-0").fields).toMatchObject({ opacity: 0.75, visible: true });
    expect(f.node("badge-1").fields).toMatchObject({ opacity: 0.25, visible: false });
  } finally {
    f.close();
  }
});

it("prepares the title on a second horizontal move before JavaScript catches up", async () => {
  const f = await routed({ colors: true, scale: true, title: ["Zero", "One", "Two"] });
  try {
    const tables = f.scene.published.map((json) => JSON.parse(json));
    const entries: Record<string, { gain?: unknown[]; lose?: unknown[] }> = {};
    for (const table of tables) Object.assign(entries, table.nodes);
    // Card 1 is a key from the focused card; card 2 is two keys away.
    expect(entries["card-1"].gain).toEqual([
      { node: "card-1#paint", fields: { color: lit } },
      { node: "card-1", fields: { scale: [1.1, 1.1], rotation: 0, scaleRotateCenter: [60, 40] } },
      { node: "ring-1", fields: { opacity: 1 } },
      { node: "title", fields: { text: "One", numLines: 1 } },
    ]);
    expect(entries["card-1"].lose).toEqual([
      { node: "card-1#paint", fields: { color: resting } },
      { node: "card-1", fields: { scale: [1, 1], rotation: 0, scaleRotateCenter: [60, 40] } },
      { node: "ring-1", fields: { opacity: 0 } },
    ]);
    expect(entries["card-2"].gain).toContainEqual({
      node: "title",
      fields: { text: "Two", numLines: 1 },
    });
    // The background rectangle the router writes was given an id to be found by.
    expect(f.node("card-1").children[0].fields.id).toBe("card-1#paint");
    f.scene.router.press("right");
    expect(f.node("title").fields.text).toBe("One");
    f.scene.router.press("right");
    expect(f.node("title").fields.text).toBe("Two");
    f.scene.router.flush();
    await settle(f.root);
    expect(f.node("title").fields.text).toBe("Two");
  } finally {
    f.close();
  }
});

it.each([
  [0, 75],
  [70, 76],
])("snaps multiline titles at top %i during a held arrow", async (marginTop, twoLines) => {
  const f = await routed({}, 2 / 3);
  try {
    const titles = Array.from({ length: 7 }, (_, i) => (i === 4 ? "A title\nTwo" : String(i)));
    f.root.render(
      h(
        View,
        { style: { width: 640, height: 360 } },
        h(
          View,
          { style: { width: 230, height: 112, marginTop } },
          h(
            Text,
            { nativeID: "title", numberOfLines: 2, style: { width: 200, lineHeight: 56 } },
            titles[0],
          ),
        ),
        ...titles.map((title, i) =>
          h(Pressable, {
            key: i,
            nativeID: "item-" + i,
            style: { position: "absolute", top: 120, left: 75 * i, width: 70, height: 80 },
            tvFocusPresentation: { label: { nativeID: "title", text: title } },
          }),
        ),
      ),
    );
    await settle(f.root);
    f.scene.router.setFocus(f.node("item-0"));
    f.scene.router.flush();
    await settle(f.root);
    for (let i = 1; i <= 6; i++) {
      expect(f.scene.router.press("right")).toMatchObject({ moved: true, focus: "item-" + i });
      const title = f.node("title").fields;
      expect(String(title.text).replaceAll("\n", " ")).toBe(titles[i].replaceAll("\n", " "));
      expect(title.numLines).toBe(i === 4 ? 2 : 1);
      expect(title.height).toBe(i === 4 ? twoLines : 38);
    }
    f.scene.router.flush();
    await settle(f.root);
    expect(f.input.focusedID).toBe("item-6");
  } finally {
    f.close();
  }
});

it("moves each fixed border edge in both directions before React hears the remote", async () => {
  const f = await routed();
  try {
    f.root.render(
      h(
        View,
        { style: { width: 640, height: 200, flexDirection: "row" } },
        [0, 1].map((i) =>
          h(Pressable, {
            key: i,
            nativeID: "edge-" + i,
            style: ({ focused }) => ({
              width: 160,
              height: 80,
              borderWidth: 2,
              borderColor: focused ? lit : resting,
              backgroundColor: focused ? resting : lit,
            }),
          }),
        ),
      ),
    );
    await settle(f.root);
    const card = (i: number) => f.node("edge-" + i);
    f.scene.router.setFocus(card(0));
    f.scene.router.flush();
    await settle(f.root);
    const check = (focused: number) => {
      for (const i of [0, 1]) {
        const nodes = card(i).children;
        expect(nodes).toHaveLength(5);
        expect(new Set(nodes.map((n) => n.fields.id)).size).toBe(5);
        expect(nodes.map((n) => n.fields.color)).toEqual([
          focused === i ? resting : lit,
          ...Array(4).fill(focused === i ? lit : resting),
        ]);
      }
    };
    f.scene.router.press("right");
    check(1);
    f.scene.router.press("left");
    check(0);
    f.scene.router.flush();
    await settle(f.root);
    check(0);
  } finally {
    f.close();
  }
});
