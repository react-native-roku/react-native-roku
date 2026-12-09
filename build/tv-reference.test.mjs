import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { Script } from "node:vm";
import { join } from "node:path";
import { packageRoot } from "./index.mjs";
import { buildApp, resolveApp } from "../scripts/lab/app.mjs";
import { loadJourneys } from "../scripts/lab-device.mjs";
import { verifyTracedZip } from "../scripts/lab/traceAdapter.mjs";

const source = join(packageRoot, "examples/tv-reference");

function sources(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sources(join(directory, entry.name))
      : /\.(?:tsx?|json)$/.test(entry.name)
        ? [join(directory, entry.name)]
        : [],
  );
}

test("the reference app uses only the public API, no network and no application code", () => {
  const text = sources(join(source, "src"))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  const imports = [...text.matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1]);
  for (const specifier of imports)
    assert.ok(
      specifier.startsWith(".") ||
        specifier === "react" ||
        /^react-native(?:-roku\/(?:app-registry|image|react-native))?$/.test(specifier),
      `${specifier} is not a relative import, react, react-native or a public react-native-roku export`,
    );
  assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|WebSocket|https?:\/\//, "no network use");
  assert.doesNotMatch(text, /player|Player/, "nothing from a consuming application");
  // The shapes the app exists to reproduce.
  assert.match(text, /tvFocusScrollPlan/);
  assert.match(text, /display: visible \? "flex" : "none"/);
  assert.match(text, /overflow: "hidden"/);
  assert.match(text, /letterSpacing/);
  assert.match(text, /<Modal/);
  assert.match(text, /memo\(/);
  const config = JSON.parse(readFileSync(join(source, "roku.config.json"), "utf8"));
  assert.equal(config.focusEngine, true);
});

test("the reference app's journeys name controls the app declares", () => {
  const document = loadJourneys(join(source, "journeys.json"));
  const text = sources(join(source, "src"))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  const known = [
    /^profile:\d$/,
    /^card:[0-4]:\d+$/,
    /^rel:0:\d+$/,
    /^nav:(?:home|search|library|settings|profile)$/,
    /^detail:(?:play|more)$/,
    /^modal:(?:ok|cancel)$/,
    /^shape:(?:intended|play)$/,
  ];
  const names = new Set();
  for (const journey of Object.values(document.journeys)) {
    names.add(journey.start);
    for (const step of journey.steps) if (typeof step.expect === "string") names.add(step.expect);
  }
  for (const name of names)
    assert.ok(
      known.some((pattern) => pattern.test(name)),
      `${name} is not a control name the app declares`,
    );
  for (const literal of [
    "detail:play",
    "detail:more",
    "modal:ok",
    "modal:cancel",
    "shape:intended",
    "shape:play",
  ])
    assert.ok(text.includes(`"${literal}"`), `${literal} is in the source`);
  assert.ok(text.includes("`profile:${index}`") && text.includes("`rel`") === false);
  assert.equal(
    document.journeys["pick-profile"].start,
    "profile:0",
    "the app starts on the profile picker",
  );
});

test(
  "the reference app builds a channel ZIP with the package CLI",
  { timeout: 600000 },
  async (t) => {
    // Inside the checkout, as lab:device builds it: a file here belongs to the checkout's own
    // package scope, which is what made a clean tree's first build bundle two renderers.
    mkdirSync(join(packageRoot, ".local"), { recursive: true });
    const root = mkdtempSync(join(packageRoot, ".local/roku-tv-reference-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const copy = join(root, "tv-reference");
    cpSync(source, copy, {
      recursive: true,
      filter: (path) => !/[\\/](?:node_modules|dist|\.roku)(?:[\\/]|$)/.test(path),
    });
    rmSync(join(copy, ".roku"), { recursive: true, force: true });
    const app = resolveApp(copy);
    assert.equal(app.name, "TvReference");
    const built = await buildApp(app, { profile: "production", root: packageRoot });
    assert.ok(existsSync(built.zip));
    // One renderer: every renderer module in the bundle comes from the package copy, once.
    const inputs = Object.keys(
      JSON.parse(readFileSync(join(copy, ".roku/src/generated/frontend.metafile.json"), "utf8"))
        .inputs,
    );
    assert.equal(
      inputs.filter((path) => /[\\/]nativeHostContext\.ts$/.test(path)).length,
      1,
      "exactly one nativeHostContext module",
    );
    const runtime = inputs.filter((path) => /[\\/]src[\\/]react-native[\\/]/.test(path));
    assert.ok(runtime.length > 20);
    assert.ok(
      runtime.every((path) => path.startsWith("node_modules/react-native-roku/src/")),
      "renderer modules come from the package copy, not the checkout's src",
    );
    assert.ok(statSync(built.zip).size > 100000, "the ZIP holds a program");
    // The app type-checks against the package's declarations, as a consumer's would.
    execFileSync(
      join(packageRoot, "node_modules/.bin/tsc6"),
      ["--noEmit", "-p", "tsconfig.react.json"],
      {
        cwd: copy,
        stdio: "pipe",
      },
    );
    execFileSync("unzip", ["-tq", built.zip]);
    const manifest = execFileSync("unzip", ["-p", built.zip, "manifest"], { encoding: "utf8" });
    assert.match(manifest, /^title=RNR TV Reference$/m);
    const program = execFileSync("unzip", ["-p", built.zip, "source/compiled/index.js"], {
      encoding: "utf8",
      maxBuffer: 64 << 20,
    });
    for (const marker of ["detail:play", "RNR_HOST_READY", "RNR_TV_WAVE"])
      assert.ok(program.includes(marker), `the program contains ${marker}`);
    // The reference app does not call structuredClone. Even so, the SDK must
    // retain the installer and its DataCloneError path in the shipped program.
    assert.match(program, /\.structuredClone\s*=/);
    assert.ok(program.includes("DataCloneError"));
    assert.throws(() => verifyTracedZip(built.zip), /RNR_PERF_TRACE/);
    const traced = await buildApp(app, { profile: "production", root: packageRoot, trace: true });
    verifyTracedZip(traced.zip);
    new Script(
      execFileSync("unzip", ["-p", traced.zip, "source/compiled/index.js"], {
        encoding: "utf8",
        maxBuffer: 64 << 20,
      }),
    );
    const listing = execFileSync("unzip", ["-Z1", built.zip], { encoding: "utf8" });
    assert.match(
      listing,
      /RNRFocusRouter\.brs/,
      "focusEngine puts the focus router in the channel",
    );
    assert.match(listing, /\.png/, "the artwork is packaged");
    assert.doesNotMatch(listing, /(?:^csfake\/|RNRTestChannelStore\.)/m);
  },
);
