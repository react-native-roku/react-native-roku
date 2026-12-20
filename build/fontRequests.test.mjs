import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fontRequestWarnings, requestedFonts } from "./fontRequests.mjs";

test("reads the literal font names an app asks expo-font for", () => {
  const source = `
    import { useFonts } from "expo-font";
    import * as Font from "expo-font";
    import { Inter_400Regular } from "@expo-google-fonts/inter";
    const [loaded] = useFonts({
      SpaceMono: require("../assets/fonts/SpaceMono-Regular.ttf"),
      "Body-Bold": require('./Body-Bold.otf'),
      Inter_400Regular,
      ...FontAwesome.font,
    });
    Font.loadAsync("Display", require("./Display.ttf"));
  `;
  assert.deepEqual(requestedFonts(source), [
    { name: "SpaceMono", file: "../assets/fonts/SpaceMono-Regular.ttf" },
    { name: "Body-Bold", file: "./Body-Bold.otf" },
    { name: "Inter_400Regular", file: undefined },
    { name: "Display", file: undefined },
  ]);
  // Another library's loadAsync is not a font request.
  assert.deepEqual(requestedFonts(`sound.loadAsync({ uri: "a.mp3" });`), []);
});

test("warns about requested fonts that roku.config.json does not package", () => {
  const root = mkdtempSync(join(tmpdir(), "roku-font-requests-"));
  try {
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, "node_modules/lib"), { recursive: true });
    writeFileSync(
      join(root, "src/App.tsx"),
      `import { useFonts } from "expo-font";\nuseFonts({ Inter: require("../assets/Inter.ttf"), SpaceMono: require("../assets/fonts/SpaceMono.ttf"), ImportedFace });`,
    );
    writeFileSync(
      join(root, "node_modules/lib/index.js"),
      `import "expo-font"; useFonts({ Hidden: 1 });`,
    );
    const metafile = { inputs: { "src/App.tsx": {}, "node_modules/lib/index.js": {} } };
    const warnings = fontRequestWarnings(metafile, root, {
      assets: { InterRegular: "x.ttf" },
      families: { Inter: { normal: { 400: "InterRegular" } } },
    });
    assert.deepEqual(warnings, [
      'src/App.tsx asks expo-font for "SpaceMono", which roku.config.json "fonts" does not package, so it draws in the default font. Add it: {"fonts": {"assets": {"SpaceMono": "./assets/fonts/SpaceMono.ttf"}}}.',
    ]);
    assert.deepEqual(fontRequestWarnings(undefined, root, {}), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
