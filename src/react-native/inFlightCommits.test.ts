import { expect, it } from "vitest";
import { flexLayoutStatistics } from "../layout/flexLayout";
import {
  defaultScreen,
  screenFixture,
  screenIds,
  type ScreenProps,
} from "./incrementalCommit.fixture";
import { fieldPlanStatistics } from "./root/fieldWalk";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

type Fixture = ReturnType<typeof screenFixture>;

/** Answer bitmap requests as they arrive until the work has finished. */
async function pumped<T>(f: Fixture, work: Promise<T>): Promise<T> {
  let done = false;
  const result = work.finally(() => (done = true));
  result.catch(() => undefined);
  if (planned) {
    while (!done) {
      f.rasters.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } else {
    // Give the latest slot its bitmap before older in-flight slots.
    do {
      f.rasters.resolve("newest-first");
      await f.settlePaint();
    } while (f.rasters.pending);
  }
  return result;
}

async function matchesFresh(f: Fixture, props: ScreenProps, step: string) {
  const fresh = screenFixture();
  try {
    await fresh.render(props);
    expect(f.snapshot(), step).toEqual(fresh.snapshot());
    expect(f.placements(screenIds(props)), step).toEqual(fresh.placements(screenIds(props)));
  } finally {
    fresh.dispose();
  }
}

/** Start a commit and let it get as far as waiting for its bitmaps. */
async function startPending(f: Fixture, props: ScreenProps) {
  f.start(props);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const big: ScreenProps = { ...defaultScreen, lanes: 6, perLane: 8 };

it("plans a commit that arrives while the one before it waits for bitmaps from what changed, not in full", async () => {
  const f = screenFixture({ deferRasters: true });
  try {
    await pumped(f, f.render(big));
    const nodes = f.scene.nodes.size;
    expect(nodes).toBeGreaterThan(300);
    // The first commit asks for a new bitmap and waits for it.
    let props: ScreenProps = { ...big, titles: { 3: "First change" } };
    await startPending(f, props);
    expect(f.rasters.pending).toBeGreaterThan(0);
    const plans = { ...fieldPlanStatistics },
      flex = { ...flexLayoutStatistics };
    // The next one replaces it before the bitmap arrives, and changes something else.
    props = { ...props, focused: 14, labels: { 30: "A label" } };
    await pumped(f, (f.start(props), f.root.whenCommitted()));
    // Planned from the committed walk, with what both commits changed.
    if (planned) expect(fieldPlanStatistics.sparse - plans.sparse).toBeGreaterThanOrEqual(1);
    if (planned) expect(fieldPlanStatistics.visited - plans.visited).toBeLessThan(nodes / 4);
    if (planned) expect(flexLayoutStatistics.nodes - flex.nodes).toBe(0);
    await matchesFresh(f, props, "in flight");
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.doubleReleases).toBe(0);
});

it("keeps what the first commit changed when the second one changes it back or elsewhere", async () => {
  const f = screenFixture({ deferRasters: true });
  try {
    let props: ScreenProps = { ...big };
    await pumped(f, f.render(props));
    // First: card 3's title and hero opacity. Second: card 3's title as it was, and focus.
    await startPending(f, {
      ...props,
      titles: { 3: "Changed" },
      hero: { ...props.hero, opacity: 0.5 },
    });
    props = { ...props, focused: 5 };
    await pumped(f, (f.start(props), f.root.whenCommitted()));
    await matchesFresh(f, props, "changed back");
    // Third commit in flight on top of two.
    await startPending(f, { ...props, titles: { 7: "Seven" } });
    await startPending(f, { ...props, titles: { 7: "Seven" }, borderColor: "#ffcc00" });
    props = { ...props, titles: { 7: "Seven" }, borderColor: "#ffcc00", focused: 9 };
    await pumped(f, (f.start(props), f.root.whenCommitted()));
    await matchesFresh(f, props, "three");
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.doubleReleases).toBe(0);
});

/** A small deterministic generator. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const words = ["Nacre", "Ibis", "A longer title of words", "Q", "x".repeat(40)];

it.each(Array.from({ length: Number(process.env.RNR_FUZZ_SEEDS ?? 6) }, (_, index) => index + 1))(
  "equals a fresh render when commits overtake each other in flight (seed %i)",
  async (seed) => {
    const next = random(seed);
    const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
    const f = screenFixture({ deferRasters: true });
    try {
      let props: ScreenProps = { ...defaultScreen, lanes: 2, perLane: 6 };
      await pumped(f, f.render(props));
      for (let step = 0; step < 10; step++) {
        const commits = 1 + Math.floor(next() * 3);
        const names: string[] = [];
        for (let c = 0; c < commits; c++) {
          const card = Math.floor(next() * 12);
          switch (Math.floor(next() * 9)) {
            case 7:
              props = props.promo
                ? { ...props, promo: undefined }
                : {
                    ...props,
                    promo: {
                      at: Math.floor(next() * 3),
                      tiles: 2 + (card % 4),
                      title: pick(words),
                    },
                  };
              names.push("promo");
              break;
            case 8:
              props = props.promo
                ? {
                    ...props,
                    promo: {
                      ...props.promo,
                      ...(card % 2 ? { tiles: 1 + (card % 5) } : { title: pick(words) }),
                    },
                  }
                : { ...props, sources: { ...props.sources, [card]: `s-${card % 3}.jpg` } };
              names.push("promo tiles or source");
              break;
            case 0:
              props = { ...props, focused: card };
              names.push(`focus ${card}`);
              break;
            case 1:
              props = { ...props, titles: { ...props.titles, [card]: pick(words) } };
              names.push(`title ${card}`);
              break;
            case 2:
              props = { ...props, labels: { ...props.labels, [card]: pick(words) } };
              names.push(`label ${card}`);
              break;
            case 3:
              props = { ...props, dimmed: { ...props.dimmed, [card]: next() < 0.5 } };
              names.push(`dim ${card}`);
              break;
            case 4:
              props = { ...props, hero: { ...props.hero, title: pick(words) } };
              names.push("hero title");
              break;
            case 5:
              props = { ...props, glow: !props.glow };
              names.push("glow");
              break;
            default:
              props = { ...props, scales: { ...props.scales, [card]: pick([1, 1.2]) } };
              names.push(`scale ${card}`);
          }
          // All but the last wait for their bitmaps.
          if (c < commits - 1) await startPending(f, props);
        }
        await pumped(f, (f.start(props), f.root.whenCommitted()));
        await matchesFresh(f, props, `seed ${seed} step ${step}: ${names.join(", ")}`);
      }
    } finally {
      f.dispose();
    }
    expect(f.rasters.live).toBe(0);
    expect(f.rasters.doubleReleases).toBe(0);
  },
  60_000,
);
