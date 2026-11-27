import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h, type ComponentType } from "react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

// Counts how often the renderer's own components run, so the number of
// re-renders per focus move is measured instead of assumed. A Pressable has no
// render hook of its own, so its style function (called once per render) is
// counted through the wrapper.
const counts = vi.hoisted(() => ({ View: 0, Text: 0, ScrollView: 0, Pressable: 0 }));
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const { createElement } = await import("react");
  type Props = Record<string, unknown>;
  const counted = (name: keyof typeof counts, Component: unknown) => (props: Props) => {
    counts[name]++;
    return createElement(Component as ComponentType<Props>, props);
  };
  const Pressable = (props: Props) => {
    const style = props.style;
    return createElement(actual.Pressable as unknown as ComponentType<Props>, {
      ...props,
      style:
        typeof style === "function"
          ? (state: unknown) => {
              counts.Pressable++;
              return (style as (state: unknown) => unknown)(state);
            }
          : style,
    });
  };
  return {
    ...actual,
    View: counted("View", actual.View),
    Text: counted("Text", actual.Text),
    ScrollView: counted("ScrollView", actual.ScrollView),
    Pressable,
  };
});

import { RecordingSceneGraph, type RecordedSceneNode } from "../../src/testing/RecordingSceneGraph";
import { createNativeRoot } from "../../src/react-native/createNativeRoot";
import { NativeInput } from "../../src/react-native/NativeInput";
import { tiles, viewport } from "./shared/shelf";

// The prepared consumer copies shared/shelf.ts next to the screens as
// ./shelf; do the same in a scratch folder inside the package so react and
// react-native resolve exactly as they do for the other tests.
const here = fileURLToPath(new URL(".", import.meta.url));
const scratchParent = join(here, "../../.local");
let scratch = "";
type Screen = { default: ComponentType };
let catalog: Screen, ideal: Screen;

beforeAll(async () => {
  mkdirSync(scratchParent, { recursive: true });
  scratch = mkdtempSync(join(scratchParent, "catalog-ideal-test-"));
  copyFileSync(join(here, "shared/shelf.ts"), join(scratch, "shelf.ts"));
  for (const file of ["CatalogScreen.tsx", "CatalogIdealScreen.tsx"])
    copyFileSync(join(here, "react/src", file), join(scratch, file));
  catalog = await import(/* @vite-ignore */ join(scratch, "CatalogScreen.tsx"));
  ideal = await import(/* @vite-ignore */ join(scratch, "CatalogIdealScreen.tsx"));
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function snapshot(node: RecordedSceneNode): unknown {
  return { type: node.type, fields: node.fields, children: node.children.map(snapshot) };
}

// The renderer names unlabelled hosts from a counter shared by every root, so
// the second journey would see different generated ids. Number them by first
// appearance within a journey instead.
function numbered(generated: Map<string, string>, value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, entry) =>
      typeof entry === "string" && entry.startsWith("_roku-")
        ? (generated.get(entry) ?? generated.set(entry, "generated-" + generated.size).get(entry))
        : entry,
    ),
  );
}

type Step = { name: string; operations: unknown[]; tree: unknown; renders: typeof counts };

// One journey on one screen: row moves, a scroll down to the third row, a
// reversal, Select into the detail screen, and Back to the original card.
async function journey(Screen: ComponentType) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport,
    input,
    text: {
      prepare() {},
      metrics: (style: { fontSize?: number }) => ({
        lineHeight: Number(style.fontSize ?? 20) * 1.3,
        width: (value: string) => value.length * Number(style.fontSize ?? 20) * 0.52,
      }),
    },
    onError(error) {
      throw error;
    },
  });
  const steps: Step[] = [];
  const generated = new Map<string, string>();
  let mark = 0;
  async function step(name: string, act: () => void | Promise<void>) {
    Object.assign(counts, { View: 0, Text: 0, ScrollView: 0, Pressable: 0 });
    await act();
    await root.whenCommitted();
    steps.push({
      name,
      operations: numbered(generated, scene.operations.slice(mark)) as unknown[],
      tree: numbered(generated, snapshot(scene.root)),
      renders: { ...counts },
    });
    mark = scene.operations.length;
  }
  const focus = (id: string) => step("focus " + id, () => input.observeFocus(id, true));
  const key = (name: "select" | "back") =>
    step(name, () => {
      expect(input.dispatch({ key: name, phase: "down" })).toBe(true);
      input.dispatch({ key: name, phase: "up" });
    });

  await step("mount", () => root.render(h(Screen)));
  await focus("shelf-0");
  for (const index of [1, 2, 10, 18, 19, 11, 3, 0, 8, 16, 17]) await focus(tiles[index].id);
  await key("select");
  await focus("back-to-catalog");
  await key("back");
  await focus("shelf-17");
  await focus("shelf-9");
  root.unmount();
  input.dispose();
  return steps;
}

it("draws identical native trees and writes for the plain and ideal catalog", async () => {
  const plain = await journey(catalog.default);
  const better = await journey(ideal.default);
  expect(better.map(({ name }) => name)).toEqual(plain.map(({ name }) => name));
  for (const [index, expected] of plain.entries()) {
    expect(better[index].tree, expected.name).toEqual(expected.tree);
    expect(better[index].operations, expected.name).toEqual(expected.operations);
  }
  // The journey really scrolled and opened the detail screen.
  const operations = plain.flatMap(({ operations }) => operations as Array<{ field?: string }>);
  expect(operations.some(({ field }) => field === "translation")).toBe(true);
  expect(JSON.stringify(plain.map(({ tree }) => tree))).toContain("Details for Selected Card 18");
});

it("re-renders only the root, the title and the two changed cards per focus move", async () => {
  const plain = await journey(catalog.default);
  const better = await journey(ideal.default);
  const moves = (steps: Step[]) =>
    steps.filter(({ name }) => /^focus shelf-/.test(name)).slice(2, 12);
  for (const { renders, name } of moves(plain)) {
    // Every card, its label and the content wrapper render again.
    expect(renders.Pressable, name).toBe(24);
    expect(renders.Text, name).toBe(25);
    expect(renders.View, name).toBe(3);
  }
  for (const { renders, name } of moves(better)) {
    // The old card, the new card, the title text and its wrapper, the root.
    expect(renders, name).toEqual({ View: 2, Text: 1, ScrollView: 0, Pressable: 2 });
  }
});
