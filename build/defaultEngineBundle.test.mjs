import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { packageRoot } from "./index.mjs";
import { prepareRokuProject } from "./project.mjs";
import { ensureAppLinks } from "../scripts/lab/app.mjs";

function tvReference(t) {
  const local = resolve(packageRoot, ".local");
  mkdirSync(local, { recursive: true });
  const scratch = mkdtempSync(resolve(local, "engine-bundle-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  t.mock.property(process, "env", { ...process.env });
  for (const key of ["RNR_ENGINE", "RNR_EXPERIMENTS", "RNR_PERF_TRACE", "RNR_DISABLE_MASK_REPAINT"])
    delete process.env[key];

  const app = resolve(scratch, "tv-reference");
  const fixture = resolve(packageRoot, "examples/tv-reference");
  mkdirSync(app);
  for (const name of ["roku.config.json", "tsconfig.react.json", "src"])
    cpSync(resolve(fixture, name), resolve(app, name), { recursive: true });
  ensureAppLinks(app);
  return app;
}

async function buildFrontend(app) {
  const { generated, fontMetrics } = await prepareRokuProject(app);
  const graph = JSON.parse(readFileSync(resolve(generated, "frontend.metafile.json"), "utf8"));
  const bundles = Object.fromEntries(
    Object.keys(graph.outputs)
      .filter((name) => /\.m?js$/.test(name))
      .map((name) => [name, readFileSync(resolve(app, name))]),
  );
  return {
    bundles,
    inputs: Object.keys(graph.inputs),
    fontMetrics,
    components: readFileSync(resolve(generated, "nativeComponents.ts"), "utf8"),
  };
}

test("TV Reference defaults to the same direct frontend as the legacy opt-in", async (t) => {
  const app = tvReference(t);
  const { bundles, inputs, fontMetrics, components } = await buildFrontend(app);
  assert.ok(inputs.some((name) => /src[/\\]direct[/\\]index\.ts$/.test(name)));
  assert.ok(!inputs.some((name) => /src[/\\]react-native[/\\]createNativeRoot\.ts$/.test(name)));
  assert.ok(Object.keys(fontMetrics).length > 0);
  // Direct presents the PNG with ordinary Posters and still uses the raster Task.
  assert.doesNotMatch(components, /RNRBitmapLabel/);
  assert.match(components, /RNRTextRasterTask/);

  process.env.RNR_EXPERIMENTS = "direct-commit";
  const legacy = await buildFrontend(app);
  assert.deepEqual(legacy.bundles, bundles);
  assert.deepEqual(legacy.fontMetrics, fontMetrics);
  assert.equal(legacy.components, components);
});
