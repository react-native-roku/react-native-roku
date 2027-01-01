import type { DomNode } from "@roku-sdk/interfaces";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createNativeRoot } from "../direct/index";
import {
  adapter,
  FULL,
  registeredNodes,
  createScene,
  drain,
  fieldsOf,
  resetNative,
  tmFieldChangeHandlerApi,
} from "./SdkSceneGraph.teardown.fixture";

// A FlatList revealed from under a cover, at every point of its incremental
// preparation, must end with the same rows, no unreachable scene handles, and
// none left after unmount, on the real SDK transaction manager.
beforeEach(resetNative);

import { FlatList } from "../react-native/flatList";
import { View, Pressable } from "../react-native/primitives";
import { NativeInput } from "../react-native/NativeInput";

const flushRoot = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 5; index++) {
    await root.whenCommitted();
    root.flush();
  }
};

function fixture(router: boolean, height = 40) {
  const scene = createScene();
  if (router) Object.assign(scene, { publishFocusTable: () => {} });
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height },
    strictMode: true,
    input,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (text: string) => text.length * 8 }),
    },
  });
  const items = Array.from({ length: 100 }, (_, index) => String(index));
  const rows = () =>
    [...registeredNodes(scene).values()].filter((node) =>
      String(fieldsOf(node).id).startsWith("row-"),
    );
  return { scene, root, items, rows, input };
}

afterEach(() => vi.useRealTimers());

for (const router of [false, true])
  for (const before of FULL ? [0, 49, 51, 99, 105, 250] : [0, 49, 105])
    for (const delay of FULL ? [0, 1, 15, 16, 17, 90] : [0, 17])
      for (const added of FULL ? [1, 25, 60] : [25])
        for (const action of ["resume", "focus", "cover again", "unmount"])
          it("list " + [router, before, delay, added, action].join("/"), async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
            const f = fixture(router);
            function snapshot() {
              const ids: string[] = [],
                rows: DomNode[] = [],
                visited = new Set<DomNode>();
              function visit(node: DomNode) {
                if (visited.has(node)) throw Error("duplicate");
                visited.add(node);
                if (String(fieldsOf(node).id).startsWith("row-")) {
                  ids.push(String(fieldsOf(node).id));
                  rows.push(node);
                }
                (node.c ?? []).forEach(visit);
              }
              visit(f.scene.native(f.scene.root));
              const extra = [...registeredNodes(f.scene).values()]
                .filter((x) => !visited.has(x))
                .map((x) => [x.t, fieldsOf(x).id]);
              return { ids, rows, extra };
            }
            const list = createElement(FlatList<string>, {
              data: f.items,
              keyExtractor: (item) => item,
              renderItem: ({ item }) =>
                createElement(Pressable, {
                  nativeID: "row-" + item,
                  style: { height: 20 },
                  onPress() {},
                }),
              getItemLayout: (_data, index) => ({ length: 20, offset: index * 20 }),
              initialNumToRender: 2,
              maxToRenderPerBatch: 2,
              windowSize: 7,
              showsVerticalScrollIndicator: false,
              style: { width: 400, height: 40, flexShrink: 0, flexGrow: 0 },
            });
            const render = (covered: boolean, more: boolean) =>
              f.root.render(
                createElement(
                  View,
                  { style: { width: 400, height: 40, display: covered ? "none" : "flex" } },
                  list,
                  more
                    ? Array.from({ length: added }, (_, index) =>
                        createElement(View, {
                          key: "sibling" + index,
                          style: {
                            position: "absolute",
                            width: 20,
                            height: 10,
                            backgroundColor: "red",
                          },
                        }),
                      )
                    : null,
                ),
              );
            try {
              render(false, false);
              await flushRoot(f.root);
              const first = f.rows()[0];
              expect(f.rows()).toHaveLength(2);
              render(true, false);
              await flushRoot(f.root);
              await vi.advanceTimersByTimeAsync(before);
              await flushRoot(f.root);
              render(true, true);
              await flushRoot(f.root);
              if (delay) {
                await vi.advanceTimersByTimeAsync(delay);
                await flushRoot(f.root);
              }
              render(false, true);
              await flushRoot(f.root);
              if (action === "focus") {
                f.input.requestFocus("row-0");
                expect(f.input.focusRequestPending).toBe(true);
                await vi.advanceTimersByTimeAsync(20);
                await flushRoot(f.root);

                tmFieldChangeHandlerApi.onNodeStringFieldChange(
                  {},
                  first.r,
                  adapter.intern.internString("focusedChild"),
                  "row-0",
                );
                expect(f.input.focusedID).toBe("row-0");
              } else if (action === "cover again") {
                render(true, true);
                await flushRoot(f.root);
                await vi.advanceTimersByTimeAsync(60);
                render(false, true);
                await flushRoot(f.root);
              } else if (action === "unmount") {
                f.root.render(null);
                await flushRoot(f.root);
              }
              if (action !== "unmount" && action !== "focus") {
                await vi.advanceTimersByTimeAsync(40);
                await flushRoot(f.root);
                tmFieldChangeHandlerApi.onNodeStringFieldChange(
                  {},
                  first.r,
                  adapter.intern.internString("focusedChild"),
                  "row-0",
                );
                expect(f.input.focusedID).toBe("row-0");
              }
              for (let i = 0; i < 10; i++) {
                await vi.advanceTimersByTimeAsync(110);
                await flushRoot(f.root);
              }
              const shot = snapshot();
              expect(shot.extra).toEqual([]);
              if (action === "unmount") expect(shot.ids).toEqual([]);
              else {
                expect(shot.rows[0]).toBe(first);
                expect(shot.ids).toEqual(Array.from({ length: 9 }, (_, i) => "row-" + i));
              }
            } finally {
              f.root.unmount();
              f.input.dispose();
              await drain();
            }
            expect(vi.getTimerCount()).toBe(0);
            expect(registeredNodes(f.scene).size).toBe(1);
          });
