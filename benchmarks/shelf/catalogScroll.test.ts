import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h, type ComponentType } from "react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SdkSceneGraph } from "../../src/scene/SdkSceneGraph";
import { SdkTextMetrics } from "../../src/scene/SdkTextMetrics";
import { RecordingSceneGraph, type RecordedSceneNode } from "../../src/testing/RecordingSceneGraph";
import { createNativeRoot } from "../../src/react-native/createNativeRoot";
import { NativeInput } from "../../src/react-native/NativeInput";
import { ScrollView } from "../../src/react-native/scrollView";
import { viewport } from "./shared/shelf";

// The catalog screen with early presentation on every card, replayed with and
// without the scroll offset written ahead of React's render. The device's text
// measurement is replaced as in catalogPresented.test.ts.
const early = vi.hoisted(() => ({ enabled: true }));
vi.mock("../../src/react-native/root/scrollPresentation", async (original) => {
  const module = await original<typeof import("../../src/react-native/root/scrollPresentation")>();
  return {
    ...module,
    presentScrollLayers: (...args: Parameters<typeof module.presentScrollLayers>) =>
      early.enabled && module.presentScrollLayers(...args),
  };
});
vi.mock("@roku-sdk/runtime/font", () => ({
  getFontMeasure: () => ({
    getOneLineHeight: (font: unknown) =>
      Number((font as { fields: { size: number } }).fields.size) * 1.3,
    getOneLineWidth: (font: unknown, text: string) =>
      text.length * Number((font as { fields: { size: number } }).fields.size) * 0.52,
  }),
}));

const here = fileURLToPath(new URL(".", import.meta.url));
const scratchParent = join(here, "../../.local");
let scratch = "";
let presented: { default: ComponentType }, plainScreen: { default: ComponentType };
beforeAll(async () => {
  mkdirSync(scratchParent, { recursive: true });
  scratch = mkdtempSync(join(scratchParent, "catalog-scroll-test-"));
  copyFileSync(join(here, "shared/shelf.ts"), join(scratch, "shelf.ts"));
  copyFileSync(
    join(here, "react/src/CatalogPresentedScreen.tsx"),
    join(scratch, "CatalogPresentedScreen.tsx"),
  );
  copyFileSync(join(here, "react/src/CatalogScreen.tsx"), join(scratch, "CatalogScreen.tsx"));
  plainScreen = await import(/* @vite-ignore */ join(scratch, "CatalogScreen.tsx"));
  presented = await import(/* @vite-ignore */ join(scratch, "CatalogPresentedScreen.tsx"));
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function snapshot(node: RecordedSceneNode): unknown {
  const fields = Object.fromEntries(
    Object.entries(node.fields).map(([name, value]) => [
      name,
      value && typeof value === "object" && "children" in value
        ? `node:${(value as RecordedSceneNode).type}`
        : value,
    ]),
  );
  return { type: node.type, fields, children: node.children.map(snapshot) };
}
function numbered(generated: Map<string, string>, value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, entry) =>
      typeof entry === "string" && entry.startsWith("_roku-")
        ? (generated.get(entry) ?? generated.set(entry, "generated-" + generated.size).get(entry))
        : entry,
    ),
  );
}

interface Move {
  name: string;
  tree: unknown;
  /** Field writes of the key press, in order. */
  key: unknown[];
  /** Translation writes of the content layer after the observation. */
  translations: Array<{ value: unknown; beforeRender: boolean }>;
  scrolled: boolean;
  /** When the observation's handlers had returned: React renders so far, and
   * translation writes (the scroll's native batch is closed by then). */
  atHandlersDone: { renders: number; scrollWrites: number };
  /** Where in the native log the handlers' writes were committed to the device,
   * and where the first scroll write is. */
  handlerCommit: { at: number; scrollWriteAt: number; operations: number };
}

async function journey(
  early_: boolean,
  Screen: ComponentType = presented.default,
  renderRightAway = false,
) {
  early.enabled = early_;
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const text = new SdkTextMetrics(
    Object.assign(scene, { native: (ref: unknown) => ({ r: ref }) }) as unknown as SdkSceneGraph,
    { assets: { Inter: "pkg:/fonts/font.ttf" }, defaultFamily: "Inter" },
  );
  await text.prepare({ fontSize: 30 });
  await text.prepare({ fontSize: 20 });
  const root = createNativeRoot(scene, {
    viewport,
    input,
    text,
    onError(error) {
      throw error;
    },
  });
  // How far the native log had come when ScrollView last rendered.
  let renderedAt: number[] = [];
  const render = (ScrollView as unknown as { render: (...args: unknown[]) => unknown }).render;
  (ScrollView as unknown as { render: unknown }).render = (...args: unknown[]) => {
    renderedAt.push(scene.operations.length);
    return render(...args);
  };
  const moves: Move[] = [];
  const generated = new Map<string, string>();
  const idOf = (node: RecordedSceneNode) => String(node.fields.id);
  const find = (id: string) => [...scene.nodes.values()].find((node) => node.fields.id === id)!;
  try {
    root.render(h(Screen));
    await root.whenCommitted();
    input.observeFocus("shelf-0", true);
    await root.whenCommitted();
    for (const key of [
      "right",
      "right",
      "down", // 10: scrolls to the second row
      "right",
      "down", // 19: the card is in the third row, below the visible window
      "left",
      "up", // 10
      "up", // 2: scrolls back to the top
      "right",
      "down",
      "down",
      "up",
      "up",
    ] as const) {
      const start = scene.operations.length;
      expect(input.dispatch({ key, phase: "down" })).toBe(true);
      input.dispatch({ key, phase: "up" });
      const keyWrites = scene.operations
        .slice(start)
        .map(({ node, field, value }) => [field, value, scene.nodes.get(node)?.fields.id]);
      const target = scene.operations
        .slice(start)
        .find(({ field, value }) => field === "gainFocus" && value === true);
      expect(target, key).toBeDefined();
      const layer = find("catalog-window").children[0];
      const mark = scene.operations.length;
      renderedAt = [];
      input.observeFocus(idOf(scene.nodes.get(target!.node)!), true);
      // Before the render that follows the handlers, or, as before, with it.
      if (renderRightAway) root.flush();
      const atHandlersDone = {
        renders: renderedAt.length,
        scrollWrites: scene.operations.filter(
          (operation, index) =>
            index >= mark && operation.node === layer.id && operation.field === "translation",
        ).length,
      };
      const handlerCommit = {
        at: scene.commitMarks.at(-1)!,
        scrollWriteAt: scene.operations.findIndex(
          (operation, index) =>
            index >= mark && operation.node === layer.id && operation.field === "translation",
        ),
        operations: scene.operations.length,
      };
      await root.whenCommitted();
      const writes = scene.operations
        .map((operation, index) => ({ operation, index }))
        .filter(
          ({ operation, index }) =>
            index >= mark && operation.node === layer.id && operation.field === "translation",
        );
      moves.push({
        name: `${key} to ${idOf(scene.nodes.get(target!.node)!)}`,
        tree: numbered(generated, snapshot(scene.root)),
        key: keyWrites,
        translations: writes.map(({ operation, index }) => ({
          value: operation.value,
          beforeRender: renderedAt.length > 0 && index < renderedAt[0],
        })),
        scrolled: writes.length > 0,
        atHandlersDone,
        handlerCommit,
      });
    }
    return moves;
  } finally {
    (ScrollView as unknown as { render: unknown }).render = render;
    root.unmount();
    input.dispose();
  }
}

it("writes every scrolling move's offset before React renders it, and ends in the same tree", async () => {
  const plain = await journey(false);
  const ahead = await journey(true);
  expect(ahead.map(({ name }) => name)).toEqual(plain.map(({ name }) => name));
  for (const [index, expected] of plain.entries()) {
    const { name } = expected;
    // The same tree after every move, and nothing different at key time.
    expect(ahead[index].tree, name).toEqual(expected.tree);
    expect(ahead[index].key, name).toEqual(expected.key);
    // Scrolling moves write the offset once, with the same value; the others
    // write none.
    expect(ahead[index].scrolled, name).toBe(expected.scrolled);
    expect(
      ahead[index].translations.map(({ value }) => value),
      name,
    ).toEqual(expected.translations.map(({ value }) => value));
    expect(ahead[index].translations.length, name).toBe(expected.scrolled ? 1 : 0);
    // Without the early write the one write comes with React's render.
    for (const { beforeRender } of expected.translations) expect(beforeRender, name).toBe(false);
    for (const { beforeRender } of ahead[index].translations) expect(beforeRender, name).toBe(true);
  }
  // The card in the next, not yet visible row is presented at key time and its
  // scroll follows with the focus observation.
  const hidden = ahead.find(({ name }) => name === "down to shelf-19")!;
  expect(hidden.scrolled).toBe(true);
  expect(hidden.key.map(([field]) => field)).toEqual(["color", "color", "text", "gainFocus"]);
  // The journey scrolled down twice and back up.
  expect(ahead.filter(({ scrolled }) => scrolled).length).toBeGreaterThanOrEqual(3);
});

it("presents every move at key time and ends in the tree of the screen without presentation", async () => {
  const withoutPresentation = await journey(true, plainScreen.default);
  const withPresentation = await journey(true);
  for (const [index, expected] of withoutPresentation.entries()) {
    const { name } = expected;
    expect(withPresentation[index].tree, name).toEqual(expected.tree);
    // Without the opt-in a key writes the highlight (automatic) but not the title.
    expect(
      expected.key.map(([field]) => field),
      name,
    ).not.toContain("text");
    // With it the colours and title come in the same batch as the request.
    const fields = withPresentation[index].key.map(([field]) => field);
    expect(fields.slice(0, 3), name).toEqual(["color", "color", "text"]);
    expect(fields.at(-1), name).toBe("gainFocus");
    // The scroll comes with the focus observation, before React renders it.
    expect(withPresentation[index].scrolled, name).toBe(expected.scrolled);
    for (const { beforeRender } of withPresentation[index].translations)
      expect(beforeRender, name).toBe(true);
  }
});

it("closes a scrolling move's native batch before React renders, and ends in the same tree", async () => {
  const together = await journey(true, presented.default, true);
  const split = await journey(true);
  for (const [index, expected] of together.entries()) {
    const { name } = expected;
    expect(split[index].tree, name).toEqual(expected.tree);
    expect(split[index].key, name).toEqual(expected.key);
    expect(
      split[index].translations.map(({ value }) => value),
      name,
    ).toEqual(expected.translations.map(({ value }) => value));
    if (!expected.scrolled) continue;
    // Rendering right away means the write was followed by React's render in
    // the same task; deferring it leaves the render for the next task.
    expect(expected.atHandlersDone.renders, name).toBeGreaterThan(0);
    expect(split[index].atHandlersDone, name).toEqual({ renders: 0, scrollWrites: 1 });
    // The device is sent the scroll when the handlers return, before React
    // writes anything: nothing was logged after that commit.
    const { at, scrollWriteAt, operations } = split[index].handlerCommit;
    expect(scrollWriteAt, name).toBeGreaterThanOrEqual(0);
    expect(scrollWriteAt, name).toBeLessThan(at);
    expect(at, name).toBe(operations);
  }
  expect(split.filter(({ scrolled }) => scrolled).length).toBeGreaterThanOrEqual(3);
});
