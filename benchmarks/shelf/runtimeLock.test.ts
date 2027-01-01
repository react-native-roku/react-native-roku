import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { fixtureLock, pinRuntimeArchive } from "./runtimeLock.mjs";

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

function archive(version: string, dependencies: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "roku-lock-"));
  mkdirSync(join(root, "package"));
  writeFileSync(
    join(root, "package/package.json"),
    JSON.stringify({ name: "react-native-roku", version, dependencies }),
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

it("selects a frozen graph by the archive's React dependency and refuses missing dependencies", () => {
  const old = archive("0.88.1", { "rnr-renderer-react": "npm:react@19.3.0" });
  const previous = archive("0.88.2-rc.2", {
    react: "19.3.0",
    sax: "1.6.1",
    "@noble/ciphers": "1.3.0",
  });
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "../../package.json"), "utf8"));
  const current = archive(pkg.version, pkg.dependencies);
  const unknown = archive("0.88.3", { absent: "1.0.0" });
  try {
    expect(fixtureLock(old.path)).toContain("rnr-renderer-react: react@19.3.0");
    expect(fixtureLock(previous.path)).toContain("'@noble/ciphers': 1.3.0");
    const pinned = fixtureLock(current.path);
    expect(pinned).not.toContain("rnr-renderer-react:");
    expect(pinned).not.toContain("'@noble/ciphers': 1.3.0");
    expect(() => fixtureLock(unknown.path)).toThrow(/renderer dependency absent/);
  } finally {
    for (const { root } of [old, previous, current, unknown])
      rmSync(root, { recursive: true, force: true });
  }
});
