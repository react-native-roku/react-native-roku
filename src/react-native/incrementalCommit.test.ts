import { expect, it } from "vitest";
import { fieldPlanStatistics } from "./root/fieldWalk";
import {
  defaultScreen,
  screenFixture,
  screenIds,
  type ScreenProps,
} from "./incrementalCommit.fixture";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

type Fixture = ReturnType<typeof screenFixture>;

/** A fresh root rendering the same props from scratch is the reference. */
async function reference(props: ScreenProps) {
  const fresh = screenFixture();
  try {
    await fresh.render(props);
    return { snapshot: fresh.snapshot(), placements: fresh.placements(screenIds(props)) };
  } finally {
    fresh.dispose();
  }
}

/** Every bitmap a node shows is still held, and every held bitmap is shown. */
function expectLeasesBalanced(f: Fixture) {
  let shown = 0;
  for (const node of f.scene.nodes.values())
    for (const field of ["uri", "maskUri", "rnrBitmap"] as const) {
      const value = node.fields[field];
      const uri = field === "rnrBitmap" ? (value as { uri?: string } | undefined)?.uri : value;
      if (!f.rasters.isProvided(uri)) continue;
      shown++;
      expect(f.rasters.isReleased(uri), `${node.type} ${String(node.fields.id)} ${field}`).toBe(
        false,
      );
    }
  expect(f.rasters.live).toBe(shown);
  expect(f.rasters.doubleReleases).toBe(0);
}

async function expectMatchesFresh(f: Fixture, props: ScreenProps, step: string) {
  const expected = await reference(props);
  expect(f.snapshot(), step).toEqual(expected.snapshot);
  expect(f.placements(screenIds(props)), step).toEqual(expected.placements);
  expectLeasesBalanced(f);
}

/** The limit of a test only ends a hang: each does a fixed amount of work, whatever the load. */
const hangLimit = 600_000;

const base = defaultScreen;
const steps: ReadonlyArray<readonly [string, (props: ScreenProps) => ScreenProps]> = [
  ["focus card 1", (p) => ({ ...p, focused: 1 })],
  ["focus card 9", (p) => ({ ...p, focused: 9 })],
  ["border color", (p) => ({ ...p, borderColor: "#ffcc00" })],
  ["border width", (p) => ({ ...p, borderWidth: 5 })],
  ["raster title text", (p) => ({ ...p, titles: { ...p.titles, 3: "Another title" } })],
  [
    "several raster titles at once",
    (p) => ({ ...p, titles: { ...p.titles, 1: "One", 5: "Five", 10: "Ten", 20: "Twenty" } }),
  ],
  ["empty raster title", (p) => ({ ...p, titles: { ...p.titles, 3: "" } })],
  ["raster title back", (p) => ({ ...p, titles: { ...p.titles, 3: "Back again" } })],
  ["long raster title", (p) => ({ ...p, titles: { ...p.titles, 3: "x".repeat(60) } })],
  [
    "label text",
    (p) => ({ ...p, labels: { ...p.labels, 2: "A much longer label that wraps over lines" } }),
  ],
  ["hero title", (p) => ({ ...p, hero: { ...p.hero, title: "A new hero title" } })],
  [
    "hero label wraps and moves the mixed lines below it",
    (p) => ({ ...p, hero: { ...p.hero, label: "A very long hero label ".repeat(10) } }),
  ],
  ["hero label", (p) => ({ ...p, hero: { ...p.hero, label: "Shorter" } })],
  ["hero mixed text", (p) => ({ ...p, hero: { ...p.hero, accent: "a longer accent" } })],
  ["hero opacity", (p) => ({ ...p, hero: { ...p.hero, opacity: 0.5 } })],
  ["dim a card", (p) => ({ ...p, dimmed: { ...p.dimmed, 7: true } })],
  ["scale a card alone", (p) => ({ ...p, scales: { ...p.scales, 6: 1.2 } })],
  ["scroll a lane", (p) => ({ ...p, scroll: { ...p.scroll, 1: -120 } })],
  [
    "scroll it further while focusing",
    (p) => ({ ...p, focused: 12, scroll: { ...p.scroll, 1: -300 } }),
  ],
  ["scale it back", (p) => ({ ...p, scales: { ...p.scales, 6: 1 } })],
  ["card radius", (p) => ({ ...p, radius: 14 })],
  ["add glow", (p) => ({ ...p, glow: true })],
  ["new poster source", (p) => ({ ...p, sources: { ...p.sources, 4: "other.jpg" } })],
  ["remove glow", (p) => ({ ...p, glow: false })],
  ["focus card 0 with new text", (p) => ({ ...p, focused: 0, titles: { ...p.titles, 0: "Zero" } })],
];

it(
  "matches a fresh render after each kind of non-structural change",
  async () => {
    const f = screenFixture();
    try {
      let props = base;
      await f.render(props);
      await expectMatchesFresh(f, props, "initial");
      const sparse = fieldPlanStatistics.sparse;
      for (const [name, change] of steps) {
        props = change(props);
        await f.render(props);
        await expectMatchesFresh(f, props, name);
        // A full native refresh finds nothing the incremental commit left stale.
        const incremental = f.snapshot();
        f.root.refreshNative();
        await f.root.whenCommitted();
        await f.settlePaint();
        expect(f.snapshot(), `${name} after a refresh`).toEqual(incremental);
        expectLeasesBalanced(f);
      }
      if (planned) expect(fieldPlanStatistics.sparse - sparse).toBeGreaterThan(steps.length / 2);
    } finally {
      f.dispose();
    }
    expect(f.rasters.live).toBe(0);
    expect(f.rasters.doubleReleases).toBe(0);
    expect(f.scene.nodes.size).toBe(1);
  },
  hangLimit,
);

it(
  "matches a fresh render when the same changes arrive without stable fonts",
  async () => {
    const f = screenFixture({ stableFont: false });
    try {
      let props = base;
      await f.render(props);
      for (const [name, change] of steps) {
        props = change(props);
        await f.render(props);
        await expectMatchesFresh(f, props, name);
      }
    } finally {
      f.dispose();
    }
    expect(f.rasters.live).toBe(0);
  },
  hangLimit,
);

/** Small deterministic generator, so a failing seed can be replayed. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const words = [
  "Nacre",
  "Ibis",
  "A longer title of words",
  "Q",
  "Silver thermometers",
  "x".repeat(40),
];
const colors = ["#ffffff", "#ffcc00", "#00ffcc", "#ff0044"];

function mutate(props: ScreenProps, next: () => number): [string, ScreenProps] {
  const cards = props.lanes * props.perLane;
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  const card = Math.floor(next() * cards);
  // RNR_FUZZ_STRUCTURAL=0.6 makes most changes structural, for a longer search of them.
  const structural = next() < Number(process.env.RNR_FUZZ_STRUCTURAL ?? 0);
  switch (structural ? 10 : Math.floor(next() * 12)) {
    case 0:
      return [`focus ${card}`, { ...props, focused: card }];
    case 1:
      return ["border color", { ...props, borderColor: pick(colors) }];
    case 2:
      return ["border width", { ...props, borderWidth: pick([2, 3, 4, 6]) }];
    case 3:
      return [`title ${card}`, { ...props, titles: { ...props.titles, [card]: pick(words) } }];
    case 4:
      return [`label ${card}`, { ...props, labels: { ...props.labels, [card]: pick(words) } }];
    case 5:
      return [`dim ${card}`, { ...props, dimmed: { ...props.dimmed, [card]: next() < 0.5 } }];
    case 6:
      return ["hero title", { ...props, hero: { ...props.hero, title: pick(words) } }];
    case 7:
      return ["hero label", { ...props, hero: { ...props.hero, label: pick(words) } }];
    case 8:
      return ["hero opacity", { ...props, hero: { ...props.hero, opacity: pick([1, 0.7, 0.4]) } }];
    case 9:
      return [
        `scale ${card}`,
        { ...props, scales: { ...props.scales, [card]: pick([1, 1.1, 1.25]) } },
      ];
    case 11:
      return next() < 0.15
        ? [
            `scroll`,
            { ...props, scroll: { ...props.scroll, [card % props.lanes]: pick([0, -100, -250]) } },
          ]
        : next() < 0.3
          ? ["hero accent", { ...props, hero: { ...props.hero, accent: pick(words) } }]
          : ["radius", { ...props, radius: pick([6, 10, 14]) }];
    default: {
      // Structural changes keep the incremental path honest about falling back.
      const which = next();
      if (which < 0.3) return ["glow", { ...props, glow: !props.glow }];
      if (which < 0.6) {
        // A lane that comes, moves, changes its tiles or its text, and goes.
        const promo = props.promo;
        const kind = Math.floor(next() * 4);
        if (!promo || kind === 3)
          return promo
            ? ["promo gone", { ...props, promo: undefined }]
            : [
                "promo",
                {
                  ...props,
                  promo: {
                    at: Math.floor(next() * (props.lanes + 1)),
                    tiles: 2 + Math.floor(next() * 5),
                    title: pick(words),
                  },
                },
              ];
        if (kind === 0)
          return [
            "promo moves",
            { ...props, promo: { ...promo, at: Math.floor(next() * (props.lanes + 1)) } },
          ];
        if (kind === 1)
          return [
            "promo tiles",
            { ...props, promo: { ...promo, tiles: 1 + Math.floor(next() * 6) } },
          ];
        return ["promo text", { ...props, promo: { ...promo, title: pick(words) } }];
      }
      return [
        `source ${card}`,
        { ...props, sources: { ...props.sources, [card]: `s-${Math.floor(next() * 5)}.jpg` } },
      ];
    }
  }
}

it.each(Array.from({ length: Number(process.env.RNR_FUZZ_SEEDS ?? 12) }, (_, index) => index + 1))(
  "matches a fresh render across a random sequence of changes (seed %i)",
  async (seed) => {
    const next = random(seed);
    const f = screenFixture();
    try {
      let props: ScreenProps = { ...base, lanes: 2, perLane: 5 };
      await f.render(props);
      const sparse = fieldPlanStatistics.sparse;
      for (let step = 0; step < 14; step++) {
        const names: string[] = [];
        // Occasionally several edits land in one React commit.
        for (let edit = next() < 0.3 ? 2 : 1; edit > 0; edit--) {
          const [name, changed] = mutate(props, next);
          names.push(name);
          props = changed;
        }
        await f.render(props);
        await expectMatchesFresh(f, props, `seed ${seed} step ${step}: ${names.join(", ")}`);
      }
      // Most commits are non-structural, so the sequence must have exercised
      // the incremental path and not only the full one.
      if (planned) expect(fieldPlanStatistics.sparse - sparse).toBeGreaterThan(5);
    } finally {
      f.dispose();
    }
    expect(f.rasters.live).toBe(0);
    expect(f.rasters.doubleReleases).toBe(0);
  },
  hangLimit,
);
