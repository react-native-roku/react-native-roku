import { appendFileSync } from "node:fs";
import { expect, it } from "vitest";
import { flexLayoutStatistics } from "../layout/flexLayout";
import { defaultScreen, screenFixture, type ScreenProps } from "./incrementalCommit.fixture";
import { fieldPlanStatistics } from "./root/fieldWalk";

// A profiling aid: RNR_BENCH=1 prints what a small structural commit costs on a large screen.
const bench = process.env.RNR_BENCH ? it : it.skip;

bench(
  "times a small structural commit on a large screen",
  async () => {
    for (const lanes of (process.env.RNR_BENCH_LANES ?? "3,12,24").split(",").map(Number)) {
      const f = screenFixture();
      try {
        const base: ScreenProps = { ...defaultScreen, lanes, perLane: 12 };
        await f.render(base);
        await f.render({ ...base, focused: 1 });
        const times: number[] = [];
        let stats = "";
        for (let i = 0; i < Number(process.env.RNR_BENCH_ITERATIONS ?? 12); i++) {
          const before = { ...fieldPlanStatistics, ...flexLayoutStatistics };
          const t = performance.now();
          await f.render({
            ...base,
            focused: 1,
            ...(process.env.RNR_BENCH_PROMO && i % 2 === 0
              ? { promo: { at: Math.floor(lanes / 2), tiles: 6, title: "Promo" } }
              : {}),
            glow: !process.env.RNR_BENCH_PROMO && i % 2 === 0,
          });
          times.push(performance.now() - t);
          const after = { ...fieldPlanStatistics, ...flexLayoutStatistics };
          stats = JSON.stringify(
            Object.fromEntries(
              Object.keys(after).map((k) => [k, (after as never)[k] - (before as never)[k]]),
            ),
          );
        }
        times.sort((a, b) => a - b);
        appendFileSync(
          process.env.RNR_BENCH!,
          `lanes=${lanes} nodes=${f.scene.nodes.size} median=${times[times.length >> 1].toFixed(1)}ms min=${times[0].toFixed(1)} stats=${stats}\n`,
        );
        expect(times.length).toBeGreaterThan(0);
      } finally {
        f.dispose();
      }
    }
  },
  120_000,
);
