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
import { viewport } from "./shared/shelf";

// Roku measures text through this module; give each font a fixed line height.
vi.mock("@roku-sdk/runtime/font", () => ({
  getFontMeasure: () => ({
    getOneLineHeight: (font: unknown) =>
      Number((font as { fields: { size: number } }).fields.size) * 1.3,
    getOneLineWidth: (font: unknown, text: string) =>
      text.length * Number((font as { fields: { size: number } }).fields.size) * 0.52,
  }),
}));

// As in catalogPresented.test.ts: the consumer copies shared/shelf.ts next to
// the screens as ./shelf.
const here = fileURLToPath(new URL(".", import.meta.url));
const scratchParent = join(here, "../../.local");
let scratch = "";
type Screen = { default: ComponentType };
let plain: Screen, scaled: Screen;

beforeAll(async () => {
  mkdirSync(scratchParent, { recursive: true });
  scratch = mkdtempSync(join(scratchParent, "catalog-scale-test-"));
  copyFileSync(join(here, "shared/shelf.ts"), join(scratch, "shelf.ts"));
  for (const file of ["CatalogScreen.tsx", "CatalogScaleScreen.tsx"])
    copyFileSync(join(here, "react/src", file), join(scratch, file));
  plain = await import(/* @vite-ignore */ join(scratch, "CatalogScreen.tsx"));
  scaled = await import(/* @vite-ignore */ join(scratch, "CatalogScaleScreen.tsx"));
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function mount(Screen: ComponentType) {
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
  root.render(h(Screen));
  await root.whenCommitted();
  input.observeFocus("shelf-0", true);
  await root.whenCommitted();
  const card = (id: string): RecordedSceneNode =>
    [...scene.nodes.values()].find((node) => node.fields.id === id)!;
  return {
    scene,
    card,
    async move(key: "right" | "down", to: string) {
      scene.operations.length = 0;
      input.dispatch({ key, phase: "down" });
      input.dispatch({ key, phase: "up" });
      const early = scene.operations.map(({ node, field, value }) => ({ node, field, value }));
      const target = early.find(({ field, value }) => field === "gainFocus" && value === true);
      expect(target?.node, `${key} to ${to}`).toBe(card(to).id);
      scene.operations.length = 0;
      input.observeFocus(to, true);
      await root.whenCommitted();
      return { early, afterCommit: scene.operations.map(({ field }) => field) };
    },
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

it("draws the highlight and the scale in the key's native update, and React writes neither again", async () => {
  const screen = await mount(scaled.default);
  try {
    for (const [key, from, to] of [
      ["right", "shelf-0", "shelf-1"],
      ["right", "shelf-1", "shelf-2"],
      ["down", "shelf-2", "shelf-10"],
    ] as const) {
      const { early, afterCommit } = await screen.move(key, to);
      const written = (id: string, field: string) =>
        early.find((op) => op.node === screen.card(id).id && op.field === field);
      expect(written(from, "scale")?.value, `${key} from ${from}`).toEqual([1, 1]);
      expect(written(to, "scale")?.value, `${key} to ${to}`).toEqual([1.06, 1.06]);
      expect(early.filter(({ field }) => field === "color")).toHaveLength(2);
      expect(afterCommit).not.toContain("scale");
      expect(afterCommit).not.toContain("color");
      expect(screen.card(to).fields.scale).toEqual([1.06, 1.06]);
      expect(screen.card(from).fields.scale).toEqual([1, 1]);
    }
  } finally {
    screen.dispose();
  }
});

it("leaves the plain catalog's nativeIDs, text and colors; only the scale differs", async () => {
  const flat = await mount(plain.default);
  const grown = await mount(scaled.default);
  try {
    for (const [key, to] of [
      ["right", "shelf-1"],
      ["down", "shelf-9"],
    ] as const) {
      await flat.move(key, to);
      await grown.move(key, to);
      for (const id of ["shelf-0", "shelf-1", "shelf-2", to]) {
        const a = flat.card(id),
          b = grown.card(id);
        expect(b.children.map((child) => child.fields.color)).toEqual(
          a.children.map((child) => child.fields.color),
        );
        const { scale, scaleRotateCenter, rotation, ...rest } = b.fields;
        expect(rest).toEqual(a.fields);
        expect(scale).toEqual(id === to ? [1.06, 1.06] : [1, 1]);
        expect(scaleRotateCenter).toBeDefined();
        expect(rotation).toBe(0);
      }
    }
  } finally {
    flat.dispose();
    grown.dispose();
  }
});
