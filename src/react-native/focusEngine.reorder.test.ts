import { readFileSync } from "node:fs";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList } from "./flatList";
import { NativeInput } from "./NativeInput";
import { Pressable, View } from "./primitives";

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

function fixture(input: NativeInput, cacheNativeNodes: boolean, retainFields = false) {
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
  const metrics = retainFields
    ? { ...text, preparedFieldFont: () => scene.root, readRetainedFontLineHeight: () => 20 }
    : text;
  const root = createNativeRoot(scene, { input, viewport, text: metrics });
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  function press(key: string, keyFirst = false) {
    const event = scene.router.press(key, true, keyFirst);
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
      .filter(({ fields }) => /^tile-/i.test(String(fields.id)) && fields.opacity === 1)
      .map(({ fields }) => fields.id);
    expect(lit).toEqual([id]);
    return id;
  }
  return { root, scene, node, press, settle, focused, router: scene.router };
}

afterEach(() => {
  vi.useRealTimers();
});

async function withFixture(
  cacheNativeNodes: boolean,
  check: (f: ReturnType<typeof fixture>) => Promise<void>,
  retainFields = false,
) {
  vi.useFakeTimers();
  const input = new NativeInput();
  try {
    const f = fixture(input, cacheNativeNodes, retainFields);
    try {
      await check(f);
    } finally {
      f.root.unmount();
    }
  } finally {
    input.dispose();
  }
}

function withSecondCardFocused(
  cacheNativeNodes: boolean,
  check: (f: ReturnType<typeof fixture>) => Promise<void>,
) {
  return withFixture(cacheNativeNodes, async (f) => {
    f.root.render(shelves(cards));
    await f.settle();
    expect(f.focused()).toBe(first);
    f.press("right");
    await f.settle();
    expect(f.focused()).toBe(selected);
    await check(f);
  });
}

function cardStyle(id: string, focused: boolean) {
  return {
    position: "absolute" as const,
    left: cards.indexOf(id) * 100,
    top: 0,
    width: 80,
    height: 80,
    opacity: focused ? 1 : 0.5,
  };
}

for (const cached of [false, true]) {
  it(`follows the ID when two mounted cards trade places and IDs (cache ${cached})`, () =>
    withFixture(cached, async (f) => {
      const other = rest[0];
      const picked: string[] = [];
      const render = (ids: string[]) =>
        f.root.render(
          ids.map((id, slot) =>
            h(Pressable, {
              key: slot,
              nativeID: id,
              onPress: () => picked.push(id),
              style: ({ focused }: { focused: boolean }) => cardStyle(id, focused),
            }),
          ),
        );
      render([first, selected, other]);
      await f.settle();
      expect(f.focused()).toBe(first);
      expect(f.press("right")).toMatchObject({ moved: true, focus: selected });
      await f.settle();
      expect(f.focused()).toBe(selected);
      const original = f.node(selected)!;
      f.press("left");
      await f.settle();
      expect(f.focused()).toBe(first);

      // Geometry by ID stays constant. Both old handles remain attached.
      render([first, other, selected]);
      await f.settle();
      expect(f.focused()).toBe(first);
      expect(f.node(other)).toBe(original);
      expect(original.fields.id).toBe(other);
      const target = f.node(selected)!;
      expect(target.id).not.toBe(original.id);
      expect(f.press("right")).toMatchObject({ moved: true, focus: selected });
      expect.soft(f.router.physical?.id).toBe(target.id);
      expect.soft(f.router.physical?.fields.id).toBe(selected);
      expect.soft(target.fields.opacity, "gain before focus reports").toBe(1);
      expect.soft(original.fields.opacity, "previous handle").toBe(0.5);
      await f.settle();
      f.press("OK");
      await f.settle();
      expect.soft(picked).toEqual([selected]);
      expect(f.focused()).toBe(selected);
    }));
}

it("forgets a replaced focus ring without dropping the surviving card", () =>
  withFixture(
    true,
    async (f) => {
      const render = (ringKey: string) =>
        f.root.render(
          h(
            View,
            { style: viewport },
            [first, selected].map((id) =>
              h(Pressable, {
                key: id,
                nativeID: id,
                tvFocusPresentation: {
                  presence: { nativeID: `ring-${id}`, opacity: { focused: 1, resting: 0 } },
                },
                style: cardStyle(id, true),
                children: ({ focused }: { focused: boolean }) =>
                  h(View, {
                    key: ringKey,
                    nativeID: `ring-${id}`,
                    style: { width: 80, height: 80, opacity: focused ? 1 : 0 },
                  }),
              }),
            ),
          ),
        );
      render("old");
      await f.settle();
      const card = f.node(selected)!;
      const old = f.node(`ring-${selected}`)!;
      f.scene.published.length = 0;
      f.press("right");
      expect(old.fields.opacity).toBe(1);
      await f.settle();
      expect(old.fields.opacity).toBe(1);
      f.press("left");
      await f.settle();
      const resets = () => f.scene.published.filter((message) => JSON.parse(message).resetCache);
      expect(resets()).toHaveLength(0);
      render("new");
      await f.settle();
      expect(f.node(selected)).toBe(card);
      const ring = f.node(`ring-${selected}`)!;
      expect(ring.id).not.toBe(old.id);
      expect(ring.fields.opacity).toBe(0);
      expect(f.press("right")).toMatchObject({ moved: true, focus: selected });
      expect(ring.fields.opacity).toBe(1);
      expect(resets()).toHaveLength(1);
      await f.settle();
      expect(f.router.physical).toBe(card);
    },
    true,
  ));

const restingColor = "0x1C2A38FF";
const focusedColor = "0x87CEFAFF";
function paintedCard(id: string, key: number | string, position = id) {
  return h(Pressable, {
    key,
    nativeID: id,
    tvFocusPresentation: { restingColor, focusedColor },
    style: ({ focused }: { focused: boolean }) => ({
      ...cardStyle(position, focused),
      backgroundColor: focused ? focusedColor : restingColor,
    }),
  });
}

it.each([false, true])(
  "highlights the new neighbor's background when mounted cards exchange IDs (cache %s)",
  (cached) =>
    withFixture(cached, async (f) => {
      const other = rest[0];
      const render = (ids: string[]) => {
        f.root.render(ids.map((id, slot) => paintedCard(id, slot)));
      };
      const color = (id: string) => f.node(id)!.children[0].fields.color;
      render([first, selected, other]);
      await f.settle();
      expect(f.focused()).toBe(first);
      const original = f.node(selected);
      expect(f.press("right")).toMatchObject({ moved: true, focus: selected });
      expect(color(selected)).toBe(focusedColor);
      await f.settle();
      f.press("left");
      await f.settle();
      expect(f.focused()).toBe(first);

      // Even an uncached lookup can find a paint name on the wrong card.
      render([first, other, selected]);
      await f.settle();
      expect(f.node(other)).toBe(original);
      expect(f.press("right")).toMatchObject({ moved: true, focus: selected });
      expect(f.router.physical).toBe(f.node(selected));
      expect.soft(color(selected), "before reports").toBe(focusedColor);
      expect.soft(color(other), "before reports").toBe(restingColor);
      await f.settle();
      expect(f.focused()).toBe(selected);
      expect(color(selected)).toBe(focusedColor);
      expect(color(other)).toBe(restingColor);
    }),
);

// A prepared move looks up both the focus target and its background.
// Only the target has its own entry in the next focus table's drop list.
const nextTurn = setImmediate;
for (const cached of [false, true]) {
  it(
    `releases removed backgrounds across 40 neighbor replacements (cache ${cached})`,
    () =>
      withFixture(cached, async (f) => {
        setFlagsFromString("--expose_gc");
        const collect: () => void = runInNewContext("gc");
        const backgrounds: WeakRef<object>[] = [];
        const retained = async () => {
          let count = 0;
          for (let attempt = 0; attempt < 4; attempt++) {
            await new Promise<void>((resolve) => nextTurn(resolve));
            collect();
            count = backgrounds.filter((ref) => ref.deref()).length;
            if (!count) break;
          }
          return count;
        };
        const render = async (id?: string) => {
          f.root.render([paintedCard(first, first), id ? paintedCard(id, id, selected) : null]);
          await f.settle();
          expect(f.focused()).toBe(first);
        };
        await render();
        const samples = [];
        for (let lap = 1; lap <= 40; lap++) {
          const id = `tile-next-${lap}`;
          const paint = `${id}#paint`;
          await render(id);
          expect(f.node(paint)?.fields.color).toBe(restingColor);
          expect(f.press("right")).toMatchObject({ moved: true, focus: id });
          expect(f.node(paint)?.fields.color).toBe(focusedColor);
          backgrounds.push(new WeakRef(f.node(paint)!));
          await f.settle();
          expect(f.focused()).toBe(id);
          f.press("left");
          await f.settle();
          expect(f.focused()).toBe(first);
          await render();
          expect(f.node(paint)).toBeUndefined();
          expect(f.router.nodes?.has(id)).toBe(false);
          // Discard test history without dropping any undelivered reports.
          expect(f.router.outbox).toHaveLength(0);
          f.scene.operations.length = f.scene.published.length = 0;
          f.router.tables.length = f.router.keyEvents.length = 0;
          if (lap === 10 || lap === 40) samples.push(await retained());
        }
        f.root.unmount();
        // Removing the focused anchor queues its final loss observation.
        f.router.flush();
        await vi.advanceTimersByTimeAsync(1);
        expect(vi.getTimerCount()).toBe(0);
        expect(f.router.physical).toBeUndefined();
        expect(f.scene.listenerCount).toBe(0);
        expect(f.scene.nodes.size).toBe(1);
        expect(f.router.nodes?.size).toBe(0);
        const afterReset = await retained();
        console.info("Removed focus backgrounds", { cached, samples, afterReset });
        expect(afterReset).toBe(0);
        expect(samples[1], "removed backgrounds at lap 40 compared with lap 10").toBe(samples[0]);
      }),
    30_000,
  );
}

it.each([false, true])(
  "targets the replacement when one commit reuses a neighbor's nativeID (cache %s)",
  (cacheNativeNodes) =>
    withSecondCardFocused(cacheNativeNodes, async (f) => {
      const neighbor = rest[0];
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
      expect.soft(f.router.physical?.id, "before focus reports").toBe(replacement.id);
      await f.settle();
      expect.soft(f.router.physical?.id, "after focus reports").toBe(replacement.id);
      expect(f.focused()).toBe(neighbor);
    }),
);

it("keeps the prepared neighbor after only the case of its ID changes", () =>
  withSecondCardFocused(false, async (f) => {
    const old = rest[0];
    const next = old.toUpperCase();
    expect(f.router.nodes?.get(selected)?.dirs[3]).toBe(old);
    f.root.render(shelves([first, selected, next, ...rest.slice(1)]));
    await f.settle();
    expect(f.focused()).toBe(selected);
    expect(f.router.nodes?.get(selected)?.dirs[3]).toBe(next);

    // Replay the actual publications in the order the native router's source
    // applies them. Its associative array treats both spellings as the same key.
    const source = readFileSync(
      new URL("../../native/components/RNRFocusRouter.brs", import.meta.url),
      "utf8",
    );
    const adds = source.indexOf("for each id in table.nodes");
    const drops = source.indexOf("for each id in table.drop");
    const routes = source.indexOf("for each id in table.routes");
    const repair = source.indexOf("if table.seq < m.sequence");
    expect(Math.min(adds, drops)).toBeGreaterThan(0);
    expect(routes).toBeGreaterThan(Math.max(adds, drops));
    expect(routes).toBeLessThan(repair);
    type Entry = (typeof f.router.tables)[number]["nodes"][string];
    const entries = new Map<string, Entry>();
    for (const table of f.router.tables) {
      if (table.full) entries.clear();
      const add = () => {
        for (const [id, entry] of Object.entries(table.nodes)) entries.set(id.toLowerCase(), entry);
      };
      const drop = () => {
        for (const id of table.drop ?? []) entries.delete(id.toLowerCase());
      };
      for (const apply of adds < drops ? [add, drop] : [drop, add]) apply();
      for (const [id, dirs] of Object.entries(table.routes ?? {})) {
        const entry = entries.get(id.toLowerCase());
        if (entry) entries.set(id.toLowerCase(), { ...entry, dirs });
      }
    }
    const expected = f.router.nodes?.get(next);
    expect(expected?.dirs[3]).toBe(rest[1]);
    expect.soft(entries.get(next.toLowerCase())).toEqual(expected);
    expect(f.press("right")).toMatchObject({ moved: true, focus: next });
    await f.settle();
    expect(f.focused()).toBe(next);
    expect(f.press("right")).toMatchObject({ moved: true, focus: rest[1] });
    await f.settle();
    expect(f.focused()).toBe(rest[1]);
  }));

it("routes to a remounted neighbor after repeated refreshes move the selection", () =>
  withSecondCardFocused(true, async (f) => {
    const neighbor = rest[0];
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
  }));

for (const { timing, press, keyFirst } of [
  { timing: "no key", press: "none" },
  { timing: "Right before the update", press: "before", keyFirst: false },
  {
    timing: "Right before the update with the key reported first",
    press: "before",
    keyFirst: true,
  },
  { timing: "Right after the update", press: "after" },
]) {
  it.each(changes)(
    `keeps one card focused and accepts the next arrow when the selected card $change (${timing})`,
    ({ next }) =>
      withSecondCardFocused(false, async (f) => {
        const original = f.node(selected);
        expect(f.node(cards.at(-1)!)).toBeUndefined();

        // Let the router see the key on either side of the commit. Deliver
        // its observations only after the update, in the same turn.
        if (press === "before") {
          // Only a prepared move generates observations to reorder. Its
          // destination can disappear before either report reaches JS.
          const event = f.press("right", keyFirst);
          expect(event).toMatchObject({ moved: true, focus: rest[0] });
        }
        f.root.render(shelves(next));
        if (press === "after") f.press("right");
        await f.settle();

        const current = f.focused();
        if (next[0] === selected) {
          expect(f.node(selected)).toBe(original);
          if (press === "none") expect(current).toBe(selected);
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
      }),
  );
}

it.each([
  { forward: "right", back: "left" },
  { forward: "down", back: "up" },
])("keeps cached targets when an unnamed leaf changes on $forward and $back", ({ forward, back }) =>
  withFixture(true, async (f) => {
    const render = (key: number) =>
      f.root.render(
        h(
          View,
          { style: viewport },
          h("poster", { key, layout: { style: { width: 4, height: 4 } } }),
          ...[first, selected].map((id) =>
            h(Pressable, {
              key: id,
              nativeID: id,
              style: ({ focused }: { focused: boolean }) => ({
                ...cardStyle(id, focused),
                ...(forward === "down" ? { left: 0, top: id === first ? 0 : 100 } : {}),
              }),
            }),
          ),
        ),
      );
    render(0);
    await f.settle();
    const router = f.router;
    f.scene.published.length = 0;
    for (let index = 1; index <= 12; index++) {
      const next = index % 2 ? selected : first;
      expect(f.press(index % 2 ? forward : back)).toMatchObject({ moved: true, focus: next });
      await f.settle();
      render(index);
      await f.settle();
      expect(f.focused()).toBe(next);
    }
    expect(f.scene.published.filter((json) => JSON.parse(json).resetCache)).toHaveLength(0);
    // Repeated targets hit the cache. Paint can reuse those handles too.
    expect(router.cacheHits).toBeGreaterThanOrEqual(10);
    expect(router.cacheMisses).toBe(2);
  }),
);
