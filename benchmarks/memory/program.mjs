import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

// The HBC 96 CLI lacks Unicode property escapes. The packaged application
// builds its grapheme fallback from a dynamic RegExp with those classes.
const unicodeRanges = new Map();
function unicodeClass(property) {
  if (unicodeRanges.has(property)) return unicodeRanges.get(property);
  const matcher = new RegExp(String.raw`\p{${property}}`, "u");
  const escape = (point) => String.raw`\u{${point.toString(16)}}`;
  const ranges = [];
  let start = -1;
  for (let point = 0; point <= 0x110000; point++) {
    if (point <= 0x10ffff && matcher.test(String.fromCodePoint(point))) {
      if (start < 0) start = point;
    } else if (start >= 0) {
      ranges.push(escape(start) + (start + 1 === point ? "" : "-" + escape(point - 1)));
      start = -1;
    }
  }
  const result = ranges.join("");
  unicodeRanges.set(property, result);
  return result;
}

function prepareArchive(source, census) {
  assert.match(source, /RNR_HOST_READY/);
  assert.match(source, /initApiObject/);
  let archive = source.replace(
    /new RegExp\(\s*String.raw`([^`]+)`,\s*["']gu["']\s*\)/g,
    (match, pattern) => {
      if (!pattern.includes("\\p{")) return match;
      const expanded = pattern.replace(/\\p\{([\w=]+)\}/g, (_escape, property) =>
        unicodeClass(property),
      );
      return `new RegExp(${JSON.stringify(expanded)}, "gu")`;
    },
  );
  if (census) {
    const retire = /this\.retiring\.push\(([\w$]+)\);/g;
    assert.equal([...archive.matchAll(retire)].length, 1, "Direct retirement hook");
    archive = archive.replace(retire, (statement, node) => statement + `p8TrackRetired(${node});`);
  }
  return archive;
}

const local = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

export async function hermesProgram({
  runtime,
  archive,
  journeys,
  engine,
  height,
  cycles,
  census,
  replay = local("reference-cycle.js") + "\n" + local("reference-replay.js"),
  native = local("native.js"),
}) {
  assert.ok(!census || engine === "direct");
  const require = createRequire(join(runtime, "package.json"));
  const { build, transform } = require("esbuild");
  const { transformSync } = require("@babel/core");
  // Use the same classes transform the installed SDK uses for native hosts.
  const sdkRequire = createRequire(join(runtime, "node_modules/@roku-sdk/tooling/package.json"));
  const focus = await build({
    stdin: {
      contents: 'export { FocusRouterModel } from "./src/testing/FocusRouterModel.ts";',
      resolveDir: runtime,
    },
    bundle: true,
    format: "iife",
    globalName: "p7Focus",
    write: false,
  });
  const guard = readFileSync(join(runtime, "scripts/lab/journeys.mjs"), "utf8")
    .replace(
      'import { waitForPlayback } from "./playback.mjs";',
      'function waitForPlayback() { throw Error("Playback requires a device"); }',
    )
    .replace(/^export /gm, "");
  const config = `const p7Journeys=${JSON.stringify(journeys)},p7Engine=${JSON.stringify(engine)},p7Height=${height},p7Cycles=${cycles},p7CheckpointAt=[5],p7CheckpointEvery=10,p7Snapshots=false;`;
  const shared = [
    config,
    local("virtual-time.js"),
    focus.outputFiles[0].text,
    guard,
    native,
    census ? local("retirement.js") : "",
    replay,
  ].join("\n");
  const lowered = await transform(shared, {
    target: "es2016",
    loader: "js",
    legalComments: "none",
  });
  const { code } = transformSync(lowered.code, {
    babelrc: false,
    configFile: false,
    sourceType: "script",
    plugins: [sdkRequire.resolve("@babel/plugin-transform-classes")],
  });
  return `function p7LoadSdkArchive() {\n${prepareArchive(archive, census)}\n}\n${code}\n`;
}
