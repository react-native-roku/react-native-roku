import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClassified,
  library,
  membersRead,
  nativeMembers,
  printCounts,
} from "../shared/testSupport.mjs";
import { count, loader, modules, utils } from "./coverage.ts";
import createExpoFontLoader from "./ExpoFontLoader.ts";
import { resetWarnings } from "../shared/warn.ts";

const font = library("expo-font");

test("every ExpoFontLoader member, native or read by the library, is classified", () => {
  const names = new Set(nativeMembers(font.folder, "ExpoFontLoader").keys());
  assert.ok(names.has("loadAsync") && names.has("getLoadedFonts"), "parser guard");
  for (const file of ["Font.js", "FontLoader.js", "memory.js"])
    for (const name of membersRead(font.read(`build/${file}`), "ExpoFontLoader")) names.add(name);
  assert.ok(names.has("unloadAsync") && names.has("isLoaded"), "parser guard");
  checkClassified("ExpoFontLoader member", names, loader);
});

test("every ExpoFontUtils member and module the library reads is classified", () => {
  const names = new Set(nativeMembers(font.folder, "ExpoFontUtils").keys());
  for (const name of membersRead(font.read("build/FontUtils.js"), "ExpoFontUtils")) names.add(name);
  checkClassified("ExpoFontUtils member", names, utils);
  const read = new Set(
    ["ExpoFontLoader.js", "ExpoFontUtils.js"].flatMap((file) =>
      [...font.read(`build/${file}`).matchAll(/require(?:Optional)?NativeModule\('(\w+)'\)/g)].map(
        (m) => m[1],
      ),
    ),
  );
  checkClassified("module", read, modules);
});

/** A platform that remembers what the text engine was told. */
function platform(packaged = []) {
  const registered = new Map();
  return {
    registered,
    fonts: {
      registerPackaged: (family, face) => registered.set(family, face),
      has: (family) => registered.has(family) || packaged.includes(family),
    },
  };
}

function captured(run) {
  const warnings = [];
  const { warn } = console;
  console.warn = (...values) => warnings.push(values.join(" "));
  resetWarnings();
  return Promise.resolve(run())
    .finally(() => {
      console.warn = warn;
    })
    .then((result) => ({ result, warnings }));
}

test("loadAsync registers the packaged file under the family name", async () => {
  const roku = platform();
  const module = createExpoFontLoader(roku);
  assert.deepEqual(module.getLoadedFonts(), []);
  await module.loadAsync("Inter-Black", "pkg:/fonts/Inter-Black.ttf");
  assert.equal(roku.registered.get("Inter-Black"), "rnr-font:pkg:/fonts/Inter-Black.ttf");
  assert.deepEqual(module.getLoadedFonts(), ["Inter-Black"]);
});

test("a font with no file address is reported once and does not crash", async () => {
  const roku = platform();
  const module = createExpoFontLoader(roku);
  const { warnings } = await captured(async () => {
    await module.loadAsync("Broken", undefined);
    await module.loadAsync("Broken", "");
  });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /"Broken" has no file address/);
  assert.deepEqual(module.getLoadedFonts(), []);
});

test("loadFontFamilyAsync registers the regular face and says once that the rest need the config", async () => {
  const roku = platform();
  const module = createExpoFontLoader(roku);
  const faces = [
    { localUri: "pkg:/f/Bold.ttf", weight: 700 },
    { localUri: "pkg:/f/Italic.ttf", weight: 400, style: "italic" },
    { localUri: "pkg:/f/Regular.ttf", weight: 400 },
  ];
  const { warnings } = await captured(async () => {
    await module.loadFontFamilyAsync("Inter", faces);
    await module.loadFontFamilyAsync("Inter", faces);
  });
  assert.equal(roku.registered.get("Inter"), "rnr-font:pkg:/f/Regular.ttf");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /fonts\.families/);
  // One face registers quietly, and an empty list does nothing.
  const single = platform();
  const quiet = await captured(async () => {
    await createExpoFontLoader(single).loadFontFamilyAsync("One", [{ localUri: "pkg:/f/One.ttf" }]);
    await createExpoFontLoader(single).loadFontFamilyAsync("None", []);
  });
  assert.equal(single.registered.get("One"), "rnr-font:pkg:/f/One.ttf");
  assert.deepEqual(quiet.warnings, []);
});

test("the module has no unload functions, as on iOS and Android", () => {
  const module = createExpoFontLoader(platform());
  assert.equal(module.unloadAsync, undefined);
  assert.equal(module.unloadAllAsync, undefined);
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-font ${font.version} on Roku`,
    { ExpoFontLoader: loader, ExpoFontUtils: utils, modules },
    count,
  );
});
