import { createElement as h } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { Screen, defaultScreen, recordingRasters } from "./incrementalCommit.fixture";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { focusEngineStats } from "./root/focusEngine";
import { focusTableAround, tableLimit } from "./root/focusTable";
import { View } from "./primitives";

it("visits same-layer neighbours once and keeps the first spelling of a target", () => {
  const queries: string[] = [];
  const links: Record<string, Record<string, string>> = {
    start: { up: "a", down: "b" },
    a: { down: "b", right: "Card" },
    b: { up: "a", right: "card" },
    Card: { left: "start", right: "outside" },
  };
  const table = focusTableAround(
    {
      usable: () => true,
      destination(id, direction) {
        queries.push(id);
        const target = links[id]?.[direction];
        return { handled: !!target, target, dynamic: false };
      },
    },
    "start",
    2,
  );
  expect([...table.keys()]).toEqual(["start", "a", "b", "Card"]);
  expect(table.get("a")?.dirs).toEqual(["", "b", "", "Card"]);
  expect(table.get("b")?.dirs).toEqual(["a", "", "", ""]);
  expect(table.get("Card")?.dirs).toEqual(["", "", "start", ""]);
  expect(queries).toHaveLength(table.size * 4);
});

it("stops a held horizontal path at dynamic answers, disabled targets and the entry limit", () => {
  function row(limit: number, block?: string) {
    return focusTableAround(
      {
        usable: (id) => !(block === "disabled" && id === "6"),
        destination(id, dir) {
          const next =
            dir === "right"
              ? Number(id) + 1
              : dir === "left" && Number(id) > 0
                ? Number(id) - 1
                : undefined;
          return {
            handled: next !== undefined,
            dynamic: block === "dynamic" && next === 6,
            target: next === undefined ? undefined : String(next),
          };
        },
        writes: () => undefined,
      },
      "0",
      undefined,
      limit,
    );
  }
  const full = row(64);
  expect(full.size).toBe(7);
  expect(full.get("6")?.dirs).toEqual(["", "", "5", ""]);
  for (const table of [row(6), row(64, "disabled"), row(64, "dynamic")]) {
    expect(table.size).toBe(6);
    expect(table.get("5")?.dirs).toEqual(["", "", "4", ""]);
  }
});

it("checks each spelling once and allows an enabled sibling of a disabled spelling", () => {
  const checked: string[] = [];
  const table = focusTableAround(
    {
      usable(id) {
        checked.push(id);
        return id !== "card";
      },
      destination(id, direction) {
        const target = id === "row" ? (direction === "right" ? "Card" : "card") : "row";
        return { handled: true, dynamic: false, target };
      },
    },
    "row",
  );
  expect(checked).toEqual(["row", "card", "Card"]);
  expect(table.get("row")?.dirs).toEqual(["", "", "", "Card"]);
  expect(table.get("Card")?.dirs).toEqual(["row", "row", "row", "row"]);
});

/** A root rendering the media-browsing fixture screen on `scene`. */
function mountScreen(scene: RecordingSceneGraph, input: NativeInput) {
  const rasters = recordingRasters();
  const root = createNativeRoot(scene, {
    viewport: { width: 1920, height: 1080 },
    input,
    graphics: { effects: true, composedMasks: true },
    textRaster: rasters.provider,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
      fontAsset: () => "fixture:/regular.ttf",
      preparedFieldFont: () => scene.root,
    },
  });
  const settle = async () => {
    for (let index = 0; index < 4; index++) {
      await root.whenCommitted();
      root.flush();
      await new Promise((resolve) => setTimeout(resolve, 1));
      // The device reports each mask bitmap once.
      for (const node of scene.nodes.values())
        if (node.type === "maskGroup" && !node.fields.maskBitmapWidth) {
          node.fields.maskBitmapWidth = 100;
          root.runSync(() => {
            scene.emit(node, "maskBitmapWidth", 100);
            scene.emit(node, "maskBitmapHeight", 100);
          });
        }
    }
  };
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  return { root, settle, node };
}

async function measure(lanes: number, perLane: number) {
  const scene = new RoutedSceneGraph(() => {});
  const input = new NativeInput();
  const { root, settle, node } = mountScreen(scene, input);
  const props = { ...defaultScreen, lanes, perLane };
  root.render(h(View, null, h(Screen, props)));
  await settle();
  const nodes = scene.nodes.size;
  scene.router.setFocus(node("card-0"));
  scene.router.flush();
  const before = scene.published.length;
  const start = performance.now();
  await settle();
  const first = performance.now() - start;
  // A commit that changes only focus styling: the typical cost of one key's commit.
  const focusStart = performance.now();
  root.render(h(View, null, h(Screen, { ...props, focused: 1 })));
  await settle();
  const commit = performance.now() - focusStart;
  // Ten moves along the lane, each followed by the commit that renders it.
  const stats = focusEngineStats(input)!;
  const movesStart = {
    ms: stats.milliseconds,
    computations: stats.computations,
    bytes: stats.bytes,
  };
  const moveClock = performance.now();
  for (let move = 0; move < 10; move++) {
    scene.router.press("right");
    scene.router.flush();
    root.render(h(View, null, h(Screen, { ...props, focused: move + 1 })));
    await settle();
  }
  const perMove = {
    moveMs: Math.round(((performance.now() - moveClock) / 10) * 10) / 10,
    engineMsPerMove: Math.round(((stats.milliseconds - movesStart.ms) / 10) * 100) / 100,
    computationsPerMove: (stats.computations - movesStart.computations) / 10,
    bytesPerMove: (stats.bytes - movesStart.bytes) / 10,
  };
  const result = {
    ...perMove,
    lanes,
    perLane,
    nodes,
    publications: scene.published.length - before,
    bytes: scene.published.slice(-1)[0]?.length ?? 0,
    entries: focusEngineStats(input)!.lastEntries,
    firstMs: Math.round(first * 10) / 10,
    commitMs: Math.round(commit * 10) / 10,
    computations: focusEngineStats(input)!.computations,
    engineMs: Math.round(focusEngineStats(input)!.milliseconds * 100) / 100,
  };
  root.unmount();
  input.dispose();
  return result;
}

it("bounds what it publishes on large screens", async () => {
  for (const [lanes, perLane] of [
    [3, 8],
    [8, 20],
    [10, 30],
  ]) {
    const result = await measure(lanes, perLane);
    console.log(JSON.stringify(result));
    // The table holds the neighbourhood of the focused card, however large the screen.
    expect(result.entries).toBeGreaterThan(5);
    expect(result.entries).toBeLessThanOrEqual(tableLimit);
    // A move prepares one table and publishes a small delta of it.
    expect(result.computationsPerMove).toBeLessThanOrEqual(1);
    expect(result.bytesPerMove).toBeLessThan(4096);
  }
}, 120_000);

it("prepares what a key would do on a media-browsing screen, for every node it publishes", async () => {
  const props = { ...defaultScreen, lanes: 4, perLane: 10 };
  const routed = new RoutedSceneGraph(() => {});
  const routedInput = new NativeInput();
  const a = mountScreen(routed, routedInput);
  a.root.render(h(View, null, h(Screen, props)));
  await a.settle();
  routed.router.setFocus(a.node("card-13"));
  routed.router.flush();
  await a.settle();
  // The merged table the router holds.
  const table = new Map<string, readonly string[]>();
  for (const [id, entry] of routed.router.nodes ?? []) table.set(id, entry.dirs);
  expect(table.size).toBeGreaterThan(10);
  const plain = new RecordingSceneGraph();
  const plainInput = new NativeInput();
  const b = mountScreen(plain, plainInput);
  b.root.render(h(View, null, h(Screen, props)));
  await b.settle();
  const ask = async (from: string, key: "up" | "down" | "left" | "right") => {
    plainInput.observeFocus(from, true);
    await b.settle();
    plain.operations.length = 0;
    plainInput.dispatch({ key, phase: "down" });
    plainInput.dispatch({ key, phase: "up" });
    await b.settle();
    const requested = plain.operations
      .filter((op) => op.field === "gainFocus" && op.value === true)
      .map((op) => plain.nodes.get(op.node)!.fields.id as string)[0];
    // The device reports the move, so the next question starts clear.
    if (requested) plainInput.observeFocus(requested, true);
    await b.settle();
    return requested;
  };
  let prepared = 0;
  for (const [id, dirs] of table)
    for (const [index, key] of (["up", "down", "left", "right"] as const).entries()) {
      if (!dirs[index]) continue;
      prepared++;
      expect(dirs[index], `${id} ${key}`).toBe(await ask(id, key));
    }
  expect(prepared).toBeGreaterThan(20);
  a.root.unmount();
  b.root.unmount();
  routedInput.dispose();
  plainInput.dispose();
}, 120_000);
