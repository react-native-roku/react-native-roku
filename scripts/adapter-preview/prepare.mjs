import { execFileSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const sources = JSON.parse(readFileSync(new URL("sources.json", import.meta.url)));
const registry = "--registry=https://registry.npmjs.org";
for (const { packages } of Object.values(sources)) {
  for (const { name, version } of packages) {
    const target = resolve("metadata", name, "package.json");
    mkdirSync(dirname(target), { recursive: true });
    if (!existsSync(target)) {
      const spec = name + "@" + version;
      const upstream = JSON.parse(
        execFileSync(
          "npm",
          [
            "view",
            spec,
            "name",
            "version",
            "dependencies",
            "devDependencies",
            "optionalDependencies",
            "peerDependencies",
            registry,
            "--json",
          ],
          { encoding: "utf8" },
        ),
      );
      assert.equal(upstream.name, name);
      assert.equal(upstream.version, version);
      writeFileSync(target, JSON.stringify(upstream));
    }
  }
}
const cwd = resolve("renderer");
const commit = "bf495b5ee8d1de7d914667120729ad63efe8990c";
const git = (...args) =>
  execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "credential.helper=", ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_ALLOW_PROTOCOL: "https",
      GIT_TERMINAL_PROMPT: "0",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  }).trim();
mkdirSync(cwd, { recursive: true });
if (!existsSync(resolve(cwd, ".git/index"))) {
  git("init", "-q");
  git(
    "fetch",
    "--depth=1",
    "--no-tags",
    "--no-recurse-submodules",
    "https://github.com/react-native-roku/react-native-roku.git",
    commit,
  );
  git("checkout", "--detach", commit);
}
assert.equal(git("rev-parse", "HEAD"), commit);
assert.equal(git("status", "--porcelain"), "");
const archive = resolve("artifacts/renderer.tgz");
mkdirSync(dirname(archive), { recursive: true });
const pnpm = (...args) => execFileSync("pnpm", args, { cwd, stdio: "inherit" });
pnpm("install", "--frozen-lockfile", "--ignore-scripts", registry);
pnpm("pack", "--out", archive);
execFileSync(
  process.execPath,
  ["scripts/release.mjs", "--verify-archive=" + archive, "--mode=development"],
  { cwd, stdio: "inherit" },
);
