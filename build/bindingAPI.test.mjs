import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { declarations, review } from "../scripts/bindingAPI.mjs";

test("a type-only change requires a new version note and an addition records its first renderer", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "binding-api-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const entry = resolve(root, "index.d.ts");
  const generate = (previous, version) =>
    declarations({ stable: entry }, previous, "1.0.0", version);
  writeFileSync(entry, 'export type { Mode } from "./mode";');
  writeFileSync(resolve(root, "mode.d.ts"), 'export type Mode = "on";');
  const initial = generate({ entries: {} }, "0.88.0");
  const note = {
    version: initial.version,
    renderer: "0.88.0",
    note: "Initial binding types",
    sha256: createHash("sha256").update(JSON.stringify(initial)).digest("hex"),
  };
  review(initial, [note]);
  assert.equal(initial.entries.stable.Mode.value, false);
  writeFileSync(resolve(root, "mode.d.ts"), 'export type Mode = "on" | "off";');
  const changed = generate(initial, "0.88.1");
  assert.throws(() => review(changed, [note]), /Binding API changed/);
  assert.throws(() => review(initial, [note, note]), /newer binding API version/);
  assert.throws(() => review(initial, [{ ...note, note: " " }]), /needs a renderer version/);
  writeFileSync(
    entry,
    'export type { Mode } from "./mode"; export declare function read(): boolean;',
  );
  const next = generate(initial, "0.88.2");
  assert.equal(next.entries.stable.Mode.since, "0.88.0");
  assert.equal(next.entries.stable.read.since, "0.88.2");
  assert.equal(next.entries.stable.read.value, true);
});

test("a helper's inherited field is checked through aliases and cycles without importing private siblings", (t) => {
  const directory = mkdtempSync(resolve(tmpdir(), "binding-references-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const root = resolve(directory, "node_modules", "installed");
  mkdirSync(root, { recursive: true });
  const entry = resolve(root, "index.d.ts");
  writeFileSync(
    entry,
    'import type { Payload as Input } from "./payload"; export declare function read(p:Input):string;',
  );
  writeFileSync(
    resolve(root, "payload.d.ts"),
    'export interface Payload extends Base { next?: Payload } import { Base } from "./base";',
  );
  const generate = (previous, field, unrelated = "number") => {
    writeFileSync(
      resolve(root, "base.d.ts"),
      "export interface Base { " + field + " } export type Unused = " + unrelated,
    );
    return declarations({ stable: entry }, previous, "1.1.0", "0.88.4-rc.2");
  };
  const initial = generate({ entries: {} }, "id: string");
  const note = {
    version: initial.version,
    renderer: "0.88.4-rc.2",
    note: "Reference baseline",
    sha256: createHash("sha256").update(JSON.stringify(initial)).digest("hex"),
  };
  review(generate(initial, "id: string", "boolean"), [note]);
  assert.throws(() => review(generate(initial, "id: number"), [note]), /Binding API changed/);
  const next = generate(initial, "id: string; mode?: boolean");
  assert.deepEqual(next.entries.stable.read.fields, { mode: "0.88.4-rc.2" });
  assert.deepEqual(generate(next, "id: string; mode?: boolean"), next);
});

test("adding a base introduces inherited fields but does not age the export", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "binding-base-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const entry = resolve(root, "index.d.ts");
  writeFileSync(entry, "export interface Props { old: string }");
  const before = declarations({ stable: entry }, { entries: {} }, "1.0.0", "0.88.4-rc.1");
  writeFileSync(
    entry,
    "interface Options { enabled?: boolean } export interface Props extends Options { old: string }",
  );
  const after = declarations({ stable: entry }, before, "1.1.0", "0.88.4-rc.2");
  assert.equal(after.entries.stable.Props.since, "0.88.4-rc.1");
  assert.deepEqual(after.entries.stable.Props.fields, { enabled: "0.88.4-rc.2" });
});
