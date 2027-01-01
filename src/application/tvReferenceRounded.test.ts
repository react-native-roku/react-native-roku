import { createElement } from "react";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import HeavyReference from "../../examples/tv-reference/heavy/Entry";
import { homeRows, relatedRows } from "../../examples/tv-reference/heavy/catalog";
import config from "../../examples/tv-reference/heavy/roku.config.json";
import { countRoundedRectangles } from "../graphics/roundedBudget";
import { measurePackagedFace, type PackagedFontFace } from "../layout/packagedFontMetrics";
import { recordingRasters } from "../react-native/incrementalCommit.fixture";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { mountApplication } from "./mountApplication";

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

it("keeps the heavy Home and title screens below 248 visible rounded rectangles", async () => {
  const viewport = { width: 1920, height: 1080 };
  vi.useFakeTimers();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const scene = new RoutedSceneGraph(() => {});
  const rasters = recordingRasters();
  const app = mountApplication(
    {
      scene,
      viewport,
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
  function check(page: string) {
    const budget = countRoundedRectangles(scene.root, viewport);
    const label = `${page} ${JSON.stringify(budget)}`;
    expect(budget.count, label).toBeGreaterThan(0);
    expect(budget.count, label).toBeLessThan(248);
  }

  try {
    await settle(30);
    expect(app.inputSnapshot().focusedID).toBe("profile:0");
    app.select();
    await settle(1_000);
    expect(app.inputSnapshot().focusedID).toBe("heavy:home:card:0:0");
    expect(homeRows.every((_, row) => node(`heavy:home:row:${row}`))).toBe(true);
    check("Home");

    app.select();
    await settle(1_000);
    expect(app.inputSnapshot().focusedID).toBe("heavy:play");
    expect(relatedRows.every((_, row) => node(`heavy:related:row:${row}`))).toBe(true);
    expect(node("heavy:home")?.fields.visible).toBe(false);
    check("Title");
  } finally {
    await app.dispose();
    log.mockRestore();
    vi.useRealTimers();
  }
});
