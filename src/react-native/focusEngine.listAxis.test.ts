import { createElement as h, createRef } from "react";
import { expect, it, vi } from "vitest";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle } from "./flatList";
import { InteractionManager } from "./interactionManager";
import { NativeInput } from "./NativeInput";
import { Pressable, View } from "./primitives";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) };
const button = (id: string, width: number, height: number) =>
  h(Pressable, { key: id, nativeID: id, style: { width, height } });

/** A scene whose render thread moves focus itself, and every move it made. */
function screen(tree: ReturnType<typeof h>) {
  vi.useFakeTimers();
  const input = new NativeInput();
  const keys = new RokuKeySession();
  const scene: RoutedSceneGraph = new RoutedSceneGraph((event) => {
    keys.handle(String(event.key), event.press === true, (i) => input.dispatch(i), routeOf(event));
  });
  const moves: string[] = [];
  let physical = scene.router.physical;
  Object.defineProperty(scene.router, "physical", {
    get: () => physical,
    set(next: typeof physical) {
      if (physical && next && next !== physical)
        moves.push(`${String(physical.fields.id)} > ${String(next.fields.id)}`);
      physical = next;
    },
  });
  const root = createNativeRoot(scene, { input, text, viewport: { width: 640, height: 360 } });
  root.render(tree);
  const pass = async (ms: number) => {
    for (let at = 0; at < ms; at += 10) {
      await vi.advanceTimersByTimeAsync(10);
      scene.router.flush();
      root.flush();
    }
  };
  return {
    moves,
    pass,
    focused: () => input.focusedID,
    async focus(id: string) {
      scene.router.setFocus([...scene.nodes.values()].find((node) => node.fields.id === id));
      scene.router.flush();
      await pass(1000);
    },
    /** One press, and the time until the next. */
    async press(key: string, ms: number) {
      scene.router.press(key, true);
      scene.router.press(key, false);
      await pass(ms);
    },
    close() {
      root.unmount();
      input.dispose();
      vi.useRealTimers();
    },
  };
}

const count = 24;
/** A side menu, and a shelf of cards that scrolls under it. */
function menuBesideShelf(appScrolls: boolean) {
  const list = createRef<FlatListHandle>();
  return h(
    View,
    { style: { width: 640, height: 360, flexDirection: "row" } },
    h(
      View,
      { style: { width: 100, height: 360 } },
      ...["menu-a", "menu-b", "menu-c", "menu-d"].map((id) => button(id, 80, 90)),
    ),
    h(FlatList<number>, {
      ref: list,
      horizontal: true,
      ...(appScrolls && {
        onFocusCapture(event: { preventDefault(): void; target: { nativeID?: string } }) {
          event.preventDefault();
          const offset = 100 * Number(event.target.nativeID?.slice(5));
          setTimeout(() => list.current?.scrollToOffset({ offset, animated: false }), 16);
        },
      }),
      style: { width: 540, height: 100, marginTop: 100 },
      data: Array.from({ length: count }, (_, index) => index),
      keyExtractor: String,
      getItemLayout: (_: unknown, index: number) => ({ length: 100, offset: 100 * index, index }),
      renderItem: ({ item }) => h(View, { style: { width: 100 } }, button(`card-${item}`, 90, 70)),
      windowSize: 3,
      maxToRenderPerBatch: 1,
    }),
  );
}

// The menu is nearer than a card that is scrolled out, and lies to the right of
// a focused card that the render thread left behind the screen's edge.
it.each([
  { by: "the renderer", appScrolls: false },
  { by: "the app", appScrolls: true },
])("keeps quick presses along a shelf scrolled by $by out of the menu", async ({ appScrolls }) => {
  let state = 1;
  const random = (limit: number) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor((state / 0x7fffffff) * limit);
  };
  const shelf = screen(menuBesideShelf(appScrolls));
  try {
    await shelf.pass(1000);
    await shelf.focus("card-0");
    let key = "right";
    for (let press = 0; press < 240; press++) {
      if (random(8) === 0) key = key === "right" ? "left" : "right";
      await shelf.press(key, [0, 0, 0, 10, 20, 50, 130, 400, 1100][random(9)]);
      if (shelf.focused()?.startsWith("menu")) await shelf.focus("card-0");
    }
    const left = shelf.moves.filter((move) => /^card-\d+ > menu/.test(move));
    expect(left.filter((move) => !/^card-(0|23) /.test(move))).toEqual([]);
  } finally {
    shelf.close();
  }
});

it("goes on to a mounted row that lies past a control below the list, and leaves after the last", async () => {
  // The app never releases this handle, so the list never mounts its other rows.
  const handle = InteractionManager.createInteractionHandle();
  const page = screen(
    h(
      View,
      { style: { width: 640, height: 360 } },
      h(FlatList<number>, {
        onFocusCapture: (event: { preventDefault(): void }) => event.preventDefault(),
        style: { width: 540, height: 200 },
        data: Array.from({ length: count }, (_, index) => index),
        keyExtractor: String,
        getItemLayout: (_: unknown, index: number) => ({ length: 90, offset: 90 * index, index }),
        renderItem: ({ item }) => h(View, { style: { height: 90 } }, button(`row-${item}`, 90, 70)),
      }),
      button("near", 90, 60),
      h(View, { style: { position: "absolute", top: 700 } }, button("below", 90, 60)),
    ),
  );
  try {
    await page.pass(1000);
    await page.focus("row-0");
    for (let row = 1; row < 6; row++) {
      await page.press("down", 700);
      expect(page.focused()).toBe(`row-${row}`);
    }
    // The list still wants more rows, so focus waits, but not for good.
    await page.press("down", 700);
    expect(page.focused()).toBe("row-5");
    await page.pass(5000);
    await page.press("down", 700);
    expect(page.focused()).toBe("below");
  } finally {
    InteractionManager.clearInteractionHandle(handle);
    page.close();
  }
});
