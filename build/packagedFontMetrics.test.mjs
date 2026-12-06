import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { nativeRootEngineModule } from "./nativeRootEngine.mjs";
import { prepareRokuFontAssets, deriveTabularFont } from "./fontVariants.mjs";
import { extractFontMetrics, packagedFontMetrics } from "./packagedFontMetrics.mjs";

const require = createRequire(import.meta.url);
const path = require.resolve("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf");

test("extracts proportional and baked tabular advances from the final bytes", () => {
  const bytes = readFileSync(path);
  const raw = extractFontMetrics(bytes);
  const { bytes: tabular, digitAdvance } = deriveTabularFont(bytes);
  const baked = extractFontMetrics(tabular);
  assert.equal(raw.units, 2048);
  assert.ok(raw.ascent > 0 && raw.descent < 0);
  assert.ok(raw.ascii.charCodeAt(87) > raw.ascii.charCodeAt(105));
  assert.ok(new Set(raw.ascii.slice(48, 58)).size > 1);
  assert.deepEqual(
    [...baked.ascii.slice(48, 58)].map((ch) => ch.charCodeAt(0)),
    Array(10).fill(digitAdvance),
  );
  assert.ok(
    baked.ranges.some(([start, widths]) => start <= 0x2026 && start + widths.length > 0x2026),
  );
});

test("keeps readable faces and aliases when a sibling has no usable table", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-font-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const invalid = join(directory, "invalid.ttf");
  writeFileSync(invalid, "incomplete");
  const faces = packagedFontMetrics({ Body: path, Alternate: path, Invalid: invalid });
  assert.deepEqual(Object.keys(faces), ["Body", "Alternate"]);
  assert.equal(faces.Body, faces.Alternate);
});

test("extracts adjusted advances for both pair and class kerning in Inter", () => {
  const { pairAdvances } = extractFontMetrics(readFileSync(path));
  const { left, right, rows, adjustments } = pairAdvances;
  const lookup = (pair) => {
    const row = rows[left.charCodeAt(pair.charCodeAt(0) - 32) - 32];
    const column = right.charCodeAt(pair.charCodeAt(1) - 32) - row.charCodeAt(0);
    return column >= 0 ? (adjustments[row.charCodeAt(column + 1) - 32] ?? 0) : 0;
  };
  assert.equal(lookup("Pe"), -11);
  assert.equal(lookup("rf"), 32);
  assert.equal(lookup("rm"), 32);
  assert.equal(lookup("fo"), -60);
  assert.equal(lookup("P "), 0);
});

test("warns with the font name and keeps basic widths when kerning is malformed", (t) => {
  const bytes = readFileSync(path);
  for (let i = 0; i < bytes.readUInt16BE(4); i++) {
    const record = 12 + i * 16;
    if (bytes.toString("ascii", record, record + 4) !== "GPOS") continue;
    const positioning = bytes.readUInt32BE(record + 8);
    bytes.writeUInt16BE(0xffff, positioning + 4);
    break;
  }
  const warning = t.mock.method(console, "warn", () => {});
  const metrics = extractFontMetrics(bytes, "Broken Inter");
  assert.equal(metrics.ascii.charCodeAt(0x50), 1308);
  assert.equal(metrics.pairAdvances, undefined);
  assert.equal(warning.mock.callCount(), 1);
  assert.match(warning.mock.calls[0].arguments[0], /Broken Inter/);
});

test("links the custom frontend to its own staged physical advances only in a direct build", async (t) => {
  const output = mkdtempSync(join(tmpdir(), "rnr-custom-fonts-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const importer = new URL("../src/direct/scene.ts", import.meta.url).pathname;
  const specifier = "./bundledFontMetrics";
  const defines = { __RNR_EXPERIMENT_DIRECT_COMMIT__: "true" };
  assert.equal(nativeRootEngineModule(specifier, importer, defines, output), undefined);
  const fonts = prepareRokuFontAssets({
    assets: { Body: path },
    variants: ["tabular-nums"],
    outputDirectory: join(output, "fonts"),
    emitMetrics: true,
  });
  const linked = nativeRootEngineModule(specifier, importer, defines, output);
  assert.equal(linked, join(output, "fonts/packaged-advances.js"));
  const { default: faces } = await import(linked);
  assert.deepEqual(Object.keys(faces), Object.keys(fonts.assets));
  for (const [family, file] of Object.entries(fonts.assets))
    assert.deepEqual(faces[family], extractFontMetrics(readFileSync(file)));
  assert.equal(nativeRootEngineModule(specifier, importer, {}, output), undefined);
  assert.equal(
    nativeRootEngineModule(specifier, join(output, "other.ts"), defines, output),
    undefined,
  );
});
