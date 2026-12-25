import { createElement as h, createRef } from "react";
import { expect, it, vi } from "vitest";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle } from "./flatList";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) };
const button = (id: string, height: number) =>
  h(Pressable, { key: id, nativeID: id, style: { width: 80, height } });

/** A menu beside a long list that starts halfway down the screen, on a scene whose render thread moves focus itself.
 * The app aligns the focused row at the top a frame after it hears of focus. */
function menuBesideList(
  rows: number,
  row: (index: number) => ReturnType<typeof h>,
  props: object = {},
  height = 60,
  below?: ReturnType<typeof h>,
) {
  vi.useFakeTimers();
  const input = new NativeInput();
  const list = createRef<FlatListHandle>();
  const keys = new RokuKeySession();
  const scene: RoutedSceneGraph = new RoutedSceneGraph((event) => {
    keys.handle(String(event.key), event.press === true, (i) => input.dispatch(i), routeOf(event));
  });
  const root = createNativeRoot(scene, { input, text, viewport: { width: 640, height: 360 } });
  root.render(
    h(
      View,
      { style: { width: 640, height: 360, flexDirection: "row" } },
      h(
        View,
        { style: { width: 100, height: 360 } },
        ...["menu-a", "menu-b", "menu-c", "menu-d"].map((id) => button(id, 90)),
      ),
      h(FlatList<number>, {
        ref: list,
        onFocusCapture(event: { preventDefault(): void; target: { nativeID?: string } }) {
          event.preventDefault();
          const index = Number(event.target.nativeID?.slice(4));
          if (Number.isNaN(index)) return;
          setTimeout(
            () => list.current?.scrollToOffset({ offset: height * index, animated: false }),
            16,
          );
        },
        style: { width: 540, height: below ? 100 : 180, marginTop: 180 },
        data: Array.from({ length: rows }, (_, index) => index),
        keyExtractor: String,
        getItemLayout: (_: unknown, index: number) => ({
          length: height,
          offset: height * index,
          index,
        }),
        renderItem: ({ item }) => h(View, { style: { height } }, row(item)),
        windowSize: 3,
        maxToRenderPerBatch: 1,
        ...props,
      }),
      below && h(View, { style: { position: "absolute", left: 100, top: 300 } }, below),
    ),
  );
  const pass = async (ms: number) => {
    for (let at = 0; at < ms; at += 10) {
      await vi.advanceTimersByTimeAsync(10);
      scene.router.flush();
      root.flush();
    }
  };
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  return {
    pass,
    node,
    focused: () => input.focusedID,
    async focus(id: string) {
      scene.router.setFocus(node(id)!);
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

it.each([
  { key: "up", kind: "a list", props: {} },
  { key: "down", kind: "a list", props: {} },
  {
    key: "up",
    kind: "a list whose rows do not fill its width",
    props: { contentContainerStyle: { alignItems: "flex-start" } },
  },
  {
    key: "down",
    kind: "a list with a focusable footer",
    props: { ListFooterComponent: () => button("footer", 50) },
  },
  {
    key: "up",
    kind: "a list with a focusable header",
    props: { ListHeaderComponent: () => button("header", 50) },
  },
])("keeps quick $key presses in $kind that is still mounting rows", async ({ key, props }) => {
  const screen = menuBesideList(30, (index) => button(`row-${index}`, 50), props);
  const step = key === "up" ? -1 : 1;
  try {
    await screen.pass(1000);
    await screen.focus("row-0");
    let at = 0;
    if (key === "up") {
      for (; at < 24; at++) await screen.press("down", 700);
      expect(screen.focused()).toBe("row-24");
    }
    // JavaScript hears of each run of presses only after the last of them, as
    // when it is still busy mounting the rows of the previous one.
    const seen: (string | null | undefined)[] = [];
    for (let run = 0; run < 4; run++) {
      for (let press = 0; press < 5; press++) await screen.press(key, 0);
      await screen.pass(20);
      seen.push(screen.focused());
    }
    expect(seen.filter((id) => !id?.startsWith("row-"))).toEqual([]);
    const reached = Number(seen.at(-1)!.slice(4));
    expect((reached - at) * step).toBeGreaterThanOrEqual(4);
    // The next press works again once the rows are there.
    await screen.pass(1000);
    await screen.press(key, 700);
    expect(screen.focused()).toBe(`row-${reached + step}`);
  } finally {
    screen.close();
  }
});

it("lets focus leave a settled list whose unmounted items it does not want", async () => {
  // Only the last row has a control, far below the first mounted one.
  const screen = menuBesideList(30, (index) =>
    index === 0 || index === 29 ? button(`row-${index}`, 50) : h(Text, null, `Line ${index}`),
  );
  try {
    await screen.pass(1000);
    await screen.focus("menu-c");
    expect(screen.focused()).toBe("menu-c");
    await screen.focus("row-0");
    await screen.press("down", 1000);
    // Nothing below is mounted that can take focus, and the list is complete for
    // this position, so the menu item below is the nearest control again.
    expect(screen.focused()).toBe("menu-d");
  } finally {
    screen.close();
  }
});

it("leaves a fully mounted list at once when its row heights are fractions", async () => {
  // The offsets of seventeen rows of 20.1 add up to a hair less than their total.
  const screen = menuBesideList(
    17,
    (index) => button(`row-${index}`, 15),
    { windowSize: 21, maxToRenderPerBatch: 17 },
    20.1,
    button("below", 40),
  );
  try {
    await screen.pass(1000);
    await screen.focus("row-16");
    await screen.press("up", 20);
    await screen.press("down", 20);
    expect(screen.focused()).toBe("row-16");
    await screen.press("down", 20);
    expect(screen.focused()).toBe("below");
  } finally {
    screen.close();
  }
});
