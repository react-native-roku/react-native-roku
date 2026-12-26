import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList } from "./flatList";
import { NativeInput } from "./NativeInput";
import { Pressable } from "./primitives";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) };
const viewport = { width: 500, height: 200 };
const cards = Array.from({ length: 32 }, (_, index) => `tile-${index}`);
const below = cards.map((id) => `${id}-below`);
const [first, selected, ...rest] = cards;
const changes = [
  { change: "moves to the front", next: [selected, first, ...rest] },
  { change: "moves beyond the mounted window", next: [first, ...rest, selected] },
  { change: "is removed", next: [first, ...rest] },
  { change: "is replaced along with its row", next: cards.map((id) => `${id}-new`) },
];

function shelves(top: string[], replace?: string) {
  const layout = (_: unknown, index: number) => ({ index, length: 100, offset: index * 100 });
  return h(FlatList<string[]>, {
    style: viewport,
    data: [top, below],
    // Keep the shelf itself mounted even when all of its card keys change.
    keyExtractor: (_, row) => `shelf-${row}`,
    getItemLayout: layout,
    renderItem: ({ item: row }) =>
      h(FlatList<string>, {
        horizontal: true,
        style: { width: viewport.width, height: 100 },
        data: row,
        keyExtractor: String,
        getItemLayout: layout,
        windowSize: 3,
        renderItem: ({ item }) =>
          h(Pressable, {
            key: item === replace ? "replacement" : undefined,
            nativeID: item,
            style: ({ focused }: { focused: boolean }) => ({
              width: 100,
              height: 80,
              opacity: focused ? 1 : 0.5,
            }),
          }),
      }),
  });
}

function fixture(cacheNativeNodes = false) {
  const input = new NativeInput();
  const keys = new RokuKeySession();
  const scene = new RoutedSceneGraph(
    (event) => {
      keys.handle(
        String(event.key),
        event.press === true,
        (intent) => input.dispatch(intent),
        routeOf(event),
      );
    },
    { cacheNativeNodes },
  );
  const root = createNativeRoot(scene, { input, text, viewport });
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  function press(key: string) {
    const event = scene.router.press(key);
    scene.router.press(key, false);
    return event;
  }
  async function settle() {
    for (let turn = 0; turn < 10; turn++) {
      scene.router.flush();
      await vi.advanceTimersByTimeAsync(20);
      root.flush();
    }
    await root.whenCommitted();
  }
  function focused() {
    const id = input.focusedID;
    if (!id) throw Error("No focused card after the list settled");
    expect(input.isTargetEnabled(id)).toBe(true);
    expect(input.focusRequestPending).toBe(false);
    expect(scene.router.onRouter).toBe(false);
    expect(scene.router.lostKeys).toBe(0);
    expect(node(id)).toBeDefined();
    expect(scene.router.physical).toBe(node(id));
    // Check what was painted too. A second card can still look focused even
    // when the router and the input registry agree on the new selection.
    const lit = [...scene.nodes.values()]
      .filter(({ fields }) => String(fields.id).startsWith("tile-") && fields.opacity === 1)
      .map(({ fields }) => fields.id);
    expect(lit).toEqual([id]);
    return id;
  }
  return { root, input, node, press, settle, focused, physical: () => scene.router.physical };
}

it.each([false, true])(
  "targets the replacement when one commit reuses a neighbor's nativeID (cache %s)",
  async (cacheNativeNodes) => {
    vi.useFakeTimers();
    const f = fixture(cacheNativeNodes);
    const neighbor = rest[0];
    try {
      f.root.render(shelves(cards));
      await f.settle();
      expect(f.focused()).toBe(first);
      f.press("right");
      await f.settle();
      expect(f.focused()).toBe(selected);
      expect(f.press("right")).toMatchObject({ moved: true, focus: neighbor });
      await f.settle();
      expect(f.focused()).toBe(neighbor);
      f.press("left");
      await f.settle();
      expect(f.focused()).toBe(selected);
      const old = f.node(neighbor)!;

      // Only the Pressable key changes. No intermediate table can drop the ID.
      f.root.render(shelves(cards, neighbor));
      await f.settle();
      expect(f.focused()).toBe(selected);
      const replacement = f.node(neighbor)!;
      expect(replacement.id).not.toBe(old.id);
      expect(f.press("right")).toMatchObject({ moved: true, focus: neighbor });
      expect.soft(f.physical()?.id, "before focus reports").toBe(replacement.id);
      await f.settle();
      expect.soft(f.physical()?.id, "after focus reports").toBe(replacement.id);
      expect(f.focused()).toBe(neighbor);
    } finally {
      f.root.unmount();
      f.input.dispose();
      vi.useRealTimers();
    }
  },
);

it("routes to a remounted neighbor after repeated refreshes move the selection", async () => {
  vi.useFakeTimers();
  const f = fixture(true);
  const neighbor = rest[0];
  try {
    f.root.render(shelves(cards));
    await f.settle();
    expect(f.focused()).toBe(first);
    f.press("right");
    await f.settle();
    expect(f.focused()).toBe(selected);
    const kept = f.node(selected);

    const moveRight = async () => {
      // A prepared Right makes the router look up and cache the neighbor.
      expect(f.press("right")).toMatchObject({ moved: true, focus: neighbor });
      await f.settle();
      expect(f.focused()).toBe(neighbor);
    };
    await moveRight();
    for (let refresh = 0; refresh < 4; refresh++) {
      f.press("left");
      await f.settle();
      expect(f.focused()).toBe(selected);
      const previous = f.node(neighbor);

      f.root.render(shelves([selected, ...rest.slice(1)]));
      await f.settle();
      expect(f.focused()).toBe(selected);
      expect(f.node(neighbor)).toBeUndefined();
      f.root.render(shelves(cards));
      await f.settle();
      expect(f.focused()).toBe(selected);
      expect(f.node(selected)).toBe(kept);
      expect(f.node(neighbor)).toBeDefined();
      expect(f.node(neighbor)).not.toBe(previous);
      await moveRight();
    }
  } finally {
    f.root.unmount();
    f.input.dispose();
    vi.useRealTimers();
  }
});

for (const timing of ["no key", "Right before the update", "Right after the update"]) {
  it.each(changes)(
    `keeps one card focused and accepts the next arrow when the selected card $change (${timing})`,
    async ({ next }) => {
      vi.useFakeTimers();
      const f = fixture();
      try {
        f.root.render(shelves(cards));
        await f.settle();
        expect(f.focused()).toBe(first);
        f.press("right");
        await f.settle();
        expect(f.focused()).toBe(selected);
        const original = f.node(selected);
        expect(f.node(cards.at(-1)!)).toBeUndefined();

        // Let the router see the key on either side of the commit. Deliver
        // its observations only after the update, in the same turn.
        if (timing === "Right before the update") f.press("right");
        f.root.render(shelves(next));
        if (timing === "Right after the update") f.press("right");
        await f.settle();

        const current = f.focused();
        if (next[0] === selected) {
          expect(f.node(selected)).toBe(original);
          if (timing === "no key") expect(current).toBe(selected);
        } else {
          expect(f.node(selected)).toBeUndefined();
        }
        const row = below.includes(current) ? below : next;
        const index = row.indexOf(current);
        expect(index).toBeGreaterThanOrEqual(0);
        const step = index === 0 ? 1 : -1;
        const neighbor = row[index + step];
        expect(f.node(neighbor)).toBeDefined();
        f.press(step === 1 ? "right" : "left");
        await f.settle();
        expect(f.focused()).toBe(neighbor);
      } finally {
        f.root.unmount();
        f.input.dispose();
        vi.useRealTimers();
      }
    },
  );
}
