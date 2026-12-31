import { createElement as h, createRef, Fragment, type ReactNode } from "react";
import { expect, it } from "vitest";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Pressable, View } from "./primitives";
import { focusEngineStats } from "./root/focusEngine";
import { TVFocusGuideView } from "./tvFocusGuide";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) };
const tile = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) =>
  h(Pressable, {
    key: id,
    nativeID: id,
    style: { position: "absolute", left: x, top: y, width: 40, height: 40 },
    ...extra,
  });
const grid = (rows: number, columns: number) =>
  Array.from({ length: rows * columns }, (_, index) =>
    tile(
      `t${Math.floor(index / columns)}${index % columns}`,
      (index % columns) * 60,
      Math.floor(index / columns) * 60,
    ),
  );
const directions = ["up", "down", "left", "right"] as const;

type Table = {
  gen: number;
  seq: number;
  ack: number;
  focus: string;
  full?: boolean;
  nodes: Record<string, { dirs: string[] }>;
  drop?: string[];
};

/** A root on a scene with a focus router, and the same tree on a scene without one. */
function fixture() {
  const input = new NativeInput();
  const keys = new RokuKeySession();
  const focused: string[] = [];
  const scene: RoutedSceneGraph = new RoutedSceneGraph((event) => {
    keys.handle(
      String(event.key),
      event.press === true,
      (intent) => input.dispatch(intent),
      routeOf(event),
    );
  });
  const root = createNativeRoot(scene, { input, text, viewport: { width: 640, height: 360 } });
  const settle = async () => {
    for (let index = 0; index < 4; index++) {
      await root.whenCommitted();
      root.flush();
      // The table follows a timer turn after the commit.
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  };
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  let host: NativeHostContextValue | undefined;
  const Probe = () => {
    host = useNativeHost();
    return null;
  };
  const fixtureApi = {
    get host() {
      return host!;
    },
    scene,
    input,
    root,
    settle,
    node,
    focused,
    async render(children: ReactNode) {
      root.render(h(View, { style: { width: 640, height: 360 } }, h(Probe), children));
      await settle();
    },
    /** The device gives `id` focus (as a gainFocus or the user would) and JavaScript hears of it. */
    async focus(id: string) {
      scene.router.setFocus(node(id));
      scene.router.flush();
      await settle();
    },
    /** A key press reaches the router; returns its report. */
    async press(key: string, options: { keyFirst?: boolean; deliver?: boolean } = {}) {
      const event = scene.router.press(key, true, options.keyFirst);
      if (options.deliver !== false) {
        scene.router.flush();
        await settle();
      }
      return event;
    },
    /** The latest table the router holds, merged from the deltas. */
    table() {
      const nodes = new Map<string, readonly string[]>();
      for (const [id, entry] of scene.router.nodes ?? []) nodes.set(id, entry.dirs);
      const last = scene.published.length
        ? (JSON.parse(scene.published.at(-1)!) as Table)
        : undefined;
      return { nodes, last };
    },
    close() {
      root.unmount();
      input.dispose();
    },
  };
  return fixtureApi;
}

/** What a key does today, without a router: the card JavaScript asks Roku to focus. */
async function oracle(children: ReactNode, from: string, direction: string) {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 640, height: 360 } });
  root.render(h(View, { style: { width: 640, height: 360 } }, children));
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
  }
  input.observeFocus(from, true);
  await root.whenCommitted();
  scene.operations.length = 0;
  input.dispatch({ key: direction as "up", phase: "down" });
  const requested = scene.operations
    .filter((op) => op.field === "gainFocus" && op.value === true)
    .map((op) => scene.nodes.get(op.node)!.fields.id);
  root.unmount();
  input.dispose();
  return requested[0] as string | undefined;
}

it("publishes a matching routed move before the deferred table pass", async () => {
  const f = fixture();
  try {
    await f.render(grid(2, 3));
    await f.focus("t00");
    await f.press("right", { deliver: false });
    f.scene.router.flush();
    const { last } = f.table();
    expect(last).toMatchObject({ focus: "t01", seq: 1, prepared: true });
    await f.settle();
    expect(f.table().last).toEqual(last);
  } finally {
    f.close();
  }
});

it("prepares every directional target the key rules would choose", async () => {
  const f = fixture();
  const children = grid(3, 4);
  try {
    await f.render(children);
    await f.focus("t11");
    const { nodes } = f.table();
    expect([...nodes.keys()].sort()).toEqual(
      Array.from({ length: 12 }, (_, i) => `t${Math.floor(i / 4)}${i % 4}`).sort(),
    );
    for (const [id, dirs] of nodes)
      for (const [index, direction] of directions.entries())
        expect(dirs[index], `${id} ${direction}`).toBe(
          (await oracle(children, id, direction)) ?? "",
        );
  } finally {
    f.close();
  }
});

it("moves focus on the render thread and lets JavaScript follow without moving it again", async () => {
  const f = fixture();
  const seen: string[] = [];
  try {
    await f.render(
      grid(2, 3).map((tileElement, index) =>
        h(Pressable, {
          ...(tileElement.props as object),
          key: index,
          onFocus: () => seen.push(`focus ${(tileElement.props as { nativeID: string }).nativeID}`),
          onBlur: () => seen.push(`blur ${(tileElement.props as { nativeID: string }).nativeID}`),
        }),
      ),
    );
    await f.focus("t00");
    seen.length = 0;
    f.scene.operations.length = 0;
    const event = await f.press("right", { deliver: false });
    // The device already moved; JavaScript has not heard yet.
    expect(f.scene.router.physical).toBe(f.node("t01"));
    expect(f.input.focusedID).toBe("t00");
    expect(event).toMatchObject({ moved: true, focus: "t01", from: "t00", sequence: 1 });
    f.scene.router.flush();
    await f.settle();
    expect(f.input.focusedID).toBe("t01");
    expect(seen).toEqual(["blur t00", "focus t01"]);
    // JavaScript sent no focus request of its own.
    expect(f.scene.operations.filter((op) => op.field === "gainFocus")).toEqual([]);
  } finally {
    f.close();
  }
});

it("follows a move whether its key or its observations arrive first", async () => {
  for (const keyFirst of [false, true]) {
    const f = fixture();
    const seen: string[] = [];
    try {
      await f.render(
        [0, 1, 2].map((index) =>
          tile(`t${index}`, index * 60, 0, {
            onFocus: () => seen.push(`focus ${index}`),
            onBlur: () => seen.push(`blur ${index}`),
          }),
        ),
      );
      await f.focus("t0");
      seen.length = 0;
      await f.press("right", { keyFirst, deliver: false });
      await f.press("right", { keyFirst, deliver: false });
      await f.press("left", { keyFirst, deliver: false });
      f.scene.router.flush();
      await f.settle();
      // Each move is applied once, in order, and no observation moves focus back.
      expect(seen, `keyFirst ${keyFirst}`).toEqual([
        "blur 0",
        "focus 1",
        "blur 1",
        "focus 2",
        "blur 2",
        "focus 1",
      ]);
      expect(f.input.focusedID).toBe("t1");
      expect(f.scene.router.physical).toBe(f.node("t1"));
    } finally {
      f.close();
    }
  }
});

it("applies the router's moves in order and ignores a report older than one it applied", async () => {
  const f = fixture();
  try {
    await f.render(grid(1, 4));
    await f.focus("t00");
    const generation = f.table().last!.gen;
    const { session } = f.input.routeState;
    const route = (id: string, sequence: number, from: string) => ({
      key: "right" as const,
      phase: "down" as const,
      route: { session, generation, moved: true, focus: { id, sequence, from } },
    });
    f.input.dispatch(route("t02", 2, "t01"));
    expect(f.input.focusedID).toBe("t02");
    // Report 1 reaches JavaScript after report 2: it must not move focus back.
    f.input.dispatch(route("t01", 1, "t00"));
    await f.settle();
    expect(f.input.focusedID).toBe("t02");
    // And a newer report is applied.
    f.input.dispatch(route("t03", 3, "t02"));
    expect(f.input.focusedID).toBe("t03");
  } finally {
    f.close();
  }
});

it("drops the device's observations of moves it already applied, so focus never goes back", async () => {
  const f = fixture();
  try {
    await f.render(grid(1, 3));
    await f.focus("t00");
    const { generation } = { generation: f.table().last!.gen };
    const { session } = f.input.routeState;
    const route = (id: string, sequence: number, from: string) => ({
      key: "right" as const,
      phase: "down" as const,
      route: { session, generation, moved: true, focus: { id, sequence, from } },
    });
    // Two moves, t00 to t01 and back, reach JavaScript before any observation.
    f.input.dispatch(route("t01", 1, "t00"));
    f.input.dispatch(route("t00", 2, "t01"));
    expect(f.input.focusedID).toBe("t00");
    // The observations then arrive in the order the device made them. Applied
    // alone, the first would put focus on t01.
    f.input.observeFocus("t01", true);
    expect(f.input.focusedID).toBe("t00");
    f.input.observeFocus("t00", false);
    f.input.observeFocus("t00", true);
    f.input.observeFocus("t01", false);
    await f.settle();
    expect(f.input.focusedID).toBe("t00");
    // Once those are consumed, an observation is believed again.
    f.input.observeFocus("t02", true);
    expect(f.input.focusedID).toBe("t02");
  } finally {
    f.close();
  }
});

it("ignores a move the router made on a table JavaScript has since replaced", async () => {
  const f = fixture();
  const target = createRef<NativeViewHandle>();
  try {
    await f.render([...grid(1, 3), tile("far", 400, 200, { ref: target })]);
    await f.focus("t00");
    const before = f.table().last!;
    // The router moves on the table it has...
    f.scene.operations.length = 0;
    const event = await f.press("right", { deliver: false });
    expect(event.moved).toBe(true);
    // ...but the application asks for another control before JavaScript heard.
    f.host.requestFocus("far");
    const invalidation = f.table().last!;
    expect(invalidation.gen).toBe(before.gen + 1);
    expect(invalidation.full).toBe(true);
    expect(invalidation.nodes).toEqual({});
    f.scene.router.flush();
    await f.settle();
    // The stale move neither navigated again nor cancelled the request, and the
    // request's own observation ends where the application asked.
    expect(f.scene.operations.filter((op) => op.field === "gainFocus")).toHaveLength(1);
    expect(f.input.focusedID).toBe("far");
    expect(f.input.focusRequestPending).toBe(false);
    expect(f.scene.router.physical).toBe(f.node("far"));
  } finally {
    f.close();
  }
});

/** Every prepared target equals what the key rules choose; returns the table. */
async function expectPrepared(children: ReactNode, from: string) {
  const f = fixture();
  try {
    await f.render(children);
    await f.focus(from);
    const { nodes } = f.table();
    for (const [id, dirs] of nodes)
      for (const [index, direction] of directions.entries())
        if (dirs[index])
          expect(dirs[index], `${id} ${direction}`).toBe(await oracle(children, id, direction));
    return nodes;
  } finally {
    f.close();
  }
}
const box = (x: number, y: number, width: number, height: number) => ({
  position: "absolute" as const,
  left: x,
  top: y,
  width,
  height,
});

it("prepares what a guide's destinations decide and leaves what changes with every move to JavaScript", async () => {
  const target = createRef<NativeViewHandle>();
  const prepared = await expectPrepared(
    [
      tile("origin", 20, 20),
      h(TVFocusGuideView, { key: "guide", destinations: [target], style: box(100, 0, 60, 360) }),
      tile("near", 200, 20),
      tile("target", 400, 300, { ref: target }),
    ],
    "origin",
  );
  // The guide sends a move right from the origin to its destination.
  expect(prepared.get("origin")![3]).toBe("target");
  const remembered = await expectPrepared(
    [
      tile("header", 20, 20),
      h(
        TVFocusGuideView,
        { key: "row", autoFocus: true, style: box(0, 100, 640, 60) },
        tile("first", 20, 10),
        tile("second", 100, 10),
      ),
    ],
    "first",
  );
  // Which card a move down reaches follows the card that last had focus.
  expect(remembered.get("header")![1]).toBe("");
  // A move inside the guide does not.
  expect(remembered.get("first")![3]).toBe("second");
  const trapped = await expectPrepared(
    [
      h(
        TVFocusGuideView,
        { key: "menu", trapFocusRight: true, style: box(0, 0, 100, 360) },
        tile("a", 20, 20),
        tile("b", 20, 100),
      ),
      tile("content", 300, 20),
    ],
    "a",
  );
  expect(trapped.get("a")![3]).toBe("");
  expect(trapped.get("a")![1]).toBe("b");
});

it("prepares declared links and leaves out stops, stale links and unusable candidates", async () => {
  const far = createRef<NativeViewHandle>();
  const children = (link: number | null | undefined) => [
    tile("origin", 20, 100, { nextFocusRight: link }),
    tile("near", 100, 100),
    tile("far", 200, 100, { ref: far }),
    tile("off", 20, 200, { disabled: true }),
    tile("gone", 20, 300, { style: { display: "none" } }),
    tile("inert", 120, 200, { focusable: false }),
    tile("empty", 20, 250, { style: { width: 0, height: 0 } }),
  ];
  const f = fixture();
  try {
    await f.render(children(undefined));
    await f.render(children(findNodeHandle(far.current)));
    await f.focus("origin");
    expect(f.table().nodes.get("origin")![3]).toBe("far");
    // Down passes the disabled, hidden, nonfocusable and empty candidates.
    expect(f.table().nodes.get("origin")![1]).toBe("");
    await f.render(children(null));
    expect(f.table().nodes.get("origin")![3]).toBe("");
    await f.render(children(999999));
    expect(f.table().nodes.get("origin")![3]).toBe("");
  } finally {
    f.close();
  }
});

it("prepares nothing inside a modal for the controls it hides", async () => {
  const children = [
    h(
      View,
      { key: "page", style: box(0, 0, 640, 100) },
      tile("under", 20, 20),
      tile("under2", 100, 20),
    ),
    h(
      View,
      { key: "dialog", "aria-modal": true, style: box(0, 200, 640, 100) },
      tile("ok", 20, 20),
      tile("cancel", 100, 20),
    ),
  ];
  const prepared = await expectPrepared(children, "ok");
  expect(prepared.get("ok")![3]).toBe("cancel");
  expect(prepared.get("ok")![0]).toBe("");
  expect(prepared.has("under")).toBe(false);
});

it("sends a key it cannot prepare to JavaScript, and holds later keys until JavaScript has settled it", async () => {
  const f = fixture();
  try {
    await f.render([
      tile("header", 20, 20),
      h(
        TVFocusGuideView,
        { key: "row", autoFocus: true, style: box(0, 100, 640, 60) },
        tile("first", 20, 10),
        tile("second", 100, 10),
      ),
    ]);
    await f.focus("header");
    f.scene.operations.length = 0;
    // Which card a move down reaches is not prepared: the key is forwarded and
    // JavaScript asks for the card.
    const down = await f.press("down", { deliver: false });
    expect(down).toMatchObject({ forwarded: 1 });
    expect(down.moved).toBeUndefined();
    // A second key before JavaScript heard of the first one waits behind it.
    const again = await f.press("up", { deliver: false });
    expect(again).toMatchObject({ forwarded: 2 });
    f.scene.router.flush();
    await f.settle();
    // JavaScript resolved the first key from the observed focus, asked for one
    // card, and kept the second key's direction for after it.
    const requests = f.scene.operations.filter(
      (op) => op.field === "gainFocus" && op.value === true,
    );
    expect(requests.map((op) => f.scene.nodes.get(op.node)!.fields.id)).toContain("first");
    f.scene.router.flush();
    await f.settle();
    expect(f.input.focusedID).toBe("header");
    // Once nothing is waiting, the router is told, and prepared moves resume.
    const { last } = f.table();
    expect(last!.ack).toBe(2);
    const next = await f.press("down");
    expect(next.forwarded).toBe(3);
  } finally {
    f.close();
  }
});

it("only sends keys that are not arrows on, and never routes a release", async () => {
  const f = fixture();
  try {
    await f.render(grid(1, 3));
    await f.focus("t00");
    const select = await f.press("OK");
    expect(select).toMatchObject({ key: "OK" });
    expect(select.moved).toBeUndefined();
    expect(select.forwarded).toBeUndefined();
    const back = await f.press("back");
    expect(back.forwarded).toBeUndefined();
    // A key release is never routed.
    const release = f.scene.router.press("right", false);
    expect(release.moved).toBeUndefined();
    expect(release.forwarded).toBeUndefined();
  } finally {
    f.close();
  }
});

it("reuses an unchanged focus acknowledgement after a directional release", async () => {
  const f = fixture();
  try {
    await f.render(grid(1, 3));
    await f.focus("t00");
    const releases: (string | null)[] = [];
    f.input.subscribe((event) => {
      if (event.eventKeyAction === 1) releases.push(f.input.focusedID);
    });
    await f.press("right");
    const publications = f.scene.published.length;
    f.scene.router.press("right", false);
    f.scene.router.flush();
    await f.settle();
    expect(releases).toEqual(["t01"]);

    expect(f.scene.published).toHaveLength(publications + 0);
  } finally {
    f.close();
  }
});

it("prepares again after a render without sending an unchanged direct focus acknowledgement", async () => {
  const f = fixture();
  try {
    const tiles = grid(1, 3);
    const rendered: number[] = [];
    const NonVisual = ({ revision }: { revision: number }) => {
      rendered.push(revision);
      return null;
    };
    const render = (revision: number) =>
      f.render(h(Fragment, null, ...tiles, h(NonVisual, { revision })));
    await render(1);
    await f.focus("t00");
    const publications = f.scene.published.length;
    const before = f.table().nodes;
    const computations = focusEngineStats(f.input)!.computations;
    await render(2);
    expect(rendered).toEqual([1, 2]);
    expect(f.table().nodes).toEqual(before);
    expect(focusEngineStats(f.input)!.computations).toBeGreaterThan(computations);

    expect(f.scene.published).toHaveLength(publications + 0);
  } finally {
    f.close();
  }
});

it("prepares again when a render changes only a guide's destinations or a control is disabled", async () => {
  const first = createRef<NativeViewHandle>();
  const second = createRef<NativeViewHandle>();
  const screen = (destination: typeof first, off: boolean) => [
    tile("origin", 20, 20),
    h(TVFocusGuideView, { key: "guide", destinations: [destination], style: box(100, 0, 60, 360) }),
    tile("first", 400, 100, { ref: first }),
    tile("second", 400, 300, { ref: second }),
    tile("next", 200, 20, { disabled: off }),
  ];
  const f = fixture();
  try {
    await f.render(screen(first, true));
    await f.focus("origin");
    expect(f.table().nodes.get("origin")![3]).toBe("first");
    // Nothing moves or resizes; only the guide's destination changes.
    await f.render(screen(second, true));
    expect(f.table().nodes.get("origin")![3]).toBe("second");
    // Without the guide's catch, a disabled control is passed over; enabled, it is the target.
    await f.render([
      tile("origin", 20, 20),
      tile("next", 200, 20, { disabled: true }),
      tile("far", 400, 20),
    ]);
    expect(f.table().nodes.get("origin")![3]).toBe("far");
    await f.render([tile("origin", 20, 20), tile("next", 200, 20), tile("far", 400, 20)]);
    expect(f.table().nodes.get("origin")![3]).toBe("next");
  } finally {
    f.close();
  }
});

it("keeps a held key working: each repeat moves one card, and JavaScript hears down, repeat, repeat, up", async () => {
  const f = fixture();
  const phases: string[] = [];
  try {
    await f.render(grid(1, 6));
    await f.focus("t00");
    f.scene.operations.length = 0;
    const unsubscribe = f.input.subscribe((event) =>
      phases.push(`${event.eventType}:${event.eventKeyAction}:${event.repeat}`),
    );
    for (let press = 0; press < 3; press++) await f.press("right", { deliver: false });
    f.scene.router.press("right", false);
    expect(f.scene.router.physical).toBe(f.node("t03"));
    f.scene.router.flush();
    await f.settle();
    unsubscribe();
    expect(f.input.focusedID).toBe("t03");
    expect(phases.slice(0, 5)).toEqual([
      "right:0:false",
      "right:0:true",
      "longRight:0:false",
      "right:0:true",
      "right:1:false",
    ]);
    expect(f.scene.operations.filter((op) => op.field === "gainFocus")).toEqual([]);
  } finally {
    f.close();
  }
});

it("takes focus back when the focused card goes away, and a direction key lets JavaScript recover", async () => {
  const f = fixture();
  try {
    await f.render(grid(1, 3));
    await f.focus("t01");
    f.scene.operations.length = 0;
    // A screen replaced the focused card: focus falls out of the router's tree.
    await f.render(grid(1, 3).filter((entry) => entry.key !== "t01"));
    await f.settle();
    // JavaScript's recovery asks for one control, once; the router took focus
    // only until then and does not fight it.
    const requests = f.scene.operations
      .filter((op) => op.field === "gainFocus" && op.value === true)
      .map((op) => f.scene.nodes.get(op.node)!.fields.id);
    expect(requests).toEqual(["t00"]);
    expect(f.scene.router.physical).toBe(f.node("t00"));
    expect(f.scene.router.onRouter).toBe(false);
    f.scene.router.flush();
    await f.settle();
    expect(f.input.focusedID).toBe("t00");
    expect(f.scene.router.lostKeys).toBe(0);
  } finally {
    f.close();
  }
});

it("receives keys again after focus falls to the Scene, and JavaScript picks a control for the first one", async () => {
  const f = fixture();
  try {
    await f.render(grid(1, 3));
    await f.focus("t00");
    // Focus leaves without anything unmounting, as when an error view takes it.
    f.scene.router.focusLost();
    expect(f.scene.router.onRouter).toBe(true);
    f.scene.router.flush();
    await f.settle();
    f.scene.operations.length = 0;
    const key = await f.press("right");
    // The router has no focused node to move from: the key goes to JavaScript.
    expect(f.scene.router.lostKeys).toBe(0);
    expect(key.moved).toBeUndefined();
    expect(key.forwarded).toBeGreaterThan(0);
    await f.settle();
    const requests = f.scene.operations
      .filter((op) => op.field === "gainFocus" && op.value === true)
      .map((op) => f.scene.nodes.get(op.node)!.fields.id);
    expect(requests).toHaveLength(1);
    expect(f.scene.router.physical).toBe(f.node(String(requests[0])));
    expect(f.scene.router.onRouter).toBe(false);
  } finally {
    f.close();
  }
});

it("leaves focus with a dialog, and takes it back when the dialog closes with nothing to return to", async () => {
  const f = fixture();
  try {
    await f.render(grid(1, 3));
    await f.focus("t00");
    f.scene.router.dialog = true;
    f.scene.router.focusLost();
    expect(f.scene.router.onRouter).toBe(false);
    // Keys go to the dialog, not here.
    await f.press("right");
    expect(f.scene.router.lostKeys).toBe(1);
    f.scene.router.closeDialog();
    expect(f.scene.router.onRouter).toBe(true);
    const key = await f.press("right");
    expect(f.scene.router.lostKeys).toBe(1);
    expect(key.forwarded).toBeGreaterThan(0);
  } finally {
    f.close();
  }
});

it("starts the router afresh when the app is reloaded inside the same host", async () => {
  // The router node and its table outlive the app: an error view's Reload mounts
  // a new root, with a new NativeInput, on the same scene.
  let input = new NativeInput();
  const keys = new RokuKeySession();
  const scene: RoutedSceneGraph = new RoutedSceneGraph((event) =>
    keys.handle(
      String(event.key),
      event.press === true,
      (intent) => input.dispatch(intent),
      routeOf(event),
    ),
  );
  const mount = async () => {
    const root = createNativeRoot(scene, {
      input,
      text,
      viewport: { width: 640, height: 360 },
    });
    root.render(h(View, { style: { width: 640, height: 360 } }, grid(1, 4)));
    for (let index = 0; index < 4; index++) {
      await root.whenCommitted();
      root.flush();
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    return root;
  };
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  const deliver = async () => {
    scene.router.flush();
    await new Promise((resolve) => setTimeout(resolve, 1));
  };
  const first = await mount();
  scene.router.setFocus(node("t00"));
  await deliver();
  await new Promise((resolve) => setTimeout(resolve, 5));
  // The first session moves, and leaves the router's counters well above zero.
  scene.router.press("right");
  scene.router.press("right");
  await deliver();
  const firstSession = scene.router.session;
  expect(scene.router.sequence).toBe(2);
  // Past the last card, a press is sent to JavaScript, which settles it.
  scene.router.press("right");
  scene.router.press("right");
  await deliver();
  expect(scene.router.sequence).toBe(3);
  expect(scene.router.forwarded).toBe(1);
  first.unmount();
  input.dispose();
  scene.router.flush();
  // The router has nothing of the old tree to move on.
  expect(scene.router.nodes?.size ?? 0).toBe(0);

  input = new NativeInput();
  const second = await mount();
  try {
    // A new session: the router dropped the counters and table of the first.
    expect(scene.router.session).not.toBe(firstSession);
    expect(scene.router.session).toBe(input.routeState.session);
    expect(scene.router.sequence).toBe(0);
    expect(scene.router.forwarded).toBe(0);
    scene.router.setFocus(node("t00"));
    await deliver();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(input.focusedID).toBe("t00");
    // It routes natively again, and the new JavaScript follows the move.
    const move = scene.router.press("right");
    expect(move).toMatchObject({ moved: true, sequence: 1, session: scene.router.session });
    await deliver();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(input.focusedID).toBe("t01");
    // A key still routed for the first session is only a key: it moves nothing.
    scene.operations.length = 0;
    input.dispatch({
      key: "right",
      phase: "down",
      route: {
        session: firstSession,
        generation: 0,
        moved: true,
        focus: { id: "t03", sequence: 9, from: "t02" },
      },
    });
    expect(input.focusedID).toBe("t01");
  } finally {
    second.unmount();
    input.dispose();
  }
});
