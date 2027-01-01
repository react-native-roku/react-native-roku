import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  applyReadme,
  loadDocsData,
  overallStatus,
  renderMatrix,
  renderReadmeBlock,
  renderStatusLine,
  replaceBetween,
} from "../scripts/rnDocs.mjs";
import { packageRoot } from "./index.mjs";

test("the generated audit command stays on the stable React Native line during previews", () => {
  const current = loadDocsData(packageRoot);
  assert.equal(current.packageSpec, `react-native-roku@rn-${current.minor}`);
});

const ledger = {
  header: { reactNative: "0.99.1", reactNativeTvos: "0.99.1-0" },
  exports: {
    View: {
      status: "partial",
      tests: ["src/react-native/view.test.ts"],
      limitations: ["Layout is Yoga."],
      deviceJourneys: ["starter-smoke"],
      props: {
        style: { status: "partial", tests: [] },
        focusable: { status: "supported", tests: ["a.test.ts"] },
        onPressIn: { status: "no-op", tests: [], limitations: ["x"] },
        hitSlop: { status: "unclassified", tests: [] },
        elevation: { status: "unclassified", tests: [] },
      },
    },
    ToastAndroid: {
      status: "unsupported",
      error: "C32_PLATFORM_API",
      alternative: "Use Alert.",
      tests: [],
      members: {
        show: { status: "unsupported", tests: [], error: "C32_PLATFORM_API" },
        SHORT: { status: "supported", tests: [] },
      },
    },
    Settings: { status: "unclassified", tests: [] },
    UTFSequence: { status: "supported", tests: [] },
    Vibration: { status: "no-op", tests: [], limitations: ["No motor."] },
  },
};
const surface = {
  exports: {
    View: { kind: "component", props: { elevation: { platform: "android" }, hitSlop: {} } },
    ToastAndroid: { kind: "object" },
  },
};
const registry = {
  modules: {
    "react-native": { version: "0.99.1-0", limitations: "A host subset.", exports: {} },
    "lib-verified": {
      version: "1.2.3",
      limitations: "Bounded.",
      contracts: ["c1"],
      device: { release: "9.9.9-rc.1", record: "compatibility/device-records/9.9.9-rc.1.json" },
      exports: {
        a: { status: "supported", members: [], props: [] },
        b: { status: "partial", limitations: "Only left.", members: [], props: [] },
        c: { status: "unsupported", limitations: "Use fetch.", members: [], props: [] },
      },
    },
    "lib-pending": {
      version: "0.1.0",
      limitations: "",
      contracts: [],
      device: "pending",
      exports: { d: { status: "partial", members: [], props: [] } },
    },
  },
  contracts: { c1: { tests: ["src/lib.test.ts", "examples/x.ts"] } },
};
const data = {
  registry,
  ledger,
  surface,
  apps: {
    release: "0.99.0",
    passed: 2,
    total: 3,
    devices: "a Roku Ultra and a Roku Express",
    os: "16",
  },
  minor: "0.99",
  packageSpec: "react-native-roku@rn-0.99",
  records: new Map([
    [
      "compatibility/device-records/9.9.9-rc.1.json",
      { version: "9.9.9-rc.1", device: { model: "4850X", firmware: "16.0.4" } },
    ],
  ]),
};

test("the status line counts apps, core APIs, libraries and verified libraries", () => {
  const line = renderStatusLine({
    ...data,
    registry: {
      ...registry,
      modules: {
        ...registry.modules,
        "lib-unavailable": { exports: { e: { status: "unsupported" } } },
      },
    },
  });
  assert.match(
    line,
    /^Runs React Native 0\.99 apps on Roku\. Release 0\.99\.0 results\. 2 of our \[3 open-source test apps\]\(https:\/\/github\.com\/[^)]+\/compatibility\/north-star\/README\.md\) passed on a Roku Ultra and a Roku Express\./,
  );
  assert.match(line, / 2 of 5 core React Native APIs work, most with limits;/);
  assert.match(
    line,
    /; 1 are accepted and do nothing, and 1 throw a clear error \(1 not reviewed yet\)\./,
  );
  assert.match(
    line,
    / All 3 covered libraries import and build\. 1 works, most with limits; 1 works except for APIs that throw a clear error when used; 1 is unavailable\./,
  );
  assert.match(
    line,
    / 1 of the 3 have been checked on a Roku Ultra, the others only in host tests\. \[See what works\]\(#what-works-on-a-roku\)\.$/,
  );
});

test("the README block shows counts honestly, the device, and every library", () => {
  const block = renderReadmeBlock(data);
  assert.match(block, /^## What works on a Roku/);
  assert.match(
    block,
    /React Native\*\* 0\.99\.1, with the TV additions of react-native-tvos 0\.99\.1-0/,
  );
  assert.match(
    block,
    /Roku Ultra 4850X with Roku OS 16\.0\.4, from release 9\.9\.9-rc\.1 \(\[device record\]\(compatibility\/device-records\/9\.9\.9-rc\.1\.json\)\)/,
  );
  assert.match(block, /supported +█+░+ +1 {2}works, no known limits\n/);
  assert.match(
    block,
    /\*\*Test apps \(release 0\.99\.0\)\*\* 2 of 3 open-source apps passed on a Roku Ultra and a Roku Express with Roku OS 16\./,
  );
  assert.match(block, /unclassified +█+░+ +1\n/);
  // Props: 5 total, 3 classified, 2 not yet.
  assert.match(block, /Props: 3 of 5 classified, 2 not yet/);
  assert.match(block, /unclassified {0,}█+░+ +2 +not reviewed yet/);
  assert.match(
    block,
    /\| `lib-verified` \| 1\.2\.3 \| partly unavailable \| 1 supported, 1 partial, 1 unsupported \| verified, \[9\.9\.9-rc\.1\]\(compatibility\/device-records\/9\.9\.9-rc\.1\.json\) \|/,
  );
  assert.match(
    block,
    /\| `lib-pending` \| 0\.1\.0 \| works, with limits \| 1 partial \| pending \(host tests only\) \|/,
  );
  assert.match(block, /1 verified on a Roku, 1 pending/);
  assert.match(block, /`npx react-native-roku@rn-0\.99 audit`/);
  assert.ok(!/https?:\/\//.test(block), "no external links or badge services");
  assert.ok(!block.includes("!["), "no images");
});

test("a status word is read from the mix of APIs", () => {
  assert.equal(overallStatus({ supported: 3 }), "works");
  assert.equal(overallStatus({ supported: 2, partial: 1 }), "works, with limits");
  assert.equal(overallStatus({ supported: 1, "no-op": 1 }), "works, with limits");
  assert.equal(overallStatus({ partial: 4, unsupported: 1 }), "partly unavailable");
  assert.equal(overallStatus({ supported: 1, unsupported: 1 }), "partly unavailable");
  assert.equal(overallStatus({ unsupported: 2 }), "unavailable");
  assert.equal(
    overallStatus({ unsupported: 0 }),
    "works, with limits",
    "an empty library is not called working",
  );
});

test("the table starts with a core react-native row built from the ledger", () => {
  const rows = renderReadmeBlock(data)
    .split("\n")
    .filter((line) => line.startsWith("| `"));
  assert.match(
    rows[0],
    /^\| `react-native` \(core\) \| 0\.99\.1 \| partly unavailable \| 1 supported, 1 partial, 1 no-op, 1 unsupported, 1 unclassified \| device journeys ran on earlier builds \(\[device evidence\]\(docs\/compatibility\.md#device-evidence\)\); no module record for a release yet \|$/,
  );
  assert.match(rows[1], /^\| `lib-pending`/);
  assert.match(renderMatrix(data), /Core status: \*\*partly unavailable\*\*/);
});

test("replaceBetween rewrites only what is between the markers and needs both", () => {
  const markers = ["<!-- s -->", "<!-- e -->"];
  const text = "before\n<!-- s -->\nold\n<!-- e -->\nafter";
  assert.equal(replaceBetween(text, markers, "new"), "before\n<!-- s -->\nnew\n<!-- e -->\nafter");
  assert.equal(
    replaceBetween(replaceBetween(text, markers, "new"), markers, "new"),
    replaceBetween(text, markers, "new"),
  );
  assert.throws(() => replaceBetween("no markers", markers, "x"), /needs exactly one/);
  assert.throws(() => replaceBetween(text + text, markers, "x"), /needs exactly one/);
  assert.throws(() => replaceBetween("<!-- e -->\n<!-- s -->", markers, "x"), /needs exactly one/);
});

test("applyReadme fills both blocks and is idempotent", () => {
  const readme =
    "# t\n\n<!-- compatibility:status:start -->\n<!-- compatibility:status:end -->\n\nintro\n\n<!-- compatibility:start -->\nold\n<!-- compatibility:end -->\n\n## next\n";
  const once = applyReadme(readme, data);
  assert.match(once, /Runs React Native 0\.99 apps/);
  assert.match(once, /## What works on a Roku/);
  assert.ok(!once.includes("\nold\n"));
  assert.ok(once.endsWith("## next\n"));
  assert.equal(applyReadme(once, data), once);
});

test("the matrix has a section per export and library with limits, alternatives and evidence", () => {
  const matrix = renderMatrix(data);
  const section = (heading) =>
    matrix.slice(matrix.indexOf(heading), matrix.indexOf("\n### ", matrix.indexOf(heading) + 3));
  const view = section("### `View`");
  assert.match(view, /Status: \*\*partial: works with limits\*\* \(component\)/);
  assert.match(view, /- Layout is Yoga\./);
  assert.match(
    view,
    /Tests: \[view\.test\.ts\]\(https:\/\/github\.com\/react-native-roku\/react-native-roku\/blob\/HEAD\/src\/react-native\/view\.test\.ts\)/,
  );
  assert.match(view, /Device journeys: `starter-smoke`/);
  assert.match(view, /Props supported or partial \(2\): `focusable`, `style`/);
  assert.match(view, /Props no-op \(1\): `onPressIn`/);
  // Notable unclassified props leave out Android-only ones.
  assert.match(view, /Props not classified yet \(2\): `hitSlop`; 1 is iOS or Android only/);
  const toast = section("### `ToastAndroid`");
  assert.match(toast, /Fails with `C32_PLATFORM_API`\./);
  assert.match(toast, /Use instead: Use Alert\./);
  assert.match(toast, /Members supported or partial \(1\): `SHORT`/);
  assert.match(toast, /Members unsupported \(1\): `show` \(C32_PLATFORM_API\)/);
  assert.match(section("### `Settings`"), /not classified yet/);
  assert.match(section("### `Vibration`"), /No motor\./);
  const verified = section("### `lib-verified` 1.2.3");
  assert.match(
    verified,
    /On a Roku: verified on a Roku Ultra 4850X, Roku OS 16\.0\.4, release 9\.9\.9-rc\.1, \[device record\]\(\.\.\/compatibility\/device-records\/9\.9\.9-rc\.1\.json\)/,
  );
  assert.match(verified, /Supported APIs \(1\): `a`/);
  assert.match(verified, /`b`: Only left\./);
  assert.match(verified, /Unsupported APIs \(1\): `c`/);
  assert.match(verified, /`c`: Use fetch\./);
  assert.match(verified, /Tests: \[lib\.test\.ts\]/);
  assert.ok(!verified.includes("x.ts"), "only source and build tests are linked");
  assert.match(section("### `lib-pending` 0.1.0"), /On a Roku: pending; host tests only\./);
});

test("the README and the matrix in the repository are current", () => {
  const result = spawnSync(process.execPath, ["scripts/compat-docs.mjs", "--check"], {
    cwd: packageRoot,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /"status":"passed"/);
});
