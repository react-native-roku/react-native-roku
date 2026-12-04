import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { packageRoot } from "./index.mjs";
import { prepareRokuProject } from "./project.mjs";
import { ensureAppLinks } from "../scripts/lab/app.mjs";

// The original c5cdd4b9 budget plus 11,617 bytes for the TV Reference shapes
// entry, preserving the previous headroom. The default excludes src/direct.
const maximumBytes = 1_800_137;

test("TV Reference keeps the direct engine out of the default bundle", async (t) => {
  const local = resolve(packageRoot, ".local");
  mkdirSync(local, { recursive: true });
  const scratch = mkdtempSync(resolve(local, "default-engine-bundle-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  for (const key of ["RNR_EXPERIMENTS", "RNR_PERF_TRACE"]) {
    const value = process.env[key];
    delete process.env[key];
    t.after(() => {
      if (value !== undefined) process.env[key] = value;
    });
  }

  const app = resolve(scratch, "tv-reference");
  const fixture = resolve(packageRoot, "examples/tv-reference");
  mkdirSync(app);
  for (const name of ["roku.config.json", "tsconfig.react.json", "src"])
    cpSync(resolve(fixture, name), resolve(app, name), { recursive: true });
  ensureAppLinks(app);
  await prepareRokuProject(app);
  const graph = JSON.parse(
    readFileSync(resolve(app, ".roku/src/generated/frontend.metafile.json"), "utf8"),
  );
  assert.ok(
    Object.keys(graph.inputs).some((name) =>
      /src[/\\]react-native[/\\]createNativeRoot\.ts$/.test(name),
    ),
    "The default frontend must reach the planned engine",
  );
  assert.deepEqual(
    Object.keys(graph.inputs).filter((name) => /src[/\\]direct[/\\]/.test(name)),
    [],
  );
  const bytes = Object.entries(graph.outputs)
    .filter(([name]) => /\.m?js$/.test(name))
    .reduce((total, [, output]) => total + output.bytes, 0);
  assert.ok(
    bytes > 0 && bytes <= maximumBytes,
    `TV Reference frontend: ${bytes} bytes, limit ${maximumBytes}`,
  );
});
