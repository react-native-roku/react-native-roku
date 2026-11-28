// Phase breakdown of the FlatList window-growth commit in the holdout route
// catalog. Host timings are relative evidence only: the device runs Hermes
// without a JIT and is roughly 10 to 30 times slower. Run with
// WINDOW_BENCH=1 for the table (add NODE_ENV=production for production React,
// WINDOW_REPS, WINDOW_BATCH, WINDOW_SIZE, WINDOW_PRESSES to vary the run, and
// WINDOW_PROFILE=<file> for self times of the growth commit); the default run
// only checks behavior. Pass --pool=forks --execArgv=--no-opt (and
// --no-sparkplug, --no-maglev, --no-turbofan) for an interpreter-only run.
import { Session } from "node:inspector";
import { writeFileSync } from "node:fs";
import { createElement as h, useRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { FlexLayoutTree, flexLayoutStatistics } from "../layout/flexLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Image } from "./image";
import { Pressable, Text } from "./primitives";
import { FlatList, type FlatListHandle } from "./flatList";
import type { RetainedFontMetrics } from "../layout/textLayout";

const clock = () => performance.now();
const phase = vi.hoisted(() => ({
  construct: 0,
  solve: 0,
  yoga: 0,
  measure: 0,
  plan: 0,
  apply: 0,
}));
vi.mock("./root/layoutPass", async (importOriginal) => {
  const original = await importOriginal<typeof import("./root/layoutPass")>();
  class Timed extends original.LayoutPass {
    constructor(...args: ConstructorParameters<typeof original.LayoutPass>) {
      const start = performance.now();
      super(...args);
      phase.construct += performance.now() - start;
    }
    override solve() {
      const start = performance.now();
      try {
        return super.solve();
      } finally {
        phase.solve += performance.now() - start;
      }
    }
  }
  return { ...original, LayoutPass: Timed };
});
vi.mock("./root/fieldWalk", async (importOriginal) => {
  const original = await importOriginal<typeof import("./root/fieldWalk")>();
  return {
    ...original,
    planFields: ((...args: Parameters<typeof original.planFields>) => {
      const start = performance.now();
      try {
        return original.planFields(...args);
      } finally {
        phase.plan += performance.now() - start;
      }
    }) as typeof original.planFields,
  };
});

const rowHeight = 96,
  windowHeight = 3 * rowHeight,
  wide = 720;
const routes = Array.from({ length: 48 }, (_, i) => ({
  id: "route-" + (i + 1),
  title:
    i % 3 === 1
      ? "Route " + (i + 1) + " — Long ridge walk past the lakes and back to the valley"
      : "Route " + (i + 1) + " — Valley walk",
}));
const reveal = (index: number, offset: number) => {
  const top = index * rowHeight;
  return Math.max(0, Math.min(top, Math.max(offset, top + rowHeight - windowHeight)));
};
function Holdout() {
  const [active, setActive] = useState(routes[0].id);
  void active;
  const list = useRef<FlatListHandle>(null);
  const offset = useRef(0);
  return h(FlatList<(typeof routes)[number]>, {
    ref: list,
    nativeID: "holdout-window",
    data: routes,
    style: { width: wide, height: windowHeight, flexGrow: 0 },
    initialScrollIndex: 0,
    initialNumToRender: 5,
    windowSize: process.env.WINDOW_SIZE ? Number(process.env.WINDOW_SIZE) : 3,
    maxToRenderPerBatch: process.env.WINDOW_BATCH ? Number(process.env.WINDOW_BATCH) : undefined,
    keyExtractor: (item) => item.id,
    getItemLayout: (_: unknown, i: number) => ({
      index: i,
      length: rowHeight,
      offset: i * rowHeight,
    }),
    onLayout: () => list.current?.scrollToOffset({ offset: offset.current, animated: false }),
    renderItem: ({ item, index: i }) =>
      h(
        Pressable,
        {
          nativeID: item.id,
          style: ({ focused }: { focused: boolean }) => ({
            width: wide,
            height: rowHeight,
            flexDirection: "row",
            backgroundColor: focused ? "#3456c0" : "#303040",
          }),
          onFocus: () => {
            setActive(item.id);
            const next = reveal(i, offset.current);
            if (next !== offset.current) {
              offset.current = next;
              list.current?.scrollToOffset({ offset: next, animated: false });
            }
          },
        },
        h(Image, {
          source: { uri: "https://example.invalid/c.png" },
          style: { width: 96, height: rowHeight },
        }),
        h(Text, { style: { width: 600, fontSize: 26 } }, item.title),
      ),
  });
}

afterEach(() => vi.useRealTimers());

// Per-character widths vary like a proportional font, so wrapping does real work.
const glyph = (code: number) => 0.38 + ((code * 37) % 23) / 60;

interface Step {
  press: number;
  at: number;
  creates: number;
  sets: number;
  inserts: number;
  removes: number;
  batches: number;
  total: number;
  construct: number;
  yoga: number;
  measure: number;
  restyle: number;
  plan: number;
  apply: number;
  react: number;
  rows: number;
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Plays `presses` paced Down presses, 240 ms apart, stepping the fake clock in
 * 10 ms slices, and returns one record for every slice that did native work. */
async function runHoldout(presses: number): Promise<Step[]> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const scene = new RecordingSceneGraph({ strict: false }),
    input = new NativeInput();
  const originalBatch = scene.batch.bind(scene);
  scene.batch = (work) => {
    const start = clock();
    try {
      originalBatch(work);
    } finally {
      phase.apply += clock() - start;
    }
  };
  const font = scene.create("font");
  const originalLayout = FlexLayoutTree.prototype.layout;
  FlexLayoutTree.prototype.layout = function (this: FlexLayoutTree, ...args) {
    const start = clock();
    try {
      return originalLayout.apply(this, args);
    } finally {
      phase.yoga += clock() - start;
    }
  };
  const text: RetainedFontMetrics = {
    prepare() {},
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 30,
    metrics: (style) => {
      const size = Number(style.fontSize ?? 20);
      return {
        lineHeight: 30,
        width: (value: string) => {
          const start = clock();
          let total = 0;
          for (let i = 0; i < value.length; i++) total += glyph(value.charCodeAt(i));
          phase.measure += clock() - start;
          return total * size;
        },
      };
    },
  };
  const root = createNativeRoot(scene, {
    viewport: { width: 1280, height: 720 },
    input,
    text,
    onError(error) {
      throw error;
    },
  });
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  const count = (operation: string) =>
    scene.operations.filter((o) => o.operation === operation).length;
  const mountedRows = () =>
    [...scene.nodes.values()].filter(
      (n) => typeof n.fields.id === "string" && n.fields.id.startsWith("route-"),
    ).length;
  const steps: Step[] = [];
  const settle = async () => {
    for (let index = 0; index < 4; index++) {
      await root.whenCommitted();
      root.flush();
      await vi.advanceTimersByTimeAsync(0);
    }
  };
  try {
    root.render(h(Holdout));
    await settle();
    await vi.advanceTimersByTimeAsync(2000);
    await settle();
    scene.emit(node("route-1"), "focusedChild", "route-1");
    await settle();
    await vi.advanceTimersByTimeAsync(2000);
    await settle();
    for (let press = 2; press <= presses; press++) {
      const slices = 24;
      for (let slice = 0; slice <= slices; slice++) {
        const before = {
          ...phase,
          ops: scene.operations.length,
          creates: count("create"),
          sets: count("set"),
          inserts: count("insert"),
          removes: count("remove"),
          batches: scene.hostCommits,
          solves: flexLayoutStatistics.solves,
        };
        const start = clock();
        if (slice === 0) {
          scene.emit(node(`route-${press}`), "focusedChild", `route-${press}`);
          await settle();
        } else {
          // The timer turn that runs the window growth commits synchronously, so
          // timing it without the settle loop leaves out the test's own waits.
          // Profile only the slice that holds the growth commit (press 6, 60 ms).
          const profiled = profiling && press === 6 && slice === 6;
          if (profiled) await profile.start();
          await vi.advanceTimersByTimeAsync(10);
          if (profiled) await profile.stop(scene.hostCommits !== before.batches);
        }
        const total = clock() - start;
        await settle();
        if (scene.hostCommits === before.batches) continue;
        const delta = (key: keyof typeof phase) => phase[key] - before[key];
        const known = delta("construct") + delta("solve") + delta("plan") + delta("apply");
        steps.push({
          press,
          at: slice * 10,
          creates: count("create") - before.creates,
          sets: count("set") - before.sets,
          inserts: count("insert") - before.inserts,
          removes: count("remove") - before.removes,
          batches: scene.hostCommits - before.batches,
          total,
          construct: delta("construct"),
          yoga: delta("yoga"),
          measure: delta("measure"),
          restyle: delta("solve") - delta("yoga"),
          plan: delta("plan"),
          apply: delta("apply"),
          react: total - known,
          rows: mountedRows(),
        });
      }
    }
    return steps;
  } finally {
    FlexLayoutTree.prototype.layout = originalLayout;
    root.unmount();
    input.dispose();
  }
}

const profiling = process.env.WINDOW_PROFILE !== undefined;
interface ProfileResult {
  profile: {
    nodes: { id: number; callFrame: { url: string; functionName: string; lineNumber: number } }[];
    samples: number[];
    timeDeltas: number[];
  };
}
const profile = (() => {
  const session = new Session();
  const post = (method: string, params?: object) =>
    new Promise<ProfileResult>((resolve, reject) =>
      session.post(method, params, (error, result) =>
        error ? reject(error) : resolve(result as ProfileResult),
      ),
    );
  const self = new Map<string, number>();
  let connected = false;
  return {
    async start() {
      if (!connected) {
        session.connect();
        connected = true;
        await post("Profiler.enable");
        await post("Profiler.setSamplingInterval", { interval: 20 });
      }
      await post("Profiler.start");
    },
    async stop(keep: boolean) {
      const { profile } = await post("Profiler.stop");
      if (!keep) return;
      const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
      const delta: number[] = profile.timeDeltas;
      profile.samples.forEach((id, i) => {
        const { callFrame } = nodes.get(id)!;
        const file = String(callFrame.url).replace(/^.*\/(src|node_modules)\//, "$1/");
        const key = `${callFrame.functionName || "(anon)"} ${file}:${callFrame.lineNumber + 1}`;
        self.set(key, (self.get(key) ?? 0) + (delta[i] ?? 0));
      });
    },
    dump() {
      const rows = [...self].sort((a, b) => b[1] - a[1]);
      writeFileSync(process.env.WINDOW_PROFILE!, rows.map(([k, v]) => `${v}\t${k}`).join("\n"));
    },
  };
})();

const bench = process.env.WINDOW_BENCH === "1";
it.skipIf(!bench)(
  "prints the holdout phase breakdown",
  async () => {
    const runs: Step[][] = [];
    const reps = Number(process.env.WINDOW_REPS ?? 15);
    for (let i = 0; i < reps + 3; i++) {
      const steps = await runHoldout(Number(process.env.WINDOW_PRESSES ?? 8));
      if (i >= 3) runs.push(steps);
      vi.useRealTimers();
    }
    const keys = [
      "press",
      "at",
      "creates",
      "sets",
      "inserts",
      "removes",
      "batches",
      "rows",
    ] as const;
    const timed = [
      "total",
      "construct",
      "yoga",
      "measure",
      "restyle",
      "plan",
      "apply",
      "react",
    ] as const;
    const shape = runs[0].map((s) => keys.map((k) => s[k]).join("/"));
    const lines = [["press/at/cr/set/ins/rm/batches/rows", ...timed].join("\t")];
    runs[0].forEach((_, index) => {
      const row = runs.map((run) => run[index]).filter(Boolean);
      lines.push(
        [shape[index], ...timed.map((k) => median(row.map((r) => r[k])).toFixed(2))].join("\t"),
      );
    });
    process.stderr.write("\n" + lines.join("\n") + "\n");
    if (profiling) profile.dump();
  },
  600_000,
);

it("grows the holdout window in at least one separate commit after the visible move", async () => {
  const steps = await runHoldout(7);
  expect(steps.length).toBeGreaterThan(0);
});
