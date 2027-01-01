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
} from "./SdkSceneGraph.teardown.fixture";

// A screen that closes while its covered preparation is still partway leaves
// handles the scene graph never saw an owner for. Every shape must be released
// by the time the next screen is up and the root is unmounted, on the real SDK
// transaction manager. Interruptions are only thrown before the native removal:
// an exception after a removal already happened cannot be retried (see report).
beforeEach(resetNative);
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 18, width: (s: string) => s.length * 8 }),
};
const box = { width: 200, height: 100 };

const shapes = [
  "group",
  "rectangle",
  "poster",
  "maskGroup",
  "label",
  "multiStyleLabel",
  "inlineText",
  "RNRAnimatedImage",
];
for (const shape of shapes)
  for (const delay of FULL ? [0, 16, 32, 48, 64, 250] : [0, 32, 250])
    for (const gap of [false, true])
      for (const interrupt of ["none", "before"])
        it("retire " + [shape, delay, gap, interrupt].join("/"), async () => {
          vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
          const port = createScene();
          const root = createDirectReconciler(new DirectScene(port, { viewport: box, text }));
          const nodes = registeredNodes(port);
          const sample: any = { shape, delay, gap, interrupt };
          const render = (covered: boolean, count: number) =>
            root.render(
              h(
                "group",
                {
                  layout: { style: covered ? { ...box, display: "none" } : box },
                  fields: { id: "screen" },
                },
                Array.from({ length: 8 }, (_, row) =>
                  h(
                    "group",
                    {
                      key: row,
                      layout: { style: { width: 200, height: 10, flexDirection: "row" } },
                    },
                    Array.from({ length: count }, (_, i) =>
                      h(shape, {
                        key: i === 0 ? count : i,
                        fields: { id: "cell-" + row + "-" + i },
                        layout: { style: { width: 10, height: 5 } },
                      }),
                    ),
                  ),
                ),
              ),
            );
          try {
            render(false, 1);
            await drain();
            const parent = port.native(port.root),
              screen = parent.c![0];
            const screenRef = [...nodes].find(([_, n]) => n === screen)![0];
            render(true, 5);
            await vi.advanceTimersByTimeAsync(delay);
            const detached = [...nodes].filter(([r, n]) => r !== port.root && !n.parent);
            sample.orphans = detached.length;
            sample.visible = fieldsOf(screen).visible;
            const old = port.remove.bind(port);
            const spy = vi.spyOn(port, "remove").mockImplementation((p, n) => {
              if (n === screenRef && interrupt === "before") throw Error("stop");
              old(p, n);
            });
            const start = native.removed.length;
            try {
              root.render(null);
            } catch (e: any) {
              sample.thrown = e.message;
            } finally {
              spy.mockRestore();
            }
            sample.immediate = native.removed.length - start;
            if (gap) await drain();
            sample.escaped = (parent.c ?? []).filter(
              (n) => n !== screen && fieldsOf(n).visible !== false,
            ).length;
            root.render(h("rectangle", { fields: { id: "fresh" }, layout: { style: box } }));
            await drain();
            sample.replaced =
              (parent.c ?? []).length === 1 && fieldsOf(parent.c![0]).id === "fresh";
            sample.retired = native.removed.includes(screen.r);
            sample.removes = native.removed.length - start;
            sample.extra = [...nodes].filter(
              ([r]) =>
                r !== port.root && r.type !== "font" && fieldsOf(port.native(r)).id !== "fresh",
            ).length;
          } catch (e: any) {
            sample.error = e.stack?.slice(0, 430);
          } finally {
            try {
              root.unmount();
              await vi.advanceTimersByTimeAsync(300);
              await drain();
            } catch (e: any) {
              sample.cleanup = e.message;
            }
            sample.left = nodes.size - 1;
            sample.children = port.native(port.root).c?.length ?? 0;
            sample.timers = vi.getTimerCount();
            sample.tx = transactions();
            vi.useRealTimers();
          }
          expect(sample.thrown).toBe(interrupt === "none" ? undefined : "stop");
          expect(sample.error).toBeUndefined();
          expect(sample.cleanup).toBeUndefined();
          expect([
            sample.escaped,
            sample.extra,
            sample.left,
            sample.children,
            sample.timers,
          ]).toEqual([0, 0, 0, 0, 0]);
          expect(sample.replaced && sample.retired).toBe(true);
          expect(sample.tx.length).toBeGreaterThan(0);
          expect(sample.tx).toEqual(
            Array(sample.tx.length / 2)
              .fill(["start", "end"])
              .flat(),
          );
        });
