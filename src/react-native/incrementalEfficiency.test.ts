import { expect, it } from "vitest";
import { flexLayoutStatistics } from "../layout/flexLayout";
import { defaultScreen, screenFixture, type ScreenProps } from "./incrementalCommit.fixture";
import { fieldPlanStatistics } from "./root/fieldWalk";

/** What one commit cost: field plans, nodes planned, native writes, bitmaps asked for. */
async function measure(f: ReturnType<typeof screenFixture>, props: ScreenProps) {
  const plans = { ...fieldPlanStatistics },
    solves = flexLayoutStatistics.solves,
    writes = f.scene.operations.length,
    acquired = f.rasters.acquired;
  await f.render(props);
  return {
    plans: fieldPlanStatistics.plans - plans.plans,
    sparse: fieldPlanStatistics.sparse - plans.sparse,
    retained: fieldPlanStatistics.retained - plans.retained,
    visited: fieldPlanStatistics.visited - plans.visited,
    solves: flexLayoutStatistics.solves - solves,
    writes: f.scene.operations.slice(writes).filter((operation) => operation.operation === "set")
      .length,
    acquired: f.rasters.acquired - acquired,
  };
}

const changes: ReadonlyArray<readonly [string, (props: ScreenProps) => ScreenProps]> = [
  ["focus card 1", (p) => ({ ...p, focused: 1 })],
  ["focus card 2", (p) => ({ ...p, focused: 2 })],
  ["raster title text", (p) => ({ ...p, titles: { 5: "Another title" } })],
  ["label text", (p) => ({ ...p, labels: { 4: "Other label" } })],
  ["card scale alone", (p) => ({ ...p, scales: { 6: 1.2 } })],
  ["hero raster title", (p) => ({ ...p, hero: { ...p.hero, title: "A new hero title" } })],
  ["card border color", (p) => ({ ...p, borderColor: "#ffcc00" })],
];

async function run(lanes: number) {
  const f = screenFixture();
  try {
    let props: ScreenProps = { ...defaultScreen, lanes };
    await f.render(props);
    // Acknowledge the initial native focus before counting later commits.
    f.scene.emit(f.node("card-0"), "focusedChild", "card-0");
    const nodes = f.scene.nodes.size;
    const costs = new Map<string, Awaited<ReturnType<typeof measure>>>();
    for (const [name, change] of changes) {
      props = change(props);
      costs.set(name, await measure(f, props));
    }
    return { nodes, costs };
  } finally {
    f.dispose();
  }
}

it("plans and writes only what a non-structural commit changed, on a retained walk with bitmaps", async () => {
  const small = await run(3);
  expect(small.nodes).toBeGreaterThan(250);
  for (const [name, cost] of small.costs) {
    // One field plan per commit, planned from the retained walk, which the
    // commit retains again.
    expect(cost.plans, name).toBe(1);
    expect(cost.sparse, name).toBe(1);
    expect(cost.retained, name).toBe(1);
    // A card, its decorations and its ancestry: a small part of the tree, not
    // one plan per node. Bitmaps are asked for only by the nodes planned.
    expect(cost.visited, name).toBeLessThanOrEqual(40);
    expect(cost.writes, name).toBeLessThanOrEqual(12);
    expect(cost.acquired, name).toBeLessThanOrEqual(6);
  }
  // Yoga stays quiet unless text changed size.
  expect(small.costs.get("focus card 1")!.solves).toBe(0);
  expect(small.costs.get("card scale alone")!.solves).toBe(0);
  expect(small.costs.get("card border color")!.solves).toBe(0);
});

it("costs the same on a screen twice the size", async () => {
  const small = await run(3),
    large = await run(6);
  expect(large.nodes).toBeGreaterThan(small.nodes * 1.8);
  for (const [name, cost] of small.costs) {
    const other = large.costs.get(name)!;
    expect(other.visited, name).toBe(cost.visited);
    expect(other.writes, name).toBe(cost.writes);
    expect(other.acquired, name).toBe(cost.acquired);
    expect(other.sparse, name).toBe(1);
  }
});

it("keeps the walk across a long run of commits and releases every bitmap at the end", async () => {
  const f = screenFixture();
  try {
    let props: ScreenProps = defaultScreen;
    await f.render(props);
    const plans = fieldPlanStatistics.plans,
      sparse = fieldPlanStatistics.sparse;
    const total = 60;
    for (let step = 0; step < total; step++) {
      props = {
        ...props,
        focused: (step * 7) % 24,
        titles: { ...props.titles, [(step * 5) % 24]: `Title step ${step}` },
      };
      await f.render(props);
    }
    // Every commit was planned from the previous commit's walk.
    expect(fieldPlanStatistics.plans - plans).toBe(total);
    expect(fieldPlanStatistics.sparse - sparse).toBe(total);
    // Held bitmaps are those the screen shows, however many were replaced.
    let shown = 0;
    for (const node of f.scene.nodes.values())
      for (const field of ["uri", "maskUri"] as const)
        if (f.rasters.isProvided(node.fields[field])) shown++;
    expect(f.rasters.live).toBe(shown);
    expect(f.rasters.acquired).toBeGreaterThan(shown);
    expect(f.rasters.doubleReleases).toBe(0);
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.released).toBe(f.rasters.acquired);
  expect(f.scene.nodes.size).toBe(1);
});
