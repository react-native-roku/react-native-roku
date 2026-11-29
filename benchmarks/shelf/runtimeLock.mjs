import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const entry =
  /(\n {2}react-native-roku@file:\.\.\/runtime\.tgz:\n {4}resolution: \{integrity: )sha512-[^,\r\n]+(, tarball: file:\.\.\/runtime\.tgz\}\n {4}version: )[^\r\n]+/g;

/**
 * A fixture's pnpm lockfile with its one `file:../runtime.tgz` entry pinned to
 * the archive at `archivePath`: its sha512 integrity and its package version,
 * so `pnpm install --frozen-lockfile` accepts any version of the renderer.
 */
export function pinRuntimeArchive(lock, archivePath) {
  if ([...lock.matchAll(entry)].length !== 1)
    throw Error("Expected one renderer tarball in the lock");
  const bytes = readFileSync(archivePath);
  const { version } = JSON.parse(
    execFileSync("tar", ["-xOzf", archivePath, "package/package.json"], { encoding: "utf8" }),
  );
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  return lock.replace(entry, (_, head, tail) => `${head}${integrity}${tail}${version}`);
}
