import { expect, it } from "vitest";
import {
  defaultScreen,
  screenFixture,
  screenIds,
  type ScreenProps,
} from "./incrementalCommit.fixture";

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

it("bounds scene operations when one poster changes", async () => {
  const f = screenFixture();
  try {
    await f.render(big);
    const nodes = [...f.scene.nodes.values()];
    const maskGates = nodes.filter(({ type }) => type === "maskGroup").length;
    // The fixture still exercises the same draw inputs after its gates become logical.
    expect(nodes.length + maskGates).toBeGreaterThan(500);
    expect(nodes.filter(({ fields }) => /^card-\d+$/.test(String(fields.id)))).toHaveLength(
      big.lanes * big.perLane,
    );
    const before = f.scene.operations.length;
    await f.render({ ...big, sources: { 4: "other.jpg" } });
    expect(f.scene.operations.length - before).toBeLessThan(40);
    await matchesFresh(f, { ...big, sources: { 4: "other.jpg" } }, "one source");
    // Several at once, in several lanes.
    await f.render({ ...big, sources: { 4: "a.jpg", 13: "b.jpg", 40: "c.jpg" } });

    await matchesFresh(f, { ...big, sources: { 4: "a.jpg", 13: "b.jpg", 40: "c.jpg" } }, "three");
    // And back to what it was.
    await f.render(big);
    await matchesFresh(f, big, "back");
    expect(f.rasters.doubleReleases).toBe(0);
  } finally {
    f.dispose();
  }
});

it("keeps background geometry correct when borders change", async () => {
  const f = screenFixture();
  try {
    let props: ScreenProps = { ...big, borderWidth: 0 };
    await f.render(props);
    // Every card gains its border sides.
    props = { ...props, borderWidth: 3 };
    await f.render(props);

    await matchesFresh(f, props, "borders gained");
    props = { ...props, borderWidth: 0 };
    await f.render(props);
    await matchesFresh(f, props, "borders lost");
    // The hero's glow is an element with a background; its parent keeps its layout.
    props = { ...props, glow: true };
    await f.render(props);
    await matchesFresh(f, props, "glow");
  } finally {
    f.dispose();
  }
});

it("matches a fresh render when adding or removing a laid-out glow", async () => {
  const f = screenFixture();
  try {
    await f.render(big);
    await f.render({ ...big, glow: true });

    await matchesFresh(f, { ...big, glow: true }, "glow added");
    await f.render({ ...big, glow: false });

    await matchesFresh(f, { ...big, glow: false }, "glow removed");
  } finally {
    f.dispose();
  }
});

it("plans an image that changed while the commit before it waited for its bitmaps", async () => {
  const f = screenFixture({ deferRasters: true });
  try {
    const pump = async (work: Promise<unknown>) => {
      do {
        f.rasters.resolve("newest-first");
        await f.settlePaint();
      } while (f.rasters.pending);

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
