import { afterEach, describe, expect, it, vi } from "vitest";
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
