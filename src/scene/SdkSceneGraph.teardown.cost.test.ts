import { beforeEach, expect, it, vi } from "vitest";

import { createElement as h } from "react";
import { DirectScene } from "../direct/scene";
import { createDirectReconciler } from "../direct/reconciler";
import {
  FULL,
  registeredNodes,
  createScene,
  drain,
  fieldsOf,
  native,
  resetNative,
  transactions,
  tree,
} from "./SdkSceneGraph.teardown.fixture";

// Continuous open/close cycles of one screen shape in a single root, with the
// SDK tree API mirrored in a parent model. After the last cycle and unmount,
// the scene graph registry and the mirrored model must both be empty, and
// transactions, subscriptions and timers balanced.
beforeEach(resetNative);
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 18, width: (s: string) => s.length * 8 }),
};
const box = { width: 200, height: 100 };
const CYCLES = FULL ? 512 : 24;
const kinds = [
  "group",
  "rectangle",
  "poster",
  "maskGroup",
  "label",
  "multiStyleLabel",
  "inlineText",
  "RNRAnimatedImage",
  "mixed",
];
const screen = (covered: boolean, children: any) =>
  h(
    "group",
    { layout: { style: covered ? { ...box, display: "none" } : box }, fields: { id: "screen" } },
    children,
  );
for (const [shape, kind] of kinds.entries())
  it(
    kind,
    async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      const port = createScene(),
        root = createDirectReconciler(new DirectScene(port, { viewport: box, text }));
      const nodes = registeredNodes(port);
      const container = port.native(port.root);
      const result: any = { kind, rows: [] };
      await drain();
      let seed = 20261213;
      const draw = (n: number) => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return Math.floor((n * seed) / 2 ** 32);
      };
      const fresh = () =>
        screen(
          false,
          h("rectangle", {
            key: "fresh",
            fields: { id: "fresh", color: "blue" },
            layout: { style: { width: 20, height: 20 } },
          }),
        );
      const counts = () => ({ created: 0, appended: 0, inserted: 0, removed: 0, other: 0 });
      let ops = counts();
      const parents = new Map<any, any>(),
        children = new Map<any, Set<any>>();
      const forget = (ref: any) => {
        for (const child of children.get(ref) ?? []) forget(child);
        children.get(parents.get(ref))?.delete(ref);
        parents.delete(ref);
        children.delete(ref);
      };
      const spies = [];
      for (const key of Object.keys(tree)) {
        const orig = (tree as any)[key];
        if (typeof orig !== "function") continue;
        spies.push(
          vi.spyOn(tree as any, key).mockImplementation((...args: any[]) => {
            const ret = orig.apply(tree, args);
            if (key === "createNode") {
              ops.created++;
              parents.set(ret, null);
            } else if (key === "appendNode" || key === "insertNodeBefore") {
              if (key === "appendNode") ops.appended++;
              else ops.inserted++;
              const p = args[1],
                c = args[2];
              children.get(parents.get(c))?.delete(c);
              parents.set(c, p);
              if (!children.has(p)) children.set(p, new Set());
              children.get(p)!.add(c);
            } else if (key === "removeNode") {
              ops.removed++;
              forget(args[2]);
            } else ops.other++;
            return ret;
          }),
        );
      }
      try {
        for (let i = 0; i < CYCLES; i++) {
          const rows = 5 + draw(8),
            count = 3 + draw(6),
            delay = [0, 15, 16, 17, 31, 32, 33, 47, 48, 49, 64, 80, 105, 250][draw(14)],
            action = draw(4);
          const render = (covered: boolean, n: number, reorder = false) =>
            root.render(
              screen(
                covered,
                Array.from({ length: rows }, (_, k) => {
                  const row = reorder ? rows - 1 - k : k;
                  return h(
                    "group",
                    {
                      key: row,
                      layout: { style: { width: 200, height: 8, flexDirection: "row" } },
                    },
                    Array.from({ length: n }, (_, j) => {
                      const index = reorder ? n - 1 - j : j,
                        type = kinds[shape === 8 ? (index + row + i) % 8 : shape];
                      return h(type, {
                        key: index === 0 ? n : index,
                        fields: { id: "cell-" + row + "-" + index },
                        layout: { style: { width: 10, height: 5 } },
                      });
                    }),
                  );
                }),
              ),
            );
          ops = counts();
          render(false, 1);
          await drain();
          render(true, count);
          await vi.advanceTimersByTimeAsync(delay);
          if (action === 1) render(true, count + 1, true);
          if (action === 2) render(false, count, true);
          if (action === 3) {
            render(true, count + 1, false);
            await vi.advanceTimersByTimeAsync(16);
            render(false, count + 1, false);
          }
          await drain();
          const setup = ops;
          ops = counts();
          root.render(null);
          await drain();
          const cleanup = ops;
          ops = counts();
          const visible = () => (container.c ?? []).filter((n) => n.t !== "font");
          if (visible().length) throw Error("still visible");
          root.render(fresh());
          await drain();
          if (visible().length !== 1 || fieldsOf(visible()[0].c![0]).id !== "fresh")
            throw Error("fresh missing");
          root.render(null);
          await vi.advanceTimersByTimeAsync(250);
          const fonts = (container.c ?? []).length;
          result.rows.push({
            i,
            rows,
            count,
            delay,
            action,
            setup,
            cleanup,
            fresh: ops,
            scene: nodes.size - 1 - fonts,
            model: parents.size - fonts,
            timers: vi.getTimerCount(),
          });
          for (const spy of spies) spy.mockClear();
        }
      } catch (e: any) {
        result.error = e.stack?.slice(0, 480);
      } finally {
        try {
          root.unmount();
          await drain();
        } catch (e: any) {
          result.cleanup = e.message;
        }
        result.registry = nodes.size - 1;
        result.model = parents.size;
        result.orphans = [...parents.values()].filter((x) => !x).length;
        result.tx = transactions().length;
        result.badTx = transactions().filter((x, i) => x !== (i % 2 ? "end" : "start")).length;
        result.subs =
          native.calls.filter((s) => s.startsWith("observe ")).length -
          native.calls.filter((s) => s.startsWith("unobserve ")).length;
        result.timers = vi.getTimerCount();
        for (const spy of spies) spy.mockRestore();
        vi.useRealTimers();
      }
      expect(result.error).toBeUndefined();
      expect(result.cleanup).toBeUndefined();
      expect(result.rows[0].setup.created).toBeGreaterThan(0);
      expect([
        result.badTx,
        result.tx % 2,
        result.registry,
        result.model,
        result.orphans,
        result.timers,
        result.subs,
      ]).toEqual([0, 0, 0, 0, 0, 0, 0]);
    },
    120000,
  );
