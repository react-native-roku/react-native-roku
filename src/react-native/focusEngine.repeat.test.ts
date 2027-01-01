import { afterEach, describe, expect, it, vi } from "vitest";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import type { SceneGraphPort } from "../scene/sceneGraph.types";
import type { NativeInput } from "./NativeInput";
import { createFocusEngine } from "./root/focusEngine";
import type { FocusTableSource } from "./root/focusTable";

afterEach(() => vi.useRealTimers());

/** A one-row screen: a, b and c, each answering right with the next. */
function engine(extra: Partial<FocusTableSource> = {}) {
  vi.useFakeTimers();
  const published: string[] = [];
  const destinations = vi.fn((from: string, direction: string) => {
    const order = ["a", "b", "c"];
    const next = direction === "right" ? order[order.indexOf(from) + 1] : undefined;
    return { handled: next !== undefined, target: next, dynamic: false };
  });
  const state = { generation: 0, sequence: 0, forwarded: 0, quiescent: true };
  const input = {
    focusedID: "a",
    routeState: state,
    beginRouteSession() {},
    startRouteGeneration: () => ++state.generation,
  } as unknown as NativeInput;
  const paint = true;
  const made = createFocusEngine({
    port: {
      publishFocusTable: (table: string) => published.push(table),
    } as unknown as SceneGraphPort,
    input,
    lifetime: { retired: false } as never,
    ready: () => paint,
    source: {
      destination: destinations,
      usable: () => true,
      writes: () => undefined,
      stamp: () => "stable",
      ...extra,
    },
  })!;
  return {
    made,
    published,
    destinations,
    state,
    input: input as unknown as { focusedID: string },
  };
}

const turn = () => vi.advanceTimersByTimeAsync(5);

describe("repeating a settled table", () => {
  it("only shares registration checks within the preparation that sampled them", async () => {
    const usable = vi.fn((_id: string, _sampled?: boolean) => true);
    const f = engine({ usable });
    f.made.settled();
    await turn();
    expect(usable).toHaveBeenCalledWith("b", true);
    usable.mockClear();
    f.input.focusedID = "b";
    f.made.settled();
    await turn();
    expect(usable).toHaveBeenCalledWith("b", false);
    usable.mockClear();
    f.made.commit();
    await turn();
    expect(usable).toHaveBeenCalledWith("b", true);
  });

  it("computes it once when input settles again with nothing changed", async () => {
    const f = engine();
    f.made.settled();
    await turn();
    const calls = f.destinations.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    f.made.settled();
    await turn();
    f.made.settled();
    await turn();
    expect(f.destinations.mock.calls.length).toBe(calls);
    expect(f.made.stats.computations).toBe(1);
  });

  it("computes again when focus, a commit, topology or the router state changed", async () => {
    const f = engine();
    f.made.settled();
    await turn();
    expect(f.made.stats.computations).toBe(1);
    f.input.focusedID = "b";
    f.made.settled();
    await turn();
    expect(f.made.stats.computations).toBe(2);
    f.made.commit();
    await turn();
    expect(f.made.stats.computations).toBe(3);
    f.made.topologyChanged();
    await turn();
    expect(f.made.stats.computations).toBe(4);
    f.state.forwarded = 1;
    f.made.settled();
    await turn();
    expect(f.made.stats.computations).toBe(5);
  });

  it("computes again after the router was told to forget the table", async () => {
    const f = engine();
    f.made.settled();
    await turn();
    f.made.invalidate();
    f.made.settled();
    await turn();
    expect(f.made.stats.computations).toBe(2);
    expect(JSON.parse(f.published.at(-1)!).full).toBe(true);
  });
});

it("sends only changed directions when paint matches and replaces entries when paint leaves", async () => {
  let reversed = false,
    lit = true;
  const gain = [{ node: "ring", fields: { opacity: 1 } }];
  const f = engine({
    destination: (from, direction) => ({
      handled: true,
      dynamic: false,
      target:
        from === "a" ? (direction === (reversed ? "left" : "right") ? "b" : undefined) : undefined,
    }),
    writes: (id) => (id === "a" && lit ? { gain } : undefined),
  });
  const latest = () => JSON.parse(f.published.at(-1)!);
  f.made.commit();
  await turn();
  expect(latest().nodes.a.gain).toEqual(gain);
  reversed = true;
  f.made.topologyChanged();
  await turn();
  expect(latest().routes).toEqual({ a: ["", "", "b", ""] });
  expect(latest().nodes).toEqual({});
  const scene = new RoutedSceneGraph(() => {}, { cacheNativeNodes: true });
  for (const message of f.published) scene.publishFocusTable(message);
  expect(scene.router.nodes?.get("a")).toEqual({ dirs: ["", "", "b", ""], gain });
  f.made.invalidate();
  f.made.settled();
  await turn();
  expect(latest().full).toBe(true);
  expect(latest().nodes.a.gain).toEqual(gain);
  lit = false;
  f.made.commit();
  await turn();
  expect(latest().nodes.a).toEqual({ dirs: ["", "", "b", ""] });
  expect(latest().routes).toBeUndefined();
});

it("reads eligibility once when several commits settle before the table refresh", async () => {
  const stamp = vi.fn(() => "current");
  const f = engine({ stamp });
  f.made.commit();
  f.made.commit();
  await turn();
  expect(stamp).toHaveBeenCalledTimes(1);
  f.made.settled();
  await turn();
  expect(stamp).toHaveBeenCalledTimes(1);
  f.made.commit();
  await turn();
  expect(stamp).toHaveBeenCalledTimes(2);
});

it("carries a native sequence on the next table and acknowledges forwarded input at once", async () => {
  const f = engine();
  f.made.settled();
  await turn();
  const count = f.published.length;
  f.state.sequence++;
  f.made.settled();
  expect(f.published).toHaveLength(count);
  await turn();
  expect(JSON.parse(f.published.at(-1)!)).toMatchObject({ seq: 1, prepared: true });
  f.state.forwarded++;
  f.made.settled();
  expect(JSON.parse(f.published.at(-1)!)).toMatchObject({ seq: 1, ack: 1 });
  const before = f.published.length;
  f.made.commit();
  expect(f.published).toHaveLength(before + 1);
  f.made.retire();
  expect(vi.getTimerCount()).toBe(0);
});
