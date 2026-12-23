import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const entry =
  /(\n {2}react-native-roku@file:\.\.\/runtime\.tgz:\n {4}resolution: \{integrity: )sha512-[^,\r\n]+(, tarball: file:\.\.\/runtime\.tgz\}\n {4}version: )[^\r\n]+/g;

// The nightly comparison can cross the React dependency change in 0.88.2.
// Only the renderer tarball varies within each frozen dependency graph.
export function fixtureLock(archivePath) {
  return pinRuntimeArchive(undefined, archivePath);
}

export function pinRuntimeArchive(lock, archivePath) {
  const bytes = readFileSync(archivePath);
  const {
    name,
    version,
    dependencies = {},
  } = JSON.parse(
    execFileSync("tar", ["-xOzf", archivePath, "package/package.json"], { encoding: "utf8" }),
  );
  if (name !== "react-native-roku") throw Error("Expected a react-native-roku archive");
  const alias = dependencies["rnr-renderer-react"];
  const fixture = alias ? "renderer-alias/pnpm-lock.yaml" : "../consumers/pnpm-lock.yaml";
  lock ??= readFileSync(join(import.meta.dirname, fixture), "utf8");
  if ([...lock.matchAll(entry)].length !== 1)
    throw Error("Expected one renderer tarball in the lock");
  const snapshot = lock
    .split("\nsnapshots:\n")[1]
    ?.split("\n  react-native-roku@file:../runtime.tgz")[1]
    ?.split(/\n  \S/)[0];
  for (const key of Object.keys(dependencies)) {
    if (!snapshot?.includes("\n      " + (key.startsWith("@") ? "'" + key + "'" : key) + ": "))
      throw Error("Refresh " + fixture + " for renderer dependency " + key);
  }
  // Older releases still need this dependency. Keep its frozen resolution
  // available without installing the removed adapter's dependency on 0.88.4.
  if (snapshot && !Object.hasOwn(dependencies, "@noble/ciphers"))
    lock = lock.replace(snapshot, snapshot.replace("\n      '@noble/ciphers': 1.3.0", ""));
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  return lock.replace(entry, (_, head, tail) => `${head}${integrity}${tail}${version}`);
}
