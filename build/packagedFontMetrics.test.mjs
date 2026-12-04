import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { deriveTabularFont } from "./fontVariants.mjs";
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
