import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  buildReport,
  compareLines,
  compareVersions,
  fetchUpstream,
  findChanges,
  parseVersion,
  readPinned,
  renderReport,
} from "../scripts/upstreamWatch.mjs";

const root = resolve(import.meta.dirname, "..");

const pinned = {
  line: "0.88",
  reactNative: "0.88.1",
  reactNativeTvos: "0.88.1-0",
  react: "19.3.0",
  metro: "0.87.3",
  rokuSdk: "2.19.1",
};
/** npm exactly in step with `pinned`. Each test changes only what it is about. */
const inStep = () => ({
  reactNative: { latest: "0.88.1", next: null, lineStable: null },
  reactNativeTvos: { latest: "0.88.1-0", next: null, tags: { "0.88-stable": "0.88.1-0" } },
  react: { latest: "19.3.0" },
  rokuSdk: { latest: "2.19.1" },
  requirements: {},
  expoTemplate: { version: "58.0.1", expo: "~58.0.0", react: "19.3.0", reactNative: "0.88.1" },
  notes: [],
});
const kinds = (upstream) => findChanges(pinned, upstream).map((finding) => finding.kind);

test("versions of React Native and of the TV fork are read and ordered", () => {
  assert.equal(parseVersion("0.89.0-rc.5").prerelease, true);
  assert.equal(parseVersion("0.89.0-0rc2").prerelease, true);
  assert.deepEqual(
    {
      revision: parseVersion("0.85.3-3").revision,
      prerelease: parseVersion("0.85.3-3").prerelease,
    },
    { revision: 3, prerelease: false },
  );
  assert.throws(() => parseVersion("latest"), /Not a version/);
  const ordered = ["0.88.1", "0.88.2", "0.88.10", "0.89.0-rc.0", "0.89.0-rc.5", "0.89.0"];
  assert.deepEqual([...ordered].reverse().sort(compareVersions), ordered);
  assert.equal(compareVersions("0.88.1-0", "0.88.1-1"), -1);
  assert.equal(compareVersions("0.89.0-0rc2", "0.89.0-0"), -1);
  assert.equal(compareVersions("0.88.1", "0.88.1"), 0);
  // Lines are numbers: 0.100 comes after 0.99, which text order gets wrong.
  assert.equal(compareLines("0.100", "0.99"), 1);
  assert.equal(compareLines("0.88", "0.88"), 0);
});

test("the followed versions come from the registry and the toolchain file", () => {
  const checkout = mkdtempSync(join(tmpdir(), "upstream-watch-"));
  const write = (path, value) => {
    mkdirSync(dirname(join(checkout, path)), { recursive: true });
    writeFileSync(join(checkout, path), JSON.stringify(value));
  };
  const registry = {
    modules: {
      "react-native": { reactNativeVersion: "0.88.1", reactNativeTvosVersion: "0.88.1-0" },
    },
  };
  write("compatibility/registry.json", registry);
  write("config/toolchain.json", {
    packages: { react: "19.3.0", "@roku-sdk/tooling": "2.19.1" },
    optionalPackages: { metro: { metro: "0.87.3" } },
  });
  assert.deepEqual(readPinned(checkout), pinned);

  registry.modules["react-native"].reactNativeVersion = "newest";
  write("compatibility/registry.json", registry);
  assert.throws(() => readPinned(checkout), /no usable reactNative version/);
});

test("this checkout names the versions it follows", () => {
  const followed = readPinned(root);
  assert.equal(followed.line, parseVersion(followed.reactNative).line);
  assert.equal(parseVersion(followed.reactNativeTvos).line, followed.line);
});

test("nothing is reported when npm has what the line follows", () => {
  const report = buildReport({ pinned, upstream: inStep(), now: new Date("2026-12-07T12:00:00Z") });
  assert.deepEqual(report.findings, []);
  assert.equal(report.news, false);
  assert.equal(report.key, "");
  assert.match(renderReport(report), /Nothing is new/);
});

test("a patch of the followed line is reported from either tag", () => {
  const latest = inStep();
  latest.reactNative.latest = "0.88.2";
  assert.deepEqual(kinds(latest), ["patch"]);

  // Once a newer line is latest, the patch is only on the line's own tag.
  const lineTag = inStep();
  lineTag.reactNative = { latest: "0.89.0", next: null, lineStable: "0.88.3" };
  lineTag.requirements = { "0.89.0": { react: "^19.3.0", metro: "^0.87.1" } };
  const findings = findChanges(pinned, lineTag);
  assert.deepEqual(
    findings.map((finding) => finding.id),
    ["react-native-0.89.0", "react-native-0.88.3"],
  );

  const fork = inStep();
  fork.reactNativeTvos.tags["0.88-stable"] = "0.88.1-1";
  assert.deepEqual(kinds(fork), ["fork-patch"]);
});

test("a release candidate says whether React and Metro move", () => {
  const upstream = inStep();
  upstream.reactNative.next = "0.89.0-rc.5";
  upstream.reactNativeTvos.next = "0.89.0-0rc2";
  upstream.requirements = { "0.89.0-rc.5": { react: "^19.3.0", metro: "^0.88.0" } };
  const [finding, ...rest] = findChanges(pinned, upstream);
  assert.deepEqual(rest, []);
  assert.equal(finding.kind, "release-candidate");
  assert.match(finding.detail, /stays on React 19\.3/);
  assert.match(finding.detail, /needs Metro `\^0\.88\.0`.*expect build work/);
  assert.match(finding.detail, /react-native-tvos has the prerelease 0\.89\.0-0rc2/);

  upstream.requirements["0.89.0-rc.5"] = { react: "^19.4.0", metro: null };
  const [moved] = findChanges(pinned, upstream);
  assert.match(moved.detail, /needs React `\^19\.4\.0`.*expect renderer work/);
  assert.match(moved.detail, /Metro requirement could not be read/);
});

test("a candidate of the followed line or of the newest stable line is not news", () => {
  const upstream = inStep();
  upstream.reactNative.next = "0.88.2-rc.0";
  assert.deepEqual(kinds(upstream), []);
  upstream.reactNative = { latest: "0.89.0", next: "0.89.1-rc.0", lineStable: null };
  assert.deepEqual(kinds(upstream), ["new-line"]);
});

test("a new stable minor is reported with what the TV fork has for it", () => {
  const upstream = inStep();
  upstream.reactNative.latest = "0.89.0";
  upstream.requirements = { "0.89.0": { react: "^19.3.0", metro: "^0.88.0" } };
  const [waiting] = findChanges(pinned, upstream);
  assert.equal(waiting.kind, "new-line");
  assert.match(waiting.detail, /react-native-tvos has nothing for 0\.89 yet/);

  upstream.reactNativeTvos.latest = "0.89.0-0";
  const [ready] = findChanges(pinned, upstream);
  assert.match(ready.detail, /react-native-tvos has 0\.89\.0-0 for it/);
});

test("React and the Expo template are reported when they move ahead", () => {
  const patch = inStep();
  patch.react.latest = "19.3.1";
  assert.deepEqual(kinds(patch), ["react-patch"]);

  const minor = inStep();
  minor.react.latest = "19.4.0";
  const [finding] = findChanges(pinned, minor);
  assert.equal(finding.kind, "react-line");
  assert.match(finding.action, /Nothing to do until a React Native version needs it/);

  const expo = inStep();
  expo.expoTemplate = {
    version: "59.0.0",
    expo: "~59.0.0",
    react: "19.3.0",
    reactNative: "0.89.0",
  };
  assert.deepEqual(kinds(expo), ["expo"]);
});

test("a new Roku SDK version is reported separately from React Native", () => {
  const upstream = inStep();
  upstream.rokuSdk.latest = "2.20.0";
  const report = buildReport({ pinned, upstream });
  assert.deepEqual(
    report.findings.map((finding) => finding.kind),
    ["roku-sdk"],
  );
  assert.equal(report.key, "roku-sdk-2.20.0");
  assert.match(renderReport(report), /\| @roku-sdk\/tooling \| 2\.19\.1 \| 2\.20\.0 \(latest\) \|/);
});

test("the key changes with the findings and not with the day", () => {
  const upstream = inStep();
  upstream.reactNative.latest = "0.88.2";
  upstream.react.latest = "19.3.1";
  const monday = buildReport({ pinned, upstream, now: new Date("2026-12-07T09:00:00Z") });
  const tuesday = buildReport({ pinned, upstream, now: new Date("2026-12-08T09:00:00Z") });
  assert.equal(monday.key, "react-19.3.1,react-native-0.88.2");
  assert.equal(tuesday.key, monday.key);
  assert.notEqual(tuesday.checked, monday.checked);
  assert.equal(monday.headline, "React Native 0.88.2 is out");
  const markdown = renderReport(monday);
  assert.match(markdown, /^<!-- upstream-key: react-19\.3\.1,react-native-0\.88\.2 -->\n/);
  assert.match(markdown, /\| react-native \| 0\.88\.1 \| 0\.88\.2 \(latest\) \|/);
  assert.match(markdown, /To do: Run the checks of the 0\.88 line against 0\.88\.2/);
});

test("npm is read through small endpoints and bad values are dropped", async () => {
  const answers = {
    "/-/package/react-native/dist-tags": {
      latest: "0.88.2",
      next: "0.89.0-rc.5",
      nightly: "x; rm",
    },
    "/-/package/react-native-tvos/dist-tags": { latest: "0.88.1-0", "0.88-stable": "0.88.1-0" },
    "/-/package/react/dist-tags": { latest: "19.3.1" },
    "/-/package/@roku-sdk%2ftooling/dist-tags": { latest: "2.20.0" },
    "/react-native/0.88.2": { peerDependencies: { react: "^19.3.0" } },
    "/react-native/0.89.0-rc.5": { peerDependencies: { react: "^19.3.0 || $(id)" } },
    "/@react-native%2fmetro-config/0.88.2": { dependencies: { "metro-config": "^0.87.1" } },
    "/@react-native%2fmetro-config/0.89.0-rc.5": { dependencies: { "metro-config": "^0.88.0" } },
  };
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    const path = url.replace("https://registry.npmjs.org", "");
    if (!(path in answers)) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => answers[path] };
  };
  const upstream = await fetchUpstream({ pinned, fetchImpl });
  assert.ok(asked.every((url) => url.startsWith("https://registry.npmjs.org/")));
  assert.ok(asked.every((url) => !url.endsWith(".tgz")));
  assert.deepEqual(upstream.rokuSdk, { latest: "2.20.0" });
  assert.deepEqual(upstream.reactNative, {
    latest: "0.88.2",
    next: "0.89.0-rc.5",
    lineStable: null,
  });
  assert.deepEqual(upstream.requirements["0.88.2"], { react: "^19.3.0", metro: "^0.87.1" });
  // A range that is not a plain range is not passed on.
  assert.deepEqual(upstream.requirements["0.89.0-rc.5"], { react: null, metro: "^0.88.0" });
  assert.equal(upstream.expoTemplate, null);
  assert.deepEqual(upstream.notes, [
    "npm gave an unusable version for react-native@nightly.",
    "Could not read expo-template-default from npm (HTTP 404).",
  ]);
  const report = buildReport({ pinned, upstream });
  assert.match(renderReport(report), /## Could not check\n\n- npm gave an unusable version/);
  assert.doesNotMatch(JSON.stringify([report.key, report.headline]), /; rm|\$\(/);
});

test("the workflow reports through one issue and runs nothing from npm", () => {
  const workflow = readFileSync(resolve(root, ".github/workflows/upstream-watch.yml"), "utf8");
  assert.match(workflow, /if: github\.repository == 'react-native-roku\/react-native-roku'/);
  assert.match(workflow, /permissions:\n {2}contents: read\n {2}issues: write\n/);
  assert.match(workflow, /node scripts\/upstream-watch\.mjs --markdown .* --github-output/);
  assert.doesNotMatch(workflow, /pnpm install|npm install|npx /);
  // Values that come from npm reach the shell as environment variables only.
  const scripts = workflow.split(/\n {8}run: \|\n/).slice(1);
  assert.ok(scripts.length > 0);
  for (const script of scripts) assert.doesNotMatch(script.split(/\n {6}- /)[0], /\$\{\{/);
});
