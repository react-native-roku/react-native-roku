import { createElement as h, createRef } from "react";
import { expect, it, vi } from "vitest";
import { FlexLayoutTree } from "../layout/flexLayout";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import type { TVFocusScrollTarget } from "./nativeHostContext";
import { Pressable } from "./primitives";
import { FlatList } from "./flatList";
import { ScrollView, type ScrollViewHandle, type ScrollViewProps } from "./scrollView";

const textFor = (scene: RecordingSceneGraph) => ({
  prepare() {},
  font: () => scene.root,
  preparedFieldFont: () => scene.root,
  readRetainedFontLineHeight: () => 20,
  fontAsset: () => "pkg:/fonts/test.ttf",
  metrics: () => ({ lineHeight: 20, width: () => 0 }),
});
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
};

type Plan = (target: TVFocusScrollTarget) => number | undefined;
interface Plans {
  row?: Plan;
  page?: Plan;
  rowRef?: React.Ref<ScrollViewHandle>;
  rowProps?: Pick<
    ScrollViewProps,
    "snapToInterval" | "snapToAlignment" | "contentInset" | "scrollEnabled"
  >;
  onCardFocus?: ScrollViewProps["onFocus"];
}

/** A vertical page of three horizontal rows of six 100-point cards, in a 300 by 250 page. */
function Page({ row, page, rowRef, rowProps, onCardFocus }: Plans) {
  return h(
    ScrollView,
    {
      nativeID: "page",
      style: { width: 300, height: 250, flexGrow: 0 },
      tvFocusScrollPlan: page,
    },
    [0, 1, 2].map((r) =>
      h(
        ScrollView,
        {
          key: r,
          ref: r === 0 ? rowRef : undefined,
          nativeID: `row-${r}`,
          horizontal: true,
          style: { width: 300, height: 100, flexGrow: 0 },
          tvFocusScrollPlan: row,
          ...rowProps,
        },
        [0, 1, 2, 3, 4, 5].map((c) =>
          h(Pressable, {
            key: c,
            nativeID: `r${r}c${c}`,
            onFocus: onCardFocus,
            style: { width: 100, height: 100 },
          }),
        ),
      ),
    ),
  );
}

/** Places the focused card 50 points in from the start of the row, and a row at the page's top. */
const alignRow: Plan = (target) => Math.max(0, target.start - 50);
const alignPage: Plan = (target) => target.start;

async function routed(plans: Plans) {
  const input = new NativeInput();
  const keys = new RokuKeySession();
  const scene: RoutedSceneGraph = new RoutedSceneGraph((event) =>
    keys.handle(String(event.key), event.press === true, (e) => input.dispatch(e), routeOf(event)),
  );
  const root = createNativeRoot(scene, {
    input,
    text: textFor(scene),
    viewport: { width: 640, height: 360 },
  });
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  const layer = (id: string): RecordedSceneNode =>
    node(id).children.find((child) => child.type === "group")!;
  root.render(h(Page, plans));
  await settle(root);
  scene.router.setFocus(node("r0c0"));
  scene.router.flush();
  await settle(root);
  const table = () => {
    const entries: Record<string, { gain?: { node: string; fields: Record<string, unknown> }[] }> =
      {};
    for (const json of scene.published) {
      const message = JSON.parse(json);
      if (message.full) for (const id of Object.keys(entries)) delete entries[id];
      Object.assign(entries, message.nodes);
      for (const id of message.drop ?? []) delete entries[id];
    }
    return entries;
  };
  return {
    scene,
    input,
    root,
    node,
    layer,
    table,
    render: (next: Plans) => root.render(h(Page, next)),
    close() {
      root.unmount();
      input.dispose();
    },
  };
}
const translationOf = (
  entry: ReturnType<Awaited<ReturnType<typeof routed>>["table"]>[string],
  layerId: string,
) => entry.gain?.find((write) => write.node === layerId)?.fields.translation;

it("asks each plan with the target's extent in its own content, for a row and for the page around it", async () => {
  const calls: Array<TVFocusScrollTarget & { plan: string }> = [];
  const f = await routed({
    row: (target) => (calls.push({ ...target, plan: "row" }), alignRow(target)),
    page: (target) => (calls.push({ ...target, plan: "page" }), alignPage(target)),
  });
  try {
    expect(calls.length).toBeGreaterThan(0);
    const row = calls.find((call) => call.plan === "row" && call.start === 300);
    // Card 3 of a row of six 100-point cards in a 300-point row, not yet scrolled.
    expect(row).toMatchObject({
      horizontal: true,
      start: 300,
      size: 100,
      viewport: 300,
      content: 600,
      offset: 0,
    });
    // The page sees the same card at its row's place: row 1's cards start at 100.
    const page = calls.find((call) => call.plan === "page" && call.start === 100);
    expect(page).toMatchObject({
      horizontal: false,
      size: 100,
      viewport: 250,
      content: 300,
      offset: 0,
    });
    // The table gives the card's gain both translations.
    const entry = f.table()["r1c1"];
    expect(translationOf(entry, String(f.layer("row-1").fields.id))).toEqual([-50, 0]);
    expect(translationOf(entry, String(f.layer("page").fields.id))).toEqual([0, -100]);
  } finally {
    f.close();
  }
});

it("scrolls the row and the page on the render thread with the focus move, and JavaScript lands in the same place", async () => {
  const f = await routed({ row: alignRow, page: alignPage });
  try {
    const row = f.layer("row-0");
    expect(row.fields.translation).toEqual([0, 0]);
    f.scene.router.press("right");
    f.scene.router.press("right");
    f.scene.router.press("right");
    // Three moves on the device, none yet known to JavaScript.
    expect(f.input.focusedID).toBe("r0c0");
    expect(row.fields.translation).toEqual([-250, 0]);
    f.scene.router.flush();
    await settle(f.root);
    expect(f.input.focusedID).toBe("r0c3");
    // JavaScript applied the plan too, and its committed layout agrees.
    expect(row.fields.translation).toEqual([-250, 0]);
    // Moving down scrolls the page to the next row, and the row to its card.
    f.scene.router.press("down");
    // The page's plan puts row 1 at the top, 100 points down; the page can
    // scroll 50, which is where JavaScript leaves it.
    expect(f.layer("page").fields.translation).toEqual([0, -100]);
    f.scene.router.flush();
    await settle(f.root);
    expect(f.input.focusedID).toBe("r1c0");
    expect(f.layer("page").fields.translation).toEqual([0, -50]);
    expect(f.layer("row-1").fields.translation).toEqual([0, 0]);
  } finally {
    f.close();
  }
});

it("leaves the scroll to JavaScript when the plan answers undefined", async () => {
  const f = await routed({ row: () => undefined, page: () => undefined });
  try {
    const entry = f.table()["r0c1"];
    expect(entry?.gain?.some((write) => "translation" in write.fields) ?? false).toBe(false);
    f.scene.router.press("right");
    f.scene.router.press("right");
    f.scene.router.press("right");
    f.scene.router.flush();
    await settle(f.root);
    // The ordinary rule: the smallest move that shows the card.
    expect(f.layer("row-0").fields.translation).toEqual([-100, 0]);
  } finally {
    f.close();
  }
});

it("re-applies the scroll of the card that really has focus over a commit that began before JavaScript heard of it", async () => {
  const f = await routed({ row: alignRow, page: alignPage });
  try {
    f.scene.router.press("right");
    f.scene.router.press("right");
    f.scene.router.press("right");
    // JavaScript hears of the first move only (blur, focus, key) and renders it.
    f.scene.router.flush(3);
    await settle(f.root);
    expect(f.input.focusedID).toBe("r0c1");
    // React scrolled for card 1; the router puts card 3's scroll back on top.
    expect(f.layer("row-0").fields.translation).toEqual([-250, 0]);
    f.scene.router.flush();
    await settle(f.root);
    expect(f.input.focusedID).toBe("r0c3");
    expect(f.layer("row-0").fields.translation).toEqual([-250, 0]);
  } finally {
    f.close();
  }
});

it("applies an offset beyond the scrollable range natively and lets JavaScript limit it", async () => {
  const f = await routed({ row: () => 1000 });
  try {
    f.scene.router.press("right");
    expect(f.layer("row-0").fields.translation).toEqual([-1000, 0]);
    f.scene.operations.length = 0;
    f.scene.router.flush();
    await settle(f.root);
    // Six cards in a 300-point row scroll at most 300 points.
    expect(f.layer("row-0").fields.translation).toEqual([-300, 0]);
  } finally {
    f.close();
  }
});

it("scrolling to the offset the render thread already applied changes nothing on screen", async () => {
  const ref = createRef<ScrollViewHandle>();
  const f = await routed({ row: alignRow, page: alignPage, rowRef: ref });
  try {
    f.scene.router.press("right");
    f.scene.router.press("right");
    f.scene.router.flush();
    await settle(f.root);
    expect(f.layer("row-0").fields.translation).toEqual([-150, 0]);
    f.scene.operations.length = 0;
    ref.current!.scrollTo({ x: 150 });
    await settle(f.root);
    expect(f.scene.operations.filter((op) => op.field === "translation")).toEqual([]);
    // The tree is the one a fresh render scrolled to that offset has.
    const plain = new RecordingSceneGraph();
    const input = new NativeInput();
    const root = createNativeRoot(plain, {
      input,
      text: textFor(plain),
      viewport: { width: 640, height: 360 },
    });
    const fresh = createRef<ScrollViewHandle>();
    root.render(h(Page, { row: alignRow, page: alignPage, rowRef: fresh }));
    await settle(root);
    fresh.current!.scrollTo({ x: 150 });
    await settle(root);
    const translations = (scene: RecordingSceneGraph) =>
      [...scene.nodes.values()]
        .filter((entry) => typeof entry.fields.id === "string" && entry.fields.translation)
        .map((entry) => [entry.fields.id, entry.fields.translation])
        .filter(([id]) => /^r0c|^row-0|^page/.test(String(id)));
    expect(translations(f.scene)).toEqual(translations(plain));
    root.unmount();
    input.dispose();
  } finally {
    f.close();
  }
});

it("asks the plan once for a geometry however many commits and moves see it", async () => {
  let calls = 0;
  const row: Plan = (target) => (calls++, alignRow(target));
  const f = await routed({ row });
  try {
    const first = calls;
    // Eight cards at most are in reach, each asked about once for its row.
    expect(first).toBeLessThanOrEqual(64);
    f.render({ row });
    await settle(f.root);
    f.scene.router.press("right");
    f.scene.router.flush();
    await settle(f.root);
    // The next table's cards that were asked before are not asked again.
    expect(calls - first).toBeLessThanOrEqual(8);
  } finally {
    f.close();
  }
});

it("passes a FlatList's plan to its scroll view", async () => {
  const plan: Plan = (target) => Math.max(0, target.start - 50);
  const input = new NativeInput();
  const keys = new RokuKeySession();
  const scene: RoutedSceneGraph = new RoutedSceneGraph((event) =>
    keys.handle(String(event.key), event.press === true, (e) => input.dispatch(e), routeOf(event)),
  );
  const root = createNativeRoot(scene, {
    input,
    text: textFor(scene),
    viewport: { width: 640, height: 360 },
  });
  try {
    root.render(
      h(FlatList<number>, {
        nativeID: "list",
        horizontal: true,
        data: [0, 1, 2, 3, 4, 5],
        keyExtractor: (item: number) => String(item),
        style: { width: 300, height: 100, flexGrow: 0 },
        tvFocusScrollPlan: plan,
        renderItem: ({ item }: { item: number }) =>
          h(Pressable, { nativeID: `item-${item}`, style: { width: 100, height: 100 } }),
      }),
    );
    await settle(root);
    const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
    scene.router.setFocus(node("item-0"));
    scene.router.flush();
    await settle(root);
    const layer = node("list").children.find((child) => child.type === "group")!;
    scene.router.press("right");
    scene.router.press("right");
    expect(layer.fields.translation).toEqual([-150, 0]);
    scene.router.flush();
    await settle(root);
    expect(input.focusedID).toBe("item-2");
    expect(layer.fields.translation).toEqual([-150, 0]);
  } finally {
    root.unmount();
    input.dispose();
  }
});

it("reveals a shelf card on the render thread and keeps its physical offset when reversing direction", async () => {
  const f = await routed({});
  try {
    const row = f.layer("row-0");
    for (let i = 0; i < 4; i++) f.scene.router.press("right");
    expect(f.scene.router.physical?.fields.id).toBe("r0c4");
    expect(row.fields.translation).toEqual([-200, 0]);
    f.scene.router.press("left");
    expect(f.scene.router.physical?.fields.id).toBe("r0c3");
    expect(row.fields.translation).toEqual([-200, 0]);
    f.scene.router.flush();
    await settle(f.root);
    expect(f.input.focusedID).toBe("r0c3");
    expect(row.fields.translation).toEqual([-200, 0]);
  } finally {
    f.close();
  }
});

it("uses snap alignment and content insets on the remote and on the committed layout", async () => {
  const f = await routed({
    rowProps: { snapToInterval: 100, snapToAlignment: "center", contentInset: { left: 20 } },
  });
  try {
    f.scene.router.press("right");
    f.scene.router.press("right");
    expect(f.layer("row-0").fields.translation).toEqual([-90, 0]);
    f.scene.router.flush();
    await settle(f.root);
    expect(f.input.focusedID).toBe("r0c2");
    expect(f.layer("row-0").fields.translation).toEqual([-90, 0]);
    f.render({ rowProps: { snapToInterval: 100, snapToAlignment: "start" } });
    await settle(f.root);
    f.scene.router.press("right");
    expect(f.layer("row-0").fields.translation).toEqual([-300, 0]);
  } finally {
    f.close();
  }
});

it.each(["cancel", "stop", "imperative"] as const)(
  "lets a target %s the default reveal after its native move",
  async (kind) => {
    const ref = createRef<ScrollViewHandle>();
    const f = await routed({
      rowRef: ref,
      onCardFocus: (event) => {
        if (event.target.nativeID !== "r0c3") return;
        if (kind === "cancel") event.preventDefault();
        else if (kind === "stop") event.stopPropagation();
        else ref.current!.scrollTo({ x: 0 });
      },
    });
    const layout = vi.spyOn(FlexLayoutTree.prototype, "layout");
    try {
      for (let i = 0; i < 3; i++) f.scene.router.press("right");
      expect(f.layer("row-0").fields.translation).toEqual([-100, 0]);
      f.scene.router.flush();
      await settle(f.root);
      expect(f.input.focusedID).toBe("r0c3");
      expect(f.layer("row-0").fields.translation).toEqual([0, 0]);
      expect(layout).not.toHaveBeenCalled();
      f.scene.router.press("left");
      expect(f.scene.router.physical?.fields.id).toBe("r0c2");
      expect(f.layer("row-0").fields.translation).toEqual([0, 0]);
    } finally {
      layout.mockRestore();
      f.close();
    }
  },
);

it("applies the focused card's snap during a JavaScript-routed direction before its native observation", async () => {
  const app = await routed({ rowProps: { snapToInterval: 100, snapToAlignment: "center" } });
  try {
    app.scene.router.setFocus(app.node("r0c2"));
    app.scene.router.flush();
    await settle(app.root);
    expect(app.layer("row-0").fields.translation).toEqual([-100, 0]);
    // The native table can forward a direction to JS. The focus request reaches
    // the device immediately; its return observation can arrive a turn later.
    expect(app.input.dispatch({ key: "right", phase: "down" })).toBe(true);
    expect(app.scene.router.physical?.fields.id).toBe("r0c3");
    expect(app.layer("row-0").fields.translation).toEqual([-200, 0]);
    app.scene.router.flush();
    app.input.dispatch({ key: "right", phase: "up" });
    await settle(app.root);
    expect(app.layer("row-0").fields.translation).toEqual([-200, 0]);
  } finally {
    app.close();
  }
});

it("restores the previous snap when the device declines a JavaScript focus request", async () => {
  const app = await routed({ rowProps: { snapToInterval: 100, snapToAlignment: "center" } });
  try {
    const opener = app.node("r0c2");
    app.scene.router.setFocus(opener);
    app.scene.router.flush();
    await settle(app.root);
    const decline = vi.spyOn(app.scene.router, "setFocus").mockImplementation(() => {});
    app.input.dispatch({ key: "right", phase: "down" });
    app.input.dispatch({ key: "right", phase: "up" });
    expect(app.layer("row-0").fields.translation).toEqual([-200, 0]);
    expect(app.scene.router.physical).toBe(opener);
    await vi.waitFor(() => expect(app.layer("row-0").fields.translation).toEqual([-100, 0]));
    expect(app.input.focusedID).toBe("r0c2");
    decline.mockRestore();
  } finally {
    app.close();
  }
});

it.each(["cancel", "stop", "imperative"])(
  "lets a card %s its early JavaScript-routed snap on the focus observation",
  async (kind) => {
    const ref = createRef<ScrollViewHandle>();
    const app = await routed({
      rowRef: ref,
      rowProps: { snapToInterval: 100, snapToAlignment: "center" },
      onCardFocus: (event) => {
        if (event.target.nativeID !== "r0c3") return;
        if (kind === "cancel") event.preventDefault();
        else if (kind === "stop") event.stopPropagation();
        else ref.current!.scrollTo({ x: 100 });
      },
    });
    try {
      app.scene.router.setFocus(app.node("r0c2"));
      app.scene.router.flush();
      await settle(app.root);
      app.input.dispatch({ key: "right", phase: "down" });
      expect(app.layer("row-0").fields.translation).toEqual([-200, 0]);
      app.scene.router.flush();
      app.input.dispatch({ key: "right", phase: "up" });
      await settle(app.root);
      expect(app.input.focusedID).toBe("r0c3");
      await vi.waitFor(() => expect(app.layer("row-0").fields.translation).toEqual([-100, 0]));
    } finally {
      app.close();
    }
  },
);

it.each([false, true])(
  "respects custom placement at a plain ScrollView edge (focus handler: %s)",
  async (custom) => {
    const ref = createRef<ScrollViewHandle>();
    const app = await routed({
      rowRef: ref,
      onCardFocus: custom
        ? (event) => {
            if (event.target.nativeID === "r0c0") ref.current?.scrollTo({ x: 30 });
          }
        : undefined,
    });
    try {
      app.scene.router.setFocus(app.node("r0c1"));
      app.scene.router.flush();
      await settle(app.root);
      ref.current!.scrollTo({ x: 100 });
      await settle(app.root);
      expect(app.layer("row-0").fields.translation).toEqual([-100, 0]);
      expect(app.input.dispatch({ key: "left", phase: "down" })).toBe(true);
      expect(app.scene.router.physical?.fields.id).toBe("r0c0");
      expect(app.layer("row-0").fields.translation).toEqual(custom ? [-100, 0] : [0, 0]);
      app.scene.router.flush();
      app.input.dispatch({ key: "left", phase: "up" });
      await settle(app.root);
      expect(app.layer("row-0").fields.translation).toEqual(custom ? [-30, 0] : [0, 0]);
    } finally {
      app.close();
    }
  },
);
