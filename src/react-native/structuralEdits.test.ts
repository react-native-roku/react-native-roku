import { expect, it, vi } from "vitest";
import { flexLayoutStatistics } from "../layout/flexLayout";
import {
  defaultScreen,
  screenFixture,
  screenIds,
  type ScreenProps,
} from "./incrementalCommit.fixture";
import { sceneCommitStatistics } from "../renderer/SceneRoot";
import { fieldPlanStatistics } from "./root/fieldWalk";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

// These cases compare full scenes and count operations. Allow a busy worker to finish the fixed workload.
vi.setConfig({ testTimeout: 600_000 });

type Fixture = ReturnType<typeof screenFixture>;

const big: ScreenProps = { ...defaultScreen, lanes: 8, perLane: 8 };

async function matchesFresh(f: Fixture, props: ScreenProps, step: string) {
  const fresh = screenFixture();
  try {
    await f.settlePaint();
    await fresh.render(props);
    expect(f.snapshot(), step).toEqual(fresh.snapshot());
    expect(f.placements(screenIds(props)), step).toEqual(fresh.placements(screenIds(props)));
  } finally {
    fresh.dispose();
  }
}

async function cost(f: Fixture, props: ScreenProps) {
  const plans = { ...fieldPlanStatistics },
    flex = { ...flexLayoutStatistics },
    acquired = f.rasters.acquired,
    committed = { ...sceneCommitStatistics };
  const writes = f.scene.operations.length;
  await f.render(props);
  return {
    plans: fieldPlanStatistics.plans - plans.plans,
    sparse: fieldPlanStatistics.sparse - plans.sparse,
    structuralEdits: fieldPlanStatistics.structuralEdits - plans.structuralEdits,
    visited: fieldPlanStatistics.visited - plans.visited,
    created: flexLayoutStatistics.nodes - flex.nodes,
    measures: flexLayoutStatistics.measures - flex.measures,
    fullCommits: sceneCommitStatistics.full - committed.full,
    editedCommits: sceneCommitStatistics.edited - committed.edited,
    acquired: f.rasters.acquired - acquired,
    writes: f.scene.operations.slice(writes).filter((op) => op.operation === "set").length,
  };
}

it("plans a lane that comes among the others from the lane and what moved, not the screen", async () => {
  const f = screenFixture();
  try {
    await f.render(big);
    const nodes = f.scene.nodes.size;
    expect(nodes).toBeGreaterThan(700);
    const promo = { at: 3, tiles: 6, title: "Promo" };
    const added = await cost(f, { ...big, promo });
    expect(added.structuralEdits).toBe(1);
    expect(added.sparse).toBe(1);
    expect(added.plans).toBe(1);
    // Written as the nodes that came, not by visiting the native tree.
    expect(added.editedCommits).toBe(1);
    expect(added.fullCommits).toBe(0);
    // The lane and its tiles are new to Yoga; nothing else is.
    expect(added.created).toBeLessThan(40);
    // The lanes below it moved and are not planned: each is applied as it was.
    expect(added.visited).toBeLessThan(nodes / 6);
    await matchesFresh(f, { ...big, promo }, "added");
    // A tile more in it.
    const wider = { ...big, promo: { ...promo, tiles: 7 } };
    const more = await cost(f, wider);
    expect(more.structuralEdits).toBe(1);
    expect(more.visited).toBeLessThan(nodes / 6);
    await matchesFresh(f, wider, "wider");
    // Moved to the top, and then taken away.
    const top = { ...big, promo: { ...promo, at: 0, tiles: 7 } };
    await cost(f, top);
    await matchesFresh(f, top, "top");
    const removed = await cost(f, big);
    await matchesFresh(f, big, "removed");
    expect(removed.visited).toBeLessThan(nodes / 6);
    expect(removed.editedCommits).toBe(1);
    expect(removed.fullCommits).toBe(0);
    expect(f.rasters.doubleReleases).toBe(0);
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
});

it("gives a lane that is mounted again the identities its old self had", async () => {
  const f = screenFixture();
  try {
    const promo = { at: 2, tiles: 5, title: "Promo", remount: 0 };
    await f.render({ ...big, promo });
    const nodes = f.scene.nodes.size;
    for (const remount of [1, 2]) {
      const props = { ...big, promo: { ...promo, remount } };
      const again = await cost(f, props);
      // Everything of the lane left and came again in one commit, with the same ids.
      if (planned) expect(again.structuralEdits).toBe(1);
      if (planned) expect(again.visited).toBeLessThan(nodes / 6);
      expect(f.scene.nodes.size).toBe(nodes);
      await matchesFresh(f, props, `remount ${remount}`);
    }
    // And with text that is not what it was.
    const changed = { ...big, promo: { ...promo, remount: 3, title: "Another" } };
    await cost(f, changed);
    await matchesFresh(f, changed, "changed");
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
});

it("tells a lane its rectangle when something that came moved it, and only then", async () => {
  const f = screenFixture();
  const told: string[] = [];
  const onLaneLayout = (lane: number, layout: { x: number; y: number }) =>
    told.push(`${lane}@${layout.y}`);
  try {
    const props: ScreenProps = { ...big, lanes: 4, onLaneLayout };
    await f.render(props);
    expect(told.length).toBe(4);
    told.length = 0;
    // After every lane: nothing that was laid out is anywhere else.
    const after = { ...props, promo: { at: 4, tiles: 3, title: "Promo" } };
    await f.render(after);
    expect(told).toEqual([]);
    await matchesFresh(f, { ...after, onLaneLayout: undefined }, "after the lanes");
    // Among them: the lanes below it are told where they are now, the ones above are not.
    const among = { ...props, promo: { at: 2, tiles: 3, title: "Promo" } };
    await f.render(among);
    expect(told).toEqual(["2@916", "3@1208"]);
    await matchesFresh(f, { ...among, onLaneLayout: undefined }, "among the lanes");
    // And back: they are told again.
    told.length = 0;
    await f.render(props);
    expect(told.length).toBe(2);
    await matchesFresh(f, { ...props, onLaneLayout: undefined }, "removed");
  } finally {
    f.dispose();
  }
});

it("plans what came and was changed again while its commit waited for bitmaps, from the one commit's worth of change", async () => {
  const f = screenFixture();
  try {
    await f.render(big);
    const nodes = f.scene.nodes.size;
    // A lane comes, with text that is drawn as bitmaps, and waits for them.
    const firstRequest = f.rasters.pause();
    f.start({ ...big, promo: { at: 3, tiles: 5, title: "Promo" } });
    await firstRequest;
    expect(f.rasters.pending).toBeGreaterThan(0);
    // The lane's text changes and another tile comes before they arrive.
    const props = { ...big, promo: { at: 3, tiles: 6, title: "Changed" } };
    const plans = { ...fieldPlanStatistics };
    f.start(props);
    f.rasters.resume();
    await f.root.whenCommitted();
    if (planned)
      expect(fieldPlanStatistics.structuralEdits - plans.structuralEdits).toBeGreaterThanOrEqual(1);
    if (planned) expect(fieldPlanStatistics.visited - plans.visited).toBeLessThan(nodes / 4);
    await matchesFresh(f, props, "in flight");
    // And it goes while its replacement waits.
    const replacementRequest = f.rasters.pause();
    f.start({ ...props, promo: { at: 3, tiles: 6, title: "Again" } });
    await replacementRequest;
    const gone = { ...fieldPlanStatistics };
    f.start(big);
    f.rasters.resume();
    await f.root.whenCommitted();
    // Planned from what changed, though some of it changed and went in commits that did not apply.
    if (planned)
      expect(fieldPlanStatistics.structuralEdits - gone.structuralEdits).toBeGreaterThanOrEqual(1);
    if (planned) expect(fieldPlanStatistics.visited - gone.visited).toBeLessThan(nodes / 4);
    await matchesFresh(f, big, "gone");
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.doubleReleases).toBe(0);
});
