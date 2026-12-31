import { expect, it, vi } from "vitest";
import {
  defaultScreen,
  screenFixture,
  screenIds,
  type ScreenProps,
} from "./incrementalCommit.fixture";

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

it("matches a fresh render when a lane is added, resized, moved and removed", async () => {
  const f = screenFixture();
  try {
    await f.render(big);
    const nodes = f.scene.nodes.size;

    const promo = { at: 3, tiles: 6, title: "Promo" };
    await f.render({ ...big, promo });
    expect(f.scene.nodes.size).toBeGreaterThan(nodes);

    await matchesFresh(f, { ...big, promo }, "added");
    // A tile more in it.
    const wider = { ...big, promo: { ...promo, tiles: 7 } };
    await f.render(wider);

    await matchesFresh(f, wider, "wider");
    // Moved to the top, and then taken away.
    const top = { ...big, promo: { ...promo, at: 0, tiles: 7 } };
    await f.render(top);
    await matchesFresh(f, top, "top");
    await f.render(big);
    await matchesFresh(f, big, "removed");
    expect(f.scene.nodes.size).toBe(nodes);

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
      await f.render(props);
      // Everything of the lane left and came again in one commit, with the same ids.

      expect(f.scene.nodes.size).toBe(nodes);
      await matchesFresh(f, props, `remount ${remount}`);
    }
    // And with text that is not what it was.
    const changed = { ...big, promo: { ...promo, remount: 3, title: "Another" } };
    await f.render(changed);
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

    // A lane comes, with text that is drawn as bitmaps, and waits for them.
    const firstRequest = f.rasters.pause();
    f.start({ ...big, promo: { at: 3, tiles: 5, title: "Promo" } });
    await firstRequest;
    expect(f.rasters.pending).toBeGreaterThan(0);
    // The lane's text changes and another tile comes before they arrive.
    const props = { ...big, promo: { at: 3, tiles: 6, title: "Changed" } };
    f.start(props);
    f.rasters.resume();
    await f.root.whenCommitted();

    await matchesFresh(f, props, "in flight");
    // And it goes while its replacement waits.
    const replacementRequest = f.rasters.pause();
    f.start({ ...props, promo: { at: 3, tiles: 6, title: "Again" } });
    await replacementRequest;
    f.start(big);
    f.rasters.resume();
    await f.root.whenCommitted();
    // Planned from what changed, though some of it changed and went in commits that did not apply.

    await matchesFresh(f, big, "gone");
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.doubleReleases).toBe(0);
});
