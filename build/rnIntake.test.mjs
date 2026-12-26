import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { runIntake } from "../scripts/intake-report.mjs";
import { diffSurfaces } from "../scripts/rnDiff.mjs";
import { buildIntake, FLAG_FILE, flagDefaults, renderIntake } from "../scripts/rnIntake.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(resolve(root, "compatibility/react-native", file), "utf8");

const surface = (version, exportsValue, extra = {}) => ({
  header: {
    minor: version.split(".").slice(0, 2).join("."),
    reactNative: { version, typesSource: { kind: "strict-api" } },
    reactNativeTvos: {
      version: `${version}-0`,
      typesSource: { kind: extra.tv ?? "strict-api" },
    },
  },
  exports: exportsValue,
  typeOnlyExports: [],
  runtime: { removedStubs: extra.stubs ?? [], runtimeOnly: [], declaredOnly: [] },
});
const prop = (type, more = {}) => ({ source: "Props", type, ...more });
const component = (props) => ({ kind: "component", props });
const many = (count, value) =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`tv${index}`, value]));
const entry = (status, more = {}) => ({ status, tests: [], ...more });

const before = surface(
  "0.1.0",
  {
    Gone: { kind: "object" },
    Stub: { kind: "object" },
    View: component({
      press: prop("Old"),
      skipped: prop("Old"),
      old: prop("string"),
      focus: prop("boolean", { tvos: true }),
    }),
    Text: component({ press: prop("Old", { source: "TextProps" }) }),
    Scroller: component(many(12, prop("string", { tvos: true }))),
  },
  { tv: "legacy-types" },
);
const after = surface(
  "0.2.0",
  {
    View: component({
      press: prop("New"),
      skipped: prop("New"),
      old: prop("string", { deprecated: true }),
      fresh: prop("string"),
      known: prop("string"),
    }),
    Text: component({ press: prop("New", { source: "Elsewhere" }) }),
    Scroller: component({}),
  },
  { stubs: ["Gone"] },
);
const ledgers = {
  from: {
    exports: {
      Gone: entry("partial", { tests: ["src/gone.test.ts"] }),
      Stub: entry("no-op"),
      View: entry("partial", {
        props: {
          press: entry("supported", { tests: ["src/press.test.ts"] }),
          skipped: entry("no-op"),
          old: entry("supported"),
          focus: entry("partial"),
        },
      }),
      Text: entry("partial", { props: { press: entry("partial") } }),
      Scroller: entry("partial"),
    },
  },
  to: { exports: { View: entry("partial", { props: { known: entry("no-op") } }) } },
};
const intake = () => buildIntake({ before, after, ledgers, line: { reactNative: "0.2.0" } });
const itemFor = (report, id) => report.items.find((item) => item.ids.includes(id));

test("every item has one class and an action that follows what Roku does today", () => {
  const report = intake();
  const gone = itemFor(report, "Gone");
  assert.deepEqual(
    [gone.class, gone.owner, gone.tests],
    ["Removed upstream", true, ["src/gone.test.ts"]],
  );
  const stub = itemFor(report, "Stub");
  assert.equal(stub.owner, undefined);
  assert.match(stub.action, /Nothing worked on Roku/);
  const press = itemFor(report, "View.props.press");
  assert.equal(press.class, "Runtime work");
  assert.deepEqual(press.ids.sort(), ["Text.props.press", "View.props.press"]);
  assert.deepEqual(press.exports, ["Text", "View"]);
  assert.deepEqual(press.statuses, { partial: 1, supported: 1 });
  // A change to a prop Roku ignores may be what lets it work, so it stays work.
  const skipped = itemFor(report, "View.props.skipped");
  assert.equal(skipped.class, "Runtime work");
  assert.match(skipped.action, /See whether the new form can work/);
  assert.equal(itemFor(report, "View.props.old").class, "Types only");
  assert.equal(itemFor(report, "View.props.fresh").class, "New upstream");
  assert.equal(itemFor(report, "View.props.known"), undefined);
  assert.deepEqual(report.classified, [{ id: "View.props.known", status: "no-op" }]);
  assert.deepEqual(itemFor(report, "Gone").class, "Removed upstream");
  assert.deepEqual(report.items.find((item) => item.class === "Behavior").ids, ["Gone"]);
  assert.equal(report.counts.Toolchain.items, 0);
});

test("TV items lost with the old declarations ask for a source check, in bulk per export", () => {
  const report = intake();
  const bulk = itemFor(report, "Scroller.props.tv0");
  assert.equal(bulk.ids.length, 12);
  assert.equal(bulk.name, null);
  assert.equal(bulk.owner, undefined);
  assert.match(bulk.action, /fork's source/);
  const single = itemFor(report, "View.props.focus");
  assert.equal(single.name, "focus");
  assert.equal(single.check, "tv-declarations");
  const text = renderIntake(report);
  assert.match(text, /- \[ \] 12 items of `Scroller`/);
  assert.match(text, /- \[ \] \*\*Owner\.\*\* `Gone` \(partial\)\./);
  assert.match(text, /`press` on `Text`, `View` \(partial, supported\): type: Old → New\./);
  assert.equal(renderIntake(intake()), text);
});

const flag = (name, value, create = "createJavaScriptFlagGetter") =>
  `export const ${name}: Getter<boolean> = ${create}('${name}', ${value});`;
const oldFlags = [
  "import {createJavaScriptFlagGetter} from './Base';",
  flag("same", true),
  flag("turnedOn", false),
  flag("retired", false),
  flag("reshaped", true, "createNativeFlagGetter"),
].join("\n");
const newFlags = [
  flag("same", true),
  flag("turnedOn", true),
  flag("startsOn", true),
  flag("startsOff", false),
  "export const reshaped: Getter<boolean> = fixed(true);",
].join("\r\n");

test("a flag declared in another shape is read or reported, never taken as gone", () => {
  const bare = "export const demo = createJavaScriptFlagGetter('demo', true);";
  assert.deepEqual(flagDefaults(bare), { defaults: { demo: "true" }, unread: [] });
  const wrapped =
    "export const demo =\n  createJavaScriptFlagGetter(\n    'demo',\n    true,\n  );";
  assert.deepEqual(flagDefaults(wrapped), { defaults: {}, unread: ["demo"] });
  const compare = (from, to) =>
    buildIntake({ before, after, ledgers, flags: { before: from, after: to } });
  const lost = compare(flag("demo", false), wrapped);
  const ids = lost.items.flatMap((item) => item.ids);
  assert.ok(ids.includes("demo"));
  assert.ok(!ids.includes("demo (was false)"));
  assert.equal(lost.flagsCompared, false);
  assert.equal(compare("nothing here", "nothing here").flagsCompared, false);
  const emptied = compare(flag("demo", false), "nothing here");
  assert.equal(emptied.flagsCompared, false);
  assert.ok(!emptied.items.some((item) => item.ids.join().includes("demo")));
});

test("changed, new, removed and unreadable feature flags are behavior items", () => {
  assert.deepEqual(flagDefaults(newFlags).unread, ["reshaped"]);
  const report = buildIntake({
    before,
    after,
    ledgers,
    flags: { before: oldFlags, after: newFlags },
  });
  const listed = report.items.filter((item) => item.class === "Behavior").map((item) => item.ids);
  assert.deepEqual(listed.sort(), [
    ["Gone"],
    ["reshaped"],
    ["retired (was false)"],
    ["startsOn"],
    ["turnedOn: false → true"],
  ]);
  assert.doesNotMatch(renderIntake(report), /were not compared/);
  assert.match(renderIntake(intake()), /Feature flag defaults were not compared/);
});

test("the command compares flags when both packages are in the download cache", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "intake-flags-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const put = (file, text) => {
    mkdirSync(join(folder, file, ".."), { recursive: true });
    writeFileSync(join(folder, file), text);
    return join(folder, file);
  };
  const paths = [
    put("old/surface.json", JSON.stringify(before)),
    put("new/surface.json", JSON.stringify(after)),
  ];
  const cached = (version) =>
    `.local/rn-surface-cache/react-native@${version}/package/${FLAG_FILE}`;
  const run = () => {
    const printed = [];
    const print = (text) => printed.push(text);
    assert.equal(runIntake(paths, folder, { log: print, error: print }), 0);
    return printed.join("\n");
  };
  put(cached("0.1.0"), oldFlags);
  assert.match(run(), /were not compared/);
  put(cached("0.2.0"), newFlags);
  assert.match(run(), /turnedOn: false → true/);
});

test("a manifest behind the new surface is a toolchain item", () => {
  const behind = buildIntake({ before, after, ledgers, line: { reactNative: "0.1.5" } });
  assert.match(behind.items[0].action, /pnpm line:set 0\.2\.0 --tvos 0\.2\.0-0/);
  assert.equal(behind.items[0].class, "Toolchain");
  const ahead = buildIntake({ before, after, ledgers, line: { reactNative: "0.3.0" } });
  assert.equal(ahead.counts.Toolchain.items, 0);
  assert.match(renderIntake(buildIntake({ before, after })), /No ledger for the old version/);
});

test("the committed 0.86 to 0.88 intake loses nothing", () => {
  const load = (file) => JSON.parse(read(file));
  const input = {
    before: load("0.86/surface.json"),
    after: load("0.88/surface.json"),
    ledgers: { from: load("0.86/status.json"), to: load("0.88/status.json") },
  };
  const report = buildIntake(input);
  const changes = diffSurfaces(input.before, input.after, input.ledgers).changes;
  const listed = report.items
    .filter((item) => item.class !== "Behavior")
    .flatMap((item) => item.ids);
  assert.equal(listed.length, new Set(listed).size);
  assert.deepEqual(
    [...listed, ...report.classified.map((value) => value.id)].sort(),
    changes.map((change) => change.id).sort(),
  );
  let section;
  const acted = [];
  for (const line of read("diffs/0.86-to-0.88-work-list.md").split("\n")) {
    if (line.startsWith("## ")) section = line.slice(3);
    const id = /^- `([^`]+)`$/.exec(line)?.[1];
    if (id && section !== "No change") acted.push(id);
  }
  const open = new Set(listed);
  assert.deepEqual(
    acted.filter((id) => !open.has(id)),
    [],
  );
});

test("the command reads two surfaces by path and writes the report where asked", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "intake-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const side = (name, value, ledger) => {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, "surface.json"), JSON.stringify(value));
    writeFileSync(join(folder, name, "status.json"), JSON.stringify(ledger));
    return join(folder, name, "surface.json");
  };
  const paths = [side("old", before, ledgers.from), side("new", after, ledgers.to)];
  const printed = [];
  const print = (text) => printed.push(text);
  const log = { log: print, error: print };
  const out = join(folder, "report.json");
  assert.equal(runIntake([...paths, "--json", "--out", out], folder, log), 0);
  assert.deepEqual(printed, []);
  assert.equal(JSON.parse(readFileSync(out, "utf8")).counts["Removed upstream"].entries, 15);
  assert.equal(runIntake(paths, folder, log), 0);
  assert.match(printed.at(-1), /^# React Native 0\.1\.0 to 0\.2\.0/);
  assert.equal(runIntake(["0.1"], folder, log), 1);
  assert.match(printed.at(-1), /Use pnpm line:report/);
  assert.equal(runIntake(["0.1", "0.2"], folder, log), 1);
  assert.match(printed.at(-1), /No surface at .*0\.1.surface\.json; run pnpm compat:surface/);
  assert.equal(existsSync(join(folder, "compatibility")), false);
});
