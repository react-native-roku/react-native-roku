import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bytecodeManifest, convertToBytecode, sdkHermesc } from "./bytecode.mjs";

test("moves ts_path from the program to its bytecode and keeps the other entries", () => {
  const result = bytecodeManifest(
    "title=Hello\nts_path=pkg:/source/compiled/index.js\nrsg_version=2.0\n",
  );
  assert.equal(result.program, "source/compiled/index.js");
  assert.equal(result.bytecode, "source/compiled/index.hbc");
  assert.equal(
    result.manifest,
    "title=Hello\nts_path=pkg:/source/compiled/index.hbc\nrsg_version=2.0\n",
  );
  assert.throws(() => bytecodeManifest("title=Hello\n"), /no ts_path/);
});

test("compiles a ZIP's program with the SDK's hermesc", () => {
  const root = mkdtempSync(join(tmpdir(), "rnr-bytecode-test-"));
  const app = join(root, "app");
  mkdirSync(join(app, "source/compiled"), { recursive: true });
  writeFileSync(join(app, "manifest"), "title=T\nts_path=pkg:/source/compiled/index.js\n");
  writeFileSync(join(app, "source/compiled/index.js"), "var x = [1, 2].map((n) => n * 2);\n");
  execFileSync("zip", ["-q", "-r", join(root, "in.zip"), "."], { cwd: app });
  const result = convertToBytecode(join(root, "in.zip"), join(root, "out.zip"), {
    hermesc: sdkHermesc(),
  });
  assert.ok(result.bytes > 0);
  const listing = execFileSync("unzip", ["-l", join(root, "out.zip")], { encoding: "utf8" });
  assert.match(listing, /source\/compiled\/index\.hbc/);
  assert.doesNotMatch(listing, /source\/compiled\/index\.js\b/);
  assert.doesNotMatch(listing, /source\/compiled\/index\.hbc\.map/);
  execFileSync("unzip", ["-q", join(root, "out.zip"), "manifest", "-d", join(root, "out")]);
  assert.match(
    readFileSync(join(root, "out/manifest"), "utf8"),
    /ts_path=pkg:\/source\/compiled\/index\.hbc\n$/,
  );
});

test("reports what hermesc rejects", () => {
  const root = mkdtempSync(join(tmpdir(), "rnr-bytecode-test-"));
  const app = join(root, "app");
  mkdirSync(join(app, "source/compiled"), { recursive: true });
  writeFileSync(join(app, "manifest"), "ts_path=pkg:/source/compiled/index.js\n");
  writeFileSync(join(app, "source/compiled/index.js"), "var pattern = /\\p{L}/u;\n");
  execFileSync("zip", ["-q", "-r", join(root, "in.zip"), "."], { cwd: app });
  assert.throws(
    () => convertToBytecode(join(root, "in.zip"), join(root, "out.zip")),
    /hermesc rejected the program/,
  );
});
