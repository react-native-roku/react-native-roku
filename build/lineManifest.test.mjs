import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { runLine } from "../scripts/line.mjs";
import {
  checkLine,
  lineFiles,
  manifestPath,
  otherLines,
  readLine,
  setLine,
} from "../scripts/lineManifest.mjs";
import { readPinned } from "../scripts/upstreamWatch.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (folder, file) => readFileSync(resolve(folder, file), "utf8");
const json = (folder, file) => JSON.parse(read(folder, file));
const files = [manifestPath, ...lineFiles];

function checkout(t) {
  const copy = mkdtempSync(resolve(tmpdir(), "line-"));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const file of files) {
    mkdirSync(dirname(resolve(copy, file)), { recursive: true });
    copyFileSync(resolve(root, file), resolve(copy, file));
  }
  return copy;
}

function cli(folder, ...args) {
  const lines = [];
  const print = (line) => lines.push(line);
  const code = runLine(args, folder, { log: print, error: print });
  return { code, output: lines.join("\n") };
}

test("the current line checks cleanly and setting it again writes nothing", (t) => {
  assert.deepEqual(checkLine(root), []);
  const copy = checkout(t);
  assert.equal(cli(copy, "check").code, 0);
  assert.deepEqual(setLine(copy, readLine(copy).reactNative), []);
  for (const file of files) assert.equal(read(copy, file), read(root, file));
});

test("check names every stale version and line number, including repeated references", (t) => {
  const copy = checkout(t);
  const pins = readLine(copy);
  const toolchain = "config/toolchain.json";
  const file = "src/react-native/environment.ts";
  const source = read(copy, file);
  const line = source.slice(0, source.indexOf("minor: ")).split("\n").length;
  writeFileSync(resolve(copy, file), source.replace(/minor: \d+,/, "minor: 999,"));
  const check = cli(copy, "check");
  assert.equal(check.code, 1);
  assert.ok(check.output.startsWith(`${file}:${line}: minor expected`));
  writeFileSync(resolve(copy, toolchain), read(copy, toolchain).replaceAll(pins.metro, "9.0.0"));
  const issues = checkLine(copy);
  assert.equal(issues.length, 3);
  assert.equal(issues.filter((issue) => issue.includes("metro expected")).length, 2);
  assert.deepEqual(setLine(copy, pins.reactNative).sort(), [toolchain, file]);
  assert.deepEqual(checkLine(copy), []);
});

test("a new line updates the runtime, registry and tools without rewriting history", (t) => {
  const copy = checkout(t);
  const original = json(root, "package.json");
  const result = cli(copy, "set", "0.97.2");
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(checkLine(copy), []);
  const pins = readLine(copy);
  assert.equal(pins.line, "0.97");
  assert.equal(pins.reactNativeTvos, "0.97.2-0");
  const manifest = json(copy, "package.json");
  assert.equal(manifest.version, original.version.replace(/^\d+\.\d+/, "0.97"));
  assert.equal(manifest.dependencies["@react-native/normalize-colors"], "0.97.2");
  assert.equal(manifest.publishConfig.tag, original.publishConfig.tag.replace(/^rn-.*/, "rn-0.97"));
  assert.ok(manifest.files.includes("compatibility/react-native/0.97/status.json"));
  assert.equal(json(copy, "config/release.json").distTag, "rn-0.97");
  const registry = json(copy, "compatibility/registry.json");
  assert.equal(registry.modules["react-native"].version, pins.reactNativeTvos);
  assert.equal(registry.modules["react-native"].reactNativeVersion, pins.reactNative);
  assert.equal(registry.modules["react-native"].reactNativeTvosVersion, pins.reactNativeTvos);
  assert.match(read(copy, "src/react-native/environment.ts"), /minor: 97,\s+patch: 2,/);
  assert.match(read(copy, "docs/maintenance.md"), /0\.97\.x/);
  assert.match(read(copy, "README.md"), /rn-0\.86/);
  const history = (folder) => read(folder, "README.md").split("Generated from [").at(-1);
  assert.equal(history(copy), history(root));
  assert.deepEqual(setLine(copy, pins.reactNative), []);
});

test("a candidate uses the selected fork and coordinated versions", (t) => {
  const copy = checkout(t);
  const result = cli(
    copy,
    "set",
    "0.97.0-rc.3",
    "--tvos",
    "0.97.0-0rc2",
    "--react",
    "19.5.2",
    "--react-types",
    "19.5.1",
    "--reconciler",
    "0.36.1",
    "--scheduler",
    "0.30.1",
    "--metro",
    "0.96.1",
    "--expo",
    "61",
  );
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(checkLine(copy), []);
  assert.match(read(copy, "src/react-native/environment.ts"), /prerelease: "rc.3"/);
  const toolchain = json(copy, "config/toolchain.json");
  assert.equal(toolchain.packages["react-reconciler"], "0.36.1");
  assert.equal(toolchain.packages.scheduler, "0.30.1");
  assert.equal(toolchain.optionalPackages.metro.metro, "0.96.1");
  const metro = toolchain.optionalPackages.metro;
  assert.equal(metro["react-native"], "npm:react-native-tvos@0.97.0-0rc2");
  assert.equal(json(copy, "package.json").dependencies.react, "19.5.2");
  assert.equal(json(copy, "package.json").devDependencies["@types/react"], "19.5.1");
  const shelf = json(copy, "benchmarks/shelf/react/package.json");
  assert.deepEqual(
    [shelf.dependencies.react, shelf.devDependencies["@types/react"]],
    ["19.5.2", "19.5.1"],
  );
  assert.match(read(copy, "docs/getting-started.md"), /Expo SDK 61/);
  assert.match(read(copy, "docs/getting-started.md"), /its bundled React 19\.5 and reports/);
  assert.deepEqual(setLine(copy, "0.97.0-rc.3"), []);
});

test("a package manifest with its own pin fails the check until it follows or is listed", (t) => {
  const copy = checkout(t);
  const write = (file, value) => {
    mkdirSync(dirname(resolve(copy, file)), { recursive: true });
    writeFileSync(resolve(copy, file), JSON.stringify(value, null, 2));
  };
  const stale = {
    dependencies: { react: "~19.1.0", "react-native": "npm:react-native-tvos@0.80.0-0" },
  };
  write("examples/new-app/package.template.json", stale);
  write("examples/new-app/node_modules/dependency/package.json", stale);
  write("docs/releases/sample/package.json", stale);
  write(Object.keys(otherLines)[0], stale);
  write("examples/ranges/package.json", {
    dependencies: { react: "*", scheduler: "file:../scheduler.tgz", metro: ">=0.80 <1" },
    devDependencies: { "@types/react": `^${readLine(copy).reactTypes}` },
  });
  assert.deepEqual(checkLine(copy), [
    `examples/new-app/package.template.json:3: react expected ${readLine(copy).react}, found 19.1.0`,
    "examples/new-app/package.template.json:4: reactNativeTvos expected " +
      `${readLine(copy).reactNativeTvos}, found 0.80.0-0`,
  ]);
});

test("every manifest listed as another line still exists and still differs", () => {
  const pins = readLine(root);
  for (const file of Object.keys(otherLines)) {
    const manifest = json(root, file);
    assert.notEqual(manifest.dependencies.react, pins.react, `Remove ${file} from otherLines`);
  }
});

test("a candidate can be set and undone without a byte of difference", (t) => {
  const copy = checkout(t);
  const pins = readLine(root);
  setLine(copy, "0.97.0-rc.3", {
    reactNativeTvos: "0.97.0-0rc2",
    react: "19.5.2",
    reactTypes: "19.5.1",
    reactReconciler: "0.36.1",
    scheduler: "0.30.1",
    metro: "0.96.1",
    expoSdk: "61",
  });
  const { line, reactNative, ...others } = pins;
  setLine(copy, reactNative, others);
  assert.deepEqual(checkLine(copy), []);
  for (const file of files) assert.equal(read(copy, file), read(root, file), file);
});

test("the watch reads the manifest even before the registry is updated", (t) => {
  const copy = checkout(t);
  const pins = {
    ...readLine(copy),
    reactNative: "0.88.9",
    line: "0.88",
    reactNativeTvos: "0.88.9-1",
  };
  pins.reactNativeTooling = pins.reactNative;
  writeFileSync(resolve(copy, manifestPath), JSON.stringify(pins));
  assert.equal(readPinned(copy).reactNative, pins.reactNative);
  assert.equal(readPinned(copy).reactNativeTvos, pins.reactNativeTvos);
  pins.line = "0.89";
  writeFileSync(resolve(copy, manifestPath), JSON.stringify(pins));
  assert.throws(() => readPinned(copy), /does not belong/);
});

test("invalid inputs and missing markers fail before writing any file", (t) => {
  const copy = checkout(t);
  for (const args of [
    ["set", "latest"],
    ["set", "0.97.0-rc.3"],
    ["set", "0.97.0", "--tvos", "0.96.0-0"],
    ["set", "0.97.0", "--metro", "1.0.0\n"],
    ["set", "0.97.0", "--react", "19.5.0-rc.1"],
    ["set", "0.97.0", "--react-types", "19.5.0-rc.1"],
    ["set", "0.97.0", "--unexpected"],
    ["check", "0.97.0"],
  ])
    assert.equal(cli(copy, ...args).code, 1);
  const file = "docs/maintenance.md";
  writeFileSync(resolve(copy, file), "");
  assert.throws(() => setLine(copy, "0.97.0"), /maintenance.md:1: expected/);
  for (const name of files) if (name !== file) assert.equal(read(copy, name), read(root, name));
});

test("the remote review fixture still exercises each component on this line", () => {
  const { line } = readLine(root);
  const base = `compatibility/react-native/${line}`;
  const missing = `No surface for ${line}: run pnpm compat:surface ${readLine(root).reactNative}`;
  assert.ok(existsSync(resolve(root, base, "surface.json")), missing);
  const surface = json(root, base + "/surface.json");
  const ledger = json(root, base + "/status.json");
  const review = json(root, "scripts/fixtures/remote-prop-review.json");
  const pending = [];
  assert.equal(surface.header.reactNative.version, readLine(root).reactNative);
  for (const name of review.components) {
    const groups = [review, ...review.groups.filter((group) => group.components.includes(name))];
    const own = surface.exports[name]?.props;
    assert.ok(own, `No props for ${name} on ${line}`);
    for (const key of Object.keys(own)) {
      const status = ledger.exports[name]?.props?.[key]?.status;
      if (!status || status === "unclassified") pending.push(`${name}.${key}`);
    }
    const inherited = name === "TVTextScrollView" ? surface.exports.ScrollView.props : {};
    const props = { ...inherited, ...own };
    const keys = groups.flatMap((group) => [...group.callbacks, ...Object.keys(group.settings)]);
    assert.ok(
      keys.some((key) => Object.hasOwn(props, key)),
      `No review cases for ${name}`,
    );
  }
  assert.deepEqual(pending, ["TVTextScrollView.Context"]);
});
