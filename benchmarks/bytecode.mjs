// node benchmarks/bytecode.mjs IN.zip OUT.zip
//
// Converts a built react-native-roku ZIP into one that ships Hermes bytecode, as
// `rk build --compile-ts` does for an SDK app: the program at the manifest's ts_path
// is compiled with the SDK's own hermesc and its default options, and the manifest
// points at the .hbc. react-native-roku lowers block scoping after the SDK build, so
// the SDK's flag cannot do this itself.
//
// A developer channel cannot run the result: Roku OS refuses sideloaded bytecode
// ("Compiled hbc not permitted") on devices without the rsg_typescript token. It is the
// input for a store package or beta channel, the only way to measure a bytecode start.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** The SDK's hermesc for this machine, from the given project's installed tooling. */
export function sdkHermesc(root = resolve(import.meta.dirname, "..")) {
  const path = resolve(
    root,
    "node_modules/@roku-sdk/tooling/bin",
    process.platform,
    process.arch,
    process.platform === "win32" ? "hermesc.exe" : "hermesc",
  );
  assert.ok(
    existsSync(path),
    `The Roku SDK has no hermesc for ${process.platform}-${process.arch}`,
  );
  // As the SDK does: package installs do not keep the binary's executable bit.
  if (process.platform !== "win32") chmodSync(path, 0o755);
  return path;
}

/** Returns the manifest with ts_path moved from the JavaScript program to its bytecode. */
export function bytecodeManifest(manifest) {
  const match = /^ts_path=pkg:\/(.+)\.js[ \t]*$/m.exec(manifest);
  assert.ok(match, "The manifest has no ts_path to a JavaScript program");
  return {
    program: match[1] + ".js",
    bytecode: match[1] + ".hbc",
    manifest: manifest.replace(match[0], `ts_path=pkg:/${match[1]}.hbc`),
  };
}

export function convertToBytecode(input, output, { hermesc = sdkHermesc() } = {}) {
  const work = mkdtempSync(join(tmpdir(), "rnr-bytecode-"));
  try {
    execFileSync("unzip", ["-q", resolve(input), "-d", work]);
    const manifestPath = join(work, "manifest");
    const { program, bytecode, manifest } = bytecodeManifest(readFileSync(manifestPath, "utf8"));
    // The SDK's default hermesc options (compile-hermes.ts), with its source map.
    const compiled = spawnSync(
      hermesc,
      [
        "-emit-binary",
        "-output-source-map",
        "-w",
        "-g0",
        "-fstrip-function-names",
        join(work, program),
        "-out",
        join(work, bytecode),
      ],
      { encoding: "utf8" },
    );
    assert.equal(
      compiled.status,
      0,
      `hermesc rejected the program:\n${compiled.error?.message ?? compiled.stderr.slice(0, 2000)}`,
    );
    rmSync(join(work, program));
    rmSync(join(work, program + ".map"), { force: true });
    rmSync(join(work, bytecode + ".map"), { force: true });
    writeFileSync(manifestPath, manifest);
    rmSync(resolve(output), { force: true });
    execFileSync("zip", ["-q", "-r", resolve(output), "."], { cwd: work });
    return {
      program,
      bytecode,
      bytes: readFileSync(join(work, bytecode)).length,
      output: resolve(output),
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [input, output] = process.argv.slice(2);
  assert.ok(input && output, "Usage: node benchmarks/bytecode.mjs IN.zip OUT.zip");
  console.log(JSON.stringify(convertToBytecode(input, output)));
}
