import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const repos = JSON.parse(readFileSync(new URL("sources.json", import.meta.url)));
const root = resolve("checkouts");
for (const [name, source] of Object.entries(repos)) {
  assert.match(name, /^[a-z0-9-]+$/);
  assert.match(source.commit, /^[a-f0-9]{40}$/);
  const url = "https://github.com/react-native-roku/" + name + ".git";
  const cwd = resolve(root, name);
  const git = (...args) =>
    execFileSync("git", ["-c", "credential.helper=", "-c", "core.hooksPath=/dev/null", ...args], {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_ALLOW_PROTOCOL: "https",
        GIT_TERMINAL_PROMPT: "0",
        GIT_LFS_SKIP_SMUDGE: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
      },
    }).trim();
  if (!existsSync(cwd)) {
    mkdirSync(cwd, { recursive: true });
    git("init", "-q");
    git("remote", "add", "origin", url);
  }
  assert.equal(git("remote", "get-url", "origin"), url);
  if (!git("branch", "--list", "--all") && !existsSync(resolve(cwd, ".git/index"))) {
    git(
      "fetch",
      "-q",
      "--filter=blob:none",
      "--no-tags",
      "--no-recurse-submodules",
      "--depth=1",
      "origin",
      source.commit,
    );
    assert.equal(git("rev-parse", "FETCH_HEAD^{tree}"), source.tree);
    if (!source.packages.some((p) => p.directory === ".")) {
      git(
        "sparse-checkout",
        "set",
        "--cone",
        ...source.packages.map((p) => p.directory),
        ...(name === "expo" ? ["templates/expo-template-bare-minimum"] : []),
      );
    }
    git("checkout", "-q", "--detach", source.commit);
  }
  assert.equal(git("rev-parse", "HEAD"), source.commit);
  assert.equal(git("rev-parse", "HEAD^{tree}"), source.tree);
  assert.equal(git("status", "--porcelain", "--untracked-files=all"), "");
  console.log(name, source.commit);
}
