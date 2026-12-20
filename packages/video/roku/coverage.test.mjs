// Run with: node --test roku/*.test.mjs  (Node 24 or newer), from a folder that has
// react-native-video installed, or with REACT_NATIVE_VIDEO_DIR naming its folder.
// Fails when the library's native boundary has a name the Roku table does not classify.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { commands, count, events, extras, props, srcFields } from "./coverage.ts";

const here = dirname(fileURLToPath(import.meta.url));
/**
 * Finds the real, installed library, so the checks read ITS spec files and not a copy.
 * Looks in the folder named by the environment variable, then in node_modules folders
 * above the current folder and above this file. Fails (never skips) when it is not found.
 */
function libraryFolder(name, variable) {
  const named = process.env[variable];
  if (named) {
    if (!existsSync(join(named, "package.json")))
      throw new Error(`${variable}=${named} has no package.json; name the folder of ${name}`);
    return resolve(named);
  }
  for (const start of [process.cwd(), here]) {
    for (let dir = resolve(start); ; dir = dirname(dir)) {
      const candidate = join(dir, "node_modules", name);
      if (existsSync(join(candidate, "package.json"))) return candidate;
      if (dirname(dir) === dir) break;
    }
  }
  throw new Error(
    `Cannot find ${name}. Run these tests from a folder that has it installed, or set ${variable} to its folder.`,
  );
}

const library = libraryFolder("react-native-video", "REACT_NATIVE_VIDEO_DIR");
const read = (path) => readFileSync(join(library, path), "utf8");
console.log(
  `checking against react-native-video ${JSON.parse(read("package.json")).version} at ${library}`,
);

/** The `name?: type` members at the given indent inside the block starting at `start`. */
function members(source, start, indent = "  ") {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `cannot find "${start}" in the spec`);
  const body = source.slice(from + start.length);
  const end = body.search(/^\S/m); // the closing brace in column 0
  const lines = (end === -1 ? body : body.slice(0, end)).split("\n");
  return lines.map((line) => new RegExp(`^${indent}(\\w+)\\??:`).exec(line)?.[1]).filter(Boolean);
}

const component = read("src/specs/VideoNativeComponent.ts");
const manager = read("src/specs/NativeVideoManager.ts");
const propsAndEvents = members(component, "export interface VideoNativeProps extends ViewProps {");
const specProps = propsAndEvents.filter((name) => !/^on[A-Z]/.test(name));
const specEvents = propsAndEvents.filter((name) => /^on[A-Z]/.test(name));
const specSrc = members(component, "export type VideoSrc = Readonly<{");
const specCommands = members(manager, "export interface VideoManagerType {");

function check(kind, spec, table) {
  const missing = spec.filter((name) => !Object.hasOwn(table, name));
  assert.deepEqual(
    missing,
    [],
    `${kind} not classified in roku/coverage.ts: ${missing.join(", ")}`,
  );
  const stale = Object.keys(table).filter((name) => !spec.includes(name));
  assert.deepEqual(stale, [], `${kind} classified but no longer in the spec: ${stale.join(", ")}`);
  for (const [name, entry] of Object.entries(table)) {
    assert.ok(
      ["works", "partial", "not-on-roku"].includes(entry.status),
      `${kind} ${name} has a bad status`,
    );
    if (entry.status !== "works")
      assert.ok(entry.note && entry.note.length > 8, `${kind} ${name} needs a note saying why`);
  }
}

test("the spec files were parsed (guards the parser itself)", () => {
  assert.ok(specProps.length > 30, `only ${specProps.length} props found`);
  assert.ok(specEvents.length > 20, `only ${specEvents.length} events found`);
  assert.ok(specSrc.length > 15, `only ${specSrc.length} src fields found`);
  assert.ok(specCommands.length >= 11, `only ${specCommands.length} commands found`);
  assert.ok(specProps.includes("paused") && specEvents.includes("onVideoLoad"));
});

test("every native prop is classified", () => check("prop", specProps, props));
test("every field of src is classified", () => check("src field", specSrc, srcFields));
test("every native event is classified", () => check("event", specEvents, events));
test("every VideoManager command is classified", () => check("command", specCommands, commands));

test("prints the library's Roku health number", () => {
  const rows = {
    props: count(props),
    "src fields": count(srcFields),
    events: count(events),
    commands: count(commands),
    extras: count(extras),
  };
  const pad = (value, width) => String(value).padEnd(width);
  const lines = [
    `${pad("react-native-video 6.20.0 on Roku", 20)} works  partial  not-on-roku  total`,
  ];
  for (const [name, c] of Object.entries(rows))
    lines.push(
      `${pad(name, 20)} ${pad(c.works, 6)} ${pad(c.partial, 8)} ${pad(c["not-on-roku"], 12)} ${c.total}`,
    );
  const all = ["props", "src fields", "events", "commands"].map((name) => rows[name]);
  const sum = (key) => all.reduce((total, c) => total + c[key], 0);
  lines.push(
    `${pad("all", 20)} ${pad(sum("works"), 6)} ${pad(sum("partial"), 8)} ${pad(sum("not-on-roku"), 12)} ${sum("total")}`,
  );
  console.log(lines.join("\n"));
});
