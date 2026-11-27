import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h, type ComponentType } from "react";
import { afterAll, beforeAll, expect, it } from "vitest";
import { RecordingSceneGraph, type RecordedSceneNode } from "../../src/testing/RecordingSceneGraph";
import { createNativeRoot } from "../../src/react-native/createNativeRoot";
import { NativeInput } from "../../src/react-native/NativeInput";
import { catalogTitle, viewport } from "./shared/shelf";

// Same setup as catalogIdeal.test.ts: the consumer copies shared/shelf.ts next
// to the screens as ./shelf, so do the same in a scratch folder inside the
// package and let react and react-native resolve as they do for other tests.
const here = fileURLToPath(new URL(".", import.meta.url));
const scratchParent = join(here, "../../.local");
let scratch = "";
type Screen = { default: ComponentType };
let catalog: Screen, presented: Screen;

beforeAll(async () => {
  mkdirSync(scratchParent, { recursive: true });
  scratch = mkdtempSync(join(scratchParent, "catalog-presented-test-"));
  copyFileSync(join(here, "shared/shelf.ts"), join(scratch, "shelf.ts"));
  for (const file of ["CatalogScreen.tsx", "CatalogPresentedScreen.tsx"])
    copyFileSync(join(here, "react/src", file), join(scratch, file));
  catalog = await import(/* @vite-ignore */ join(scratch, "CatalogScreen.tsx"));
  presented = await import(/* @vite-ignore */ join(scratch, "CatalogPresentedScreen.tsx"));
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function snapshot(node: RecordedSceneNode): unknown {
  return { type: node.type, fields: node.fields, children: node.children.map(snapshot) };
}

// Generated ids come from a counter shared by every root. Number them by first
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

type Step = { name: string; tree: unknown; early: boolean };

// One journey on one screen. Directional keys move focus the way the device
// does: the renderer sends a native focus request, and the device later reports
// which card has focus. Moves cover short and long titles and a scroll.
async function journey(Screen: ComponentType) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  // Fonts are per size, like the device's: the title and the card labels have
  // different line heights.
  const sizes = new Map<unknown, number>();
  const fonts = new Map<number, ReturnType<typeof scene.create>>();
  const sizeOf = (style: { fontSize?: number }) => Number(style.fontSize ?? 20);
  const font = (style: { fontSize?: number }) => {
    const size = sizeOf(style);
    if (!fonts.has(size)) {
      const created = scene.create("font");
      fonts.set(size, created);
      sizes.set(created, size);
    }
    return fonts.get(size)!;
  };
  const root = createNativeRoot(scene, {
    viewport,
    input,
    text: {
      prepare() {},
      font,
      preparedFieldFont: font,
      readRetainedFontLineHeight: (ref) => Number(sizes.get(ref)) * 1.3,
      metrics: (style: { fontSize?: number }) => ({
        lineHeight: sizeOf(style) * 1.3,
        width: (value: string) => value.length * sizeOf(style) * 0.52,
      }),
    },
    onError(error) {
      throw error;
    },
  });
  const steps: Step[] = [];
  const generated = new Map<string, string>();
  const idOf = (node: RecordedSceneNode) => String(node.fields.id);
  const selection = () => [...scene.nodes.values()].find((node) => node.fields.id === "selection")!;
  async function move(key: "up" | "down" | "left" | "right") {
    const mark = scene.operations.length;
    expect(input.dispatch({ key, phase: "down" })).toBe(true);
    input.dispatch({ key, phase: "up" });
    const requests = scene.operations.slice(mark);
    // The title's text was written before any React commit followed the key.
    const early = requests.some(({ node, field }) => node === selection().id && field === "text");
    const target = requests.find(({ field, value }) => field === "gainFocus" && value === true);
    expect(target, key).toBeDefined();
    input.observeFocus(idOf(scene.nodes.get(target!.node)!), true);
    await root.whenCommitted();
    steps.push({
      name: `${key} to ${idOf(scene.nodes.get(target!.node)!)}`,
      tree: numbered(generated, snapshot(scene.root)),
      early,
    });
  }

  root.render(h(Screen));
  await root.whenCommitted();
  input.observeFocus("shelf-0", true);
  await root.whenCommitted();
  for (const key of [
    "right", // 1: long title after a short one
    "right", // 2
    "right", // 3: short title
    "left", // 2: long
    "down", // 10: scrolls to the second row
    "right", // 11
    "right", // 12: short
    "down", // 20: the third row
    "left", // 19
    "up", // 11
    "up", // 3
    "left", // 2
    "left", // 1
    "left", // 0: short
  ] as const)
    await move(key);
  expect(selection().fields.text).toContain(catalogTitle(0));
  root.unmount();
  input.dispose();
  return steps;
}

it("draws the same native tree as the plain catalog after every move", async () => {
  const plain = await journey(catalog.default);
  const early = await journey(presented.default);
  expect(early.map(({ name }) => name)).toEqual(plain.map(({ name }) => name));
  for (const [index, expected] of plain.entries())
    expect(early[index].tree, expected.name).toEqual(expected.tree);
  // The plain screen never writes ahead of React. The presented one does on
  // every move, including short to long and long to short titles.
  expect(plain.filter(({ early }) => early)).toEqual([]);
  expect(early.every(({ early }) => early)).toBe(true);
  // The moves reached long and short titles and the scroll.
  const text = JSON.stringify(plain.map(({ tree }) => tree));
  expect(text).toContain("translation");
  expect(text).toContain("A feature-length selection");
});
