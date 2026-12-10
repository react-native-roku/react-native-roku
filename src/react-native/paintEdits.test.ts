import { expect, it } from "vitest";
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

type Fixture = ReturnType<typeof screenFixture>;

const big: ScreenProps = { ...defaultScreen, lanes: 6, perLane: 8 };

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

/** What one render cost. */
async function cost(f: Fixture, props: ScreenProps) {
  const plans = { ...fieldPlanStatistics },
    flex = { ...flexLayoutStatistics },
    writes = f.scene.operations.length,
    acquired = f.rasters.acquired,
    committed = { ...sceneCommitStatistics };
  await f.render(props);
  return {
    fullCommits: sceneCommitStatistics.full - committed.full,
    editedCommits: sceneCommitStatistics.edited - committed.edited,
    plans: fieldPlanStatistics.plans - plans.plans,
    sparse: fieldPlanStatistics.sparse - plans.sparse,
    paintEdits: fieldPlanStatistics.paintEdits - plans.paintEdits,
    visited: fieldPlanStatistics.visited - plans.visited,
    nodes: flexLayoutStatistics.nodes - flex.nodes,
    solves: flexLayoutStatistics.solves - flex.solves,
    measures: flexLayoutStatistics.measures - flex.measures,
    acquired: f.rasters.acquired - acquired,
    writes: f.scene.operations.slice(writes).length,
  };
}

it("plans a new image from the card it is in, not the screen", async () => {
  const f = screenFixture();
  try {
    await f.render(big);
    const nodes = [...f.scene.nodes.values()];
    const maskGates = planned ? 0 : nodes.filter(({ type }) => type === "maskGroup").length;
    // The fixture still exercises the same draw inputs after its gates become logical.
    expect(nodes.length + maskGates).toBeGreaterThan(500);
    expect(nodes.filter(({ fields }) => /^card-\d+$/.test(String(fields.id)))).toHaveLength(
      big.lanes * big.perLane,
    );
    // A card's poster is a new element when its source changes.
    const swapped = await cost(f, { ...big, sources: { 4: "other.jpg" } });
    if (planned) expect(swapped.paintEdits).toBe(1);
    if (planned) expect(swapped.sparse).toBe(1);
    if (planned) expect(swapped.plans).toBe(1);
    // The poster that came and the one that went are written; the screen is not visited.
    if (planned) expect(swapped.editedCommits).toBe(1);
    if (planned) expect(swapped.fullCommits).toBe(0);
    if (planned) expect(swapped.solves).toBe(0);
    if (planned) expect(swapped.nodes).toBe(0);
    if (planned) expect(swapped.measures).toBe(0);
    if (planned) expect(swapped.visited).toBeLessThan(20);
    // A new poster and an old one that went: a few writes, not the screen's.
    if (planned) expect(swapped.writes).toBeLessThan(40);
    await matchesFresh(f, { ...big, sources: { 4: "other.jpg" } }, "one source");
    // Several at once, in several lanes.
    const several = await cost(f, { ...big, sources: { 4: "a.jpg", 13: "b.jpg", 40: "c.jpg" } });
    if (planned) expect(several.paintEdits).toBe(1);
    if (planned) expect(several.visited).toBeLessThan(60);
    await matchesFresh(f, { ...big, sources: { 4: "a.jpg", 13: "b.jpg", 40: "c.jpg" } }, "three");
    // And back to what it was.
    await cost(f, big);
    await matchesFresh(f, big, "back");
    expect(f.rasters.doubleReleases).toBe(0);
  } finally {
    f.dispose();
  }
});

it("plans borders and a background that come and go from the elements that have them", async () => {
  const f = screenFixture();
  try {
    let props: ScreenProps = { ...big, borderWidth: 0 };
    await f.render(props);
    // Every card gains its border sides.
    props = { ...props, borderWidth: 3 };
    const gained = await cost(f, props);
    expect(gained.nodes).toBe(0);
    expect(gained.measures).toBe(0);
    await matchesFresh(f, props, "borders gained");
    props = { ...props, borderWidth: 0 };
    await cost(f, props);
    await matchesFresh(f, props, "borders lost");
    // The hero's glow is an element with a background; its parent keeps its layout.
    props = { ...props, glow: true };
    await cost(f, props);
    await matchesFresh(f, props, "glow");
  } finally {
    f.dispose();
  }
});

it("does not use a paint edit for a commit that adds or removes anything laid out", async () => {
  const f = screenFixture();
  try {
    await f.render(big);
    const added = await cost(f, { ...big, glow: true });
    expect(added.paintEdits).toBe(0);
    await matchesFresh(f, { ...big, glow: true }, "glow added");
    const removed = await cost(f, { ...big, glow: false });
    expect(removed.paintEdits).toBe(0);
    await matchesFresh(f, { ...big, glow: false }, "glow removed");
  } finally {
    f.dispose();
  }
});

it("plans an image that changed while the commit before it waited for its bitmaps", async () => {
  const f = screenFixture({ deferRasters: true });
  try {
    const pump = async (work: Promise<unknown>) => {
      let done = false;
      void work.finally(() => (done = true));
      if (planned) {
        while (!done) {
          f.rasters.resolve();
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } else {
        do {
          f.rasters.resolve("newest-first");
          await f.settlePaint();
        } while (f.rasters.pending);
      }
      await work;
    };
    await pump(f.render(big));
    f.start({ ...big, titles: { 3: "First change" } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(f.rasters.pending).toBeGreaterThan(0);
    const props = { ...big, titles: { 3: "First change" }, sources: { 9: "swapped.jpg" } };
    f.start(props);
    await pump(f.root.whenCommitted());
    await matchesFresh(f, props, "in flight");
    const again = { ...props, sources: { 9: "swapped.jpg", 10: "again.jpg" } };
    await pump(f.render(again));
    await matchesFresh(f, again, "after");
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.doubleReleases).toBe(0);
});
