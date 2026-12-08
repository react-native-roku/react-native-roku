import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { iconFontAssets } from "./iconFonts.mjs";

test("Material Symbols faces are packaged when their font assets reach the bundle", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-material-symbols-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const face = "MaterialSymbols_400Regular";
  const directory = resolve(root, "node_modules/@expo-google-fonts/material-symbols/400Regular");
  mkdirSync(directory, { recursive: true });
  const file = resolve(directory, face + ".ttf");
  writeFileSync(file, "font");
  const unowned = resolve(root, face + ".ttf");
  writeFileSync(unowned, "unrelated");
  assert.deepEqual(iconFontAssets([unowned]), {});
  assert.deepEqual(iconFontAssets([unowned, file], { only: new Set() }), { [face]: file });
});
