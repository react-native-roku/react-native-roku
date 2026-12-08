import { createContext, createElement, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "./createNativeRoot";
import { c } from "./compilerRuntime";
import { Text } from "./primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const warnings = developmentWarnings();
afterEach(() => vi.restoreAllMocks());
const sentinel = Symbol.for("react.memo_cache_sentinel");
const Theme = createContext("dark");

it("gives a fresh empty cache, with one warning, when called outside a render", () => {
  const first = c(3);
  expect(first).toEqual([sentinel, sentinel, sentinel]);
  expect(c(3)).not.toBe(first);
  expect(warnings.count("C32_PLATFORM_API")).toBe(1);
});

it("is React's memo cache inside a component, and a compiled render prop called as a function recomputes", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height: 300 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
    },
  });
  const caches: unknown[][] = [];
  // What the compiler makes of `const RenderMenu = (props) => <Text>…</Text>`.
  const RenderMenu = (props: { label: string }) => {
    const cache = c(1);
    caches.push(cache);
    if (cache[0] === sentinel) cache[0] = createElement(Text, null, props.label);
    return cache[0];
  };
  function Screen() {
    // A navigator calling the render prop inside a context consumer, where React's hook
    // dispatcher is the one that throws "Invalid hook call".
    return createElement(Theme.Consumer, {
      children: () => RenderMenu({ label: "plain call" }) as ReactNode,
    });
  }
  root.render(createElement(Screen));
  await root.whenCommitted();
  expect(caches).toHaveLength(1);
  expect(caches[0][0]).toBeDefined();
  // A component rendered as an element keeps what it stored in its cache across renders.
  const before: unknown[] = [];
  function Memoized(_props: { tick?: number }) {
    const cache = c(1);
    before.push(cache[0]);
    if (cache[0] === sentinel) cache[0] = "kept";
    return createElement(Text, null, "x");
  }
  root.render(createElement(Memoized));
  await root.whenCommitted();
  root.render(createElement(Memoized, { tick: 2 }));
  await root.whenCommitted();
  expect(before).toEqual([sentinel, "kept"]);
});
