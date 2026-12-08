import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { pinRuntimeArchive } from "./runtimeLock.mjs";

const lock = (version: string) => `packages:

  react-is@19.3.1:
    resolution: {integrity: sha512-other}

  react-native-roku@file:../runtime.tgz:
    resolution: {integrity: sha512-old, tarball: file:../runtime.tgz}
    version: ${version}
    hasBin: true

snapshots:

  react-native-roku@file:../runtime.tgz(esbuild@0.28.1)(react@19.2.8):
    dependencies:
      react: 19.2.8
`;

function archive(version: string) {
  const root = mkdtempSync(join(tmpdir(), "roku-lock-"));
  mkdirSync(join(root, "package"));
  writeFileSync(
    join(root, "package/package.json"),
    JSON.stringify({ name: "react-native-roku", version }),
  );
  execFileSync("tar", ["-czf", join(root, "runtime.tgz"), "-C", root, "package"]);
  return { root, path: join(root, "runtime.tgz") };
}

it("pins the fixture's runtime entry to the archive's integrity and version", () => {
  // The fixtures' lockfiles were written for 0.3.0-alpha.0; a 1.0.0-rc.1
  // archive must install from them with --frozen-lockfile.
  const { root, path } = archive("1.0.0-rc.1");
  try {
    const pinned = pinRuntimeArchive(lock("0.3.0-alpha.0"), path);
    const integrity = createHash("sha512").update(readFileSync(path)).digest("base64");
    expect(pinned).toBe(lock("1.0.0-rc.1").replace("sha512-old", `sha512-${integrity}`));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("refuses a lockfile without exactly one runtime entry", () => {
  const { root, path } = archive("1.0.0");
  try {
    expect(() => pinRuntimeArchive("packages:\n", path)).toThrow(/one renderer tarball/);
    expect(() => pinRuntimeArchive(lock("0.3.0") + lock("0.3.0"), path)).toThrow(
      /one renderer tarball/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
