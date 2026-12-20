import { createElement } from "react";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import HeavyReference from "../../examples/tv-reference/heavy/Entry";
import {
  detailWaves,
  homeRows,
  homeWaves,
  relatedRows,
} from "../../examples/tv-reference/heavy/catalog";
import config from "../../examples/tv-reference/heavy/roku.config.json";
import { measurePackagedFace, type PackagedFontFace } from "../layout/packagedFontMetrics";
import { recordingRasters } from "../react-native/incrementalCommit.fixture";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import type { RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { mountApplication } from "./mountApplication";

// D3 direct app-UI captures on both TVs. The recording host counts the same
// native types, with no enclosing Roku screen or platform Task nodes.
const d3 = {
  home: { total: 1178, masks: 84, labels: 40, posters: 85 },
  title: { total: 2005, masks: 112, labels: 89, posters: 118 },
};
const direct = process.env.RNR_TEST_ENGINE === "direct";
const require = createRequire(import.meta.url);
const { packagedFontMetrics } = require("../../build/packagedFontMetrics.mjs") as {
  packagedFontMetrics(paths: Record<string, string>): Record<string, PackagedFontFace>;
};
const faces = packagedFontMetrics(
  Object.fromEntries(
    Object.entries(config.fonts.assets).map(([name, path]) => [name, require.resolve(path)]),
  ),
);
const family = (style: { readonly fontWeight?: number | string }) =>
  style.fontWeight === "700" ? "InterBold" : "InterRegular";

function range(actual: number, target: number, label: string) {
  expect(actual, label).toBeGreaterThanOrEqual(target * 0.8);
  expect(actual, label).toBeLessThanOrEqual(target * 1.2);
}

it("mounts the D3-sized catalog and detail in six waves each and returns to the retained Home", async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const scene = new RoutedSceneGraph(() => {});
  const rasters = recordingRasters();
  const app = mountApplication(
    {
      scene,
      viewport: { width: 1920, height: 1080 },
      graphics: { effects: true, composedMasks: true },
      textRaster: rasters.provider,
      packagedFontMetrics: faces,
      text: {
        prepare() {},
        fontFamily: family,
        fontAsset: (style) => `pkg:/fonts/${family(style)}.ttf`,
        metrics: (style) => measurePackagedFace(faces[family(style)], Number(style.fontSize ?? 14)),
      },
    },
    {
      webRuntime: "host",
      errorScreen: false,
      createContent: () => ({ element: createElement(HeavyReference) }),
    },
  );

  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  const decoded = new Set<number>();
  const settle = async (time: number) => {
    await vi.advanceTimersByTimeAsync(time);
    await app.whenCommitted();
    for (const entry of scene.nodes.values()) {
      if (entry.type !== "maskGroup" || decoded.has(entry.id)) continue;
      const bitmap = rasters.bitmapSize(entry.fields.maskUri);
      if (!bitmap) continue;
      decoded.add(entry.id);
      scene.emit(entry, "maskBitmapWidth", bitmap.width);
      scene.emit(entry, "maskBitmapHeight", bitmap.height);
    }
    await vi.advanceTimersByTimeAsync(20);
    await app.whenCommitted();
    scene.router.flush();
    await vi.advanceTimersByTimeAsync(1);
  };
  const shape = (page: "home" | "title") => {
    const values = [...scene.nodes.values()];
    const effects = new Set(scene.root.children.filter(({ type }) => type === "effect"));
    const effectUses = values.filter((node) =>
      effects.has(node.fields.effect as RecordedSceneNode),
    );
    const masks = values.filter(({ type }) => type === "maskGroup").length;
    const singleNodeRings = effectUses.filter(
      ({ type, fields }) =>
        type === "rectangle" &&
        typeof fields.id === "string" &&
        fields.color === "0x00000000" &&
        Number((fields.effect as RecordedSceneNode).fields.borderWidth) > 0,
    ).length;
    const paddedLabels = values.filter(
      ({ type, parent, fields }) =>
        (type === "label" || type === "multiStyleLabel") &&
        parent?.type === "maskGroup" &&
        Array.isArray(fields.translation) &&
        fields.translation[0] === 7,
    ).length;
    const clippedMasks = values.filter(
      ({ type, fields }) => type === "maskGroup" && Array.isArray(fields.clippingRect),
    ).length;
    const counts = {
      // Restore the D3 allocations for each shared effect, logical mask gate
      // and the layout wrappers folded into native rings and labels.
      total:
        values.length -
        effects.size +
        effectUses.length +
        (direct ? masks + singleNodeRings + paddedLabels + clippedMasks : 0),
      masks,
      labels: values.filter(({ type }) => ["label", "multiStyleLabel"].includes(type)).length,
      posters: values.filter(({ type }) => type === "poster").length,
    };
    if (direct) {
      expect(effects.size).toBeGreaterThan(0);
      expect(effects.size).toBeLessThan(effectUses.length);
      for (const key of ["total", "masks", "labels", "posters"] as const)
        range(counts[key], d3[page][key], `${page} ${key} (${JSON.stringify(counts)})`);
    }
  };
  try {
    expect(homeWaves).toHaveLength(6);
    expect(detailWaves).toHaveLength(6);
    const items = [...homeRows, ...relatedRows].flat();
    expect(new Set(items.map(({ title }) => title)).size).toBe(88);
    expect(new Set(items.map(({ synopsis }) => synopsis)).size).toBe(88);
    await settle(30);
    expect(app.inputSnapshot().focusedID).toBe("profile:0");
    app.select();
    await settle(1_000);
    expect(app.inputSnapshot().focusedID).toBe("heavy:home:card:0:0");
    expect(
      log.mock.calls.flat().filter((value) => String(value).startsWith("RNR_TV_HEAVY_WAVE home ")),
    ).toEqual(homeWaves.map((_, i) => `RNR_TV_HEAVY_WAVE home ${i + 1}`));
    expect(homeRows.every((_, row) => node(`heavy:home:row:${row}`))).toBe(true);
    shape("home");

    const first = node("heavy:home:card:0:0");
    app.select();
    await settle(1_000);
    expect(app.inputSnapshot().focusedID).toBe("heavy:play");
    expect(
      log.mock.calls
        .flat()
        .filter((value) => String(value).startsWith("RNR_TV_HEAVY_WAVE detail ")),
    ).toEqual(detailWaves.map((_, i) => `RNR_TV_HEAVY_WAVE detail ${i + 1}`));
    expect(relatedRows.every((_, row) => node(`heavy:related:row:${row}`))).toBe(true);
    expect(node("heavy:home")?.fields.visible).toBe(false);
    shape("title");

    app.remote({ key: "back", phase: "down" });
    app.remote({ key: "back", phase: "up" });
    await settle(40);
    expect(node("heavy:home:card:0:0")).toBe(first);
    expect(app.inputSnapshot().focusedID).toBe("heavy:home:card:0:0");
  } finally {
    await app.dispose();
    log.mockRestore();
    vi.useRealTimers();
  }
});
