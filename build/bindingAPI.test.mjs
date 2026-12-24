import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
