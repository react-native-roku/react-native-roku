import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildRenderHarness, renderApplication } from "./hostRender.mjs";
import { journeyTiming } from "./journeyTiming.mjs";

test("timed rasters share the installed cache and complete distinct native requests serially", async () => {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const consumer = realpathSync(mkdtempSync(join(tmpdir(), "north-star-raster-")));
  try {
    mkdirSync(join(consumer, "node_modules"));
    symlinkSync(repo, join(consumer, "node_modules/react-native-roku"), "dir");
    const dir = join(consumer, ".roku/src/generated");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "fontAssets.ts"),
      'export const fontAssets={Inter:"pkg:/fonts/Inter.ttf"};',
    );
    const application = join(dir, "application.mjs"),
      harness = join(dir, "harness.mjs");
    writeFileSync(
      application,
      `const abortControllerAtImport = typeof AbortController;
    export function mountApplication({scene, textRaster}) {
      if (abortControllerAtImport !== "undefined") throw Error("Node AbortController leaked into the application");
      scene.insert(scene.root, scene.create("group"));
      const bitmap = key => ({key, width:1, height:1, pixels:()=>new Uint8Array(4)});
      return {async whenCommitted() {
        const start = Date.now();
        const a = textRaster.acquirePixels(bitmap("a"));
        const same = textRaster.acquirePixels(bitmap("a"));
        const b = textRaster.acquirePixels(bitmap("b"));
        if (textRaster.diagnostics().pending !== 2) throw Error("expected two pending native rasters");
        const first = await a;
        if ((await same).image.uri !== first.image.uri) throw Error("duplicate raster missed cache");
        if (Date.now()-start < 90 || textRaster.diagnostics().pending !== 1) throw Error("first reply did not occupy a native turn");
        const second = await b;
        if (Date.now()-start < 180 || second.image.uri === first.image.uri) throw Error("distinct rasters must take consecutive native turns");
        const active = textRaster.acquirePixels(bitmap("active"));
        const queued = textRaster.acquirePixels(bitmap("queued"));
        textRaster.dispose();
        if (!(await Promise.allSettled([active,queued])).every(entry=>entry.status==="rejected")) throw Error("disposed requests were delivered");
      }, async dispose() { textRaster.dispose(); }};
    }`,
    );
    await buildRenderHarness(consumer, harness, {
      config: {
        deviceTiming: journeyTiming({ rasterLatencyMs: 100 }),
        focusEngine: true,
        fonts: { defaultFamily: "Inter" },
        viewport: { width: 1920, height: 1080 },
      },
    });
    const result = renderApplication(consumer, { application, harness }, [consumer]);
    assert.equal(result.status, "ok", JSON.stringify(result));
    assert.equal(result.rejections ?? 0, 0);
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});
