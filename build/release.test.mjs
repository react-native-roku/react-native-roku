import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { packageRoot } from "./index.mjs";
import {
  inspectPublicApi,
  inspectRelease,
  packArchive,
  packBlockers,
  readGitState,
  releaseDistTag,
  releaseDistTags,
  releaseLine,
  removeProvenance,
  verifyArchive,
  writeProvenance,
} from "./release.mjs";

const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json")));
const policy = JSON.parse(readFileSync(resolve(packageRoot, "config/release.json")));
const tag = `v${manifest.version}`;
const registry = JSON.parse(readFileSync(resolve(packageRoot, "compatibility/registry.json")));
const activeLine = registry.modules["react-native"].reactNativeVersion.split(".", 2).join(".");

function git(root, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=Release test", "-c", "user.email=release@example.invalid", ...args],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

/** A committed copy of the release inputs in a fresh git repository. */
function repository(version = manifest.version) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-release-"));
  for (const path of ["package.json", "compatibility", "config", "docs", "LICENSE", ".gitignore"])
    cpSync(resolve(packageRoot, path), resolve(root, path), { recursive: true });
  if (version !== manifest.version) {
    const copy = JSON.parse(readFileSync(resolve(root, "package.json")));
    copy.version = version;
    copy.publishConfig.tag = releaseDistTag(version, policy);
    writeFileSync(resolve(root, "package.json"), JSON.stringify(copy, null, 2));
  }
  writeFileSync(resolve(root, "CHANGELOG.md"), `# Changelog\n\n## [${version}]\n`);
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "Fixture");
  return root;
}

/** Stands in for `pnpm pack`: runs the prepack/postpack logic and writes a tarball. */
function fakePack({ root, out, env }) {
  writeProvenance(root, { mode: env.RNR_PACK_MODE });
  const staging = mkdtempSync(resolve(tmpdir(), "roku-pack-"));
  try {
    const packed = JSON.parse(readFileSync(resolve(root, "package.json")));
    const files = ["provenance.json"];
    const folder = resolve(staging, "package");
    mkdirSync(resolve(folder, "compatibility"), { recursive: true });
    const modules = { "react-native": registry.modules["react-native"] };
    writeFileSync(resolve(folder, "compatibility/registry.json"), JSON.stringify({ modules }));
    packed.exports = { ".": packed.exports["."] };
    writeFileSync(resolve(folder, "package.json"), JSON.stringify(packed));
    files.push(packed.exports["."].types.slice(2), packed.exports["."].default.slice(2));
    for (const file of files) {
      const destination = resolve(staging, "package", file);
      mkdirSync(dirname(destination), { recursive: true });
      if (existsSync(resolve(root, file))) cpSync(resolve(root, file), destination);
      else writeFileSync(destination, "export {};\n");
    }
    const result = spawnSync("tar", ["-czf", out, "-C", staging, "package"]);
    assert.equal(result.status, 0, String(result.stderr));
  } finally {
    removeProvenance(root);
    rmSync(staging, { recursive: true, force: true });
  }
}

test("release and snapshot packs refuse a dirty tree; releases also need the version tag", () => {
  const root = repository();
  try {
    assert.deepEqual(packBlockers(root, { mode: "snapshot" }), []);
    assert.ok(
      packBlockers(root, { mode: "release" }).some((value) => value.includes(`tagged ${tag}`)),
    );
    writeFileSync(resolve(root, "untracked.txt"), "local change\n");
    for (const mode of ["snapshot", "release"])
      assert.ok(
        packBlockers(root, { mode }).some(
          (value) => value.includes("clean working tree") && value.includes("untracked.txt"),
        ),
        mode,
      );
    // Ordinary packs, such as qualification lanes, record the state instead.
    assert.deepEqual(packBlockers(root, { mode: "development" }), []);
    assert.equal(writeProvenance(root).clean, false);
    removeProvenance(root);
    rmSync(resolve(root, "untracked.txt"));
    writeFileSync(resolve(root, "CHANGELOG.md"), "edited\n");
    assert.ok(
      packBlockers(root, { mode: "snapshot" }).some((value) => value.includes("CHANGELOG")),
    );
    git(root, "checkout", "--", "CHANGELOG.md");
    // Ignored outputs such as declarations and provenance keep the tree clean.
    mkdirSync(resolve(root, "dist/types"), { recursive: true });
    writeFileSync(resolve(root, "dist/types/index.d.ts"), "export {};\n");
    writeFileSync(resolve(root, "provenance.json"), "{}\n");
    assert.equal(readGitState(root).clean, true);
    git(root, "tag", tag);
    assert.deepEqual(packBlockers(root, { mode: "release" }), []);
    assert.throws(() => packBlockers(root, { mode: "publish" }), /pack mode/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("packs record source provenance and report the archive digest", () => {
  const root = repository();
  try {
    const head = git(root, "rev-parse", "HEAD");
    let calls = 0;
    const pack = (options) => {
      calls++;
      fakePack(options);
    };
    assert.throws(() => packArchive(root, { mode: "release", pack }), /tagged/);
    const snapshot = packArchive(root, { mode: "snapshot", pack });
    assert.deepEqual(snapshot.provenance, {
      schema: "react-native-roku-provenance/v1",
      name: manifest.name,
      version: manifest.version,
      mode: "snapshot",
      commit: head,
      tag: null,
      clean: true,
    });
    assert.ok(snapshot.archive.endsWith(`-snapshot-${head.slice(0, 12)}.tgz`));
    assert.equal(
      snapshot.sha256,
      createHash("sha256").update(readFileSync(snapshot.archive)).digest("hex"),
    );
    assert.equal(existsSync(resolve(root, "provenance.json")), false);
    assert.throws(() => packArchive(root, { mode: "snapshot", pack }), /already exists/);
    git(root, "tag", tag);
    const release = packArchive(root, { mode: "release", out: "out/release.tgz", pack });
    assert.equal(release.archive, resolve(root, "out/release.tgz"));
    assert.equal(release.provenance.mode, "release");
    assert.equal(release.provenance.tag, tag);
    writeFileSync(resolve(root, "README.md"), "uncommitted\n");
    assert.throws(() => packArchive(root, { mode: "snapshot", pack }), /clean working tree/);
    assert.equal(calls, 2, "a refused pack never runs pnpm pack");
    assert.throws(
      () => packArchive(root, { mode: "development", pack }),
      /Pack a release or a snapshot/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("archive verification rejects another commit, mode, dirty tree or missing declarations", () => {
  const root = repository();
  try {
    const head = git(root, "rev-parse", "HEAD");
    const archive = (name, mode, edit = () => {}) => {
      const out = resolve(root, ".local", name);
      mkdirSync(dirname(out), { recursive: true });
      fakePack({ root, out, env: { RNR_PACK_MODE: mode } });
      edit(out);
      return out;
    };
    const snapshot = archive("snapshot.tgz", "snapshot");
    assert.equal(
      verifyArchive(snapshot, { commit: head, mode: "snapshot" }).provenance.clean,
      true,
    );
    assert.throws(() => verifyArchive(snapshot, { commit: "0".repeat(40) }), /packed from/);
    assert.throws(() => verifyArchive(snapshot, { mode: "release" }), /snapshot mode/);
    assert.throws(() => verifyArchive(snapshot, { version: "9.9.9" }), /not 9\.9\.9/);
    writeFileSync(resolve(root, "local.txt"), "dirty\n");
    const dirty = archive("dirty.tgz", "development");
    assert.equal(verifyArchive(dirty, { mode: "development" }).provenance.clean, false);
    const forged = resolve(root, ".local/forged.tgz");
    const staging = mkdtempSync(resolve(tmpdir(), "roku-forged-"));
    try {
      spawnSync("tar", ["-xzf", dirty, "-C", staging]);
      const provenance = JSON.parse(readFileSync(resolve(staging, "package/provenance.json")));
      writeFileSync(
        resolve(staging, "package/provenance.json"),
        JSON.stringify({ ...provenance, mode: "snapshot" }),
      );
      const intl = resolve(staging, "package/src/services/vendor/intlEnglish");
      mkdirSync(intl, { recursive: true });
      writeFileSync(resolve(intl, "numberFormat.js"), "// fixture");
      for (const body of [null, "MIT License"]) {
        if (body) writeFileSync(resolve(intl, "LICENSE.md"), body);
        spawnSync("tar", ["-czf", forged, "-C", staging, "package"]);
        assert.throws(() => verifyArchive(forged), /FormatJS license/);
      }
      writeFileSync(
        resolve(intl, "LICENSE.md"),
        readFileSync(new URL("../src/services/vendor/intlEnglish/LICENSE.md", import.meta.url)),
      );
      rmSync(resolve(staging, "package/dist/types/index.d.ts"));
      rmSync(resolve(staging, "package", manifest.exports["."].default));
      mkdirSync(resolve(staging, "package/src/navigation"), { recursive: true });
      writeFileSync(resolve(staging, "package/src/navigation/RouterStore.ts"), "");
      spawnSync("tar", ["-czf", forged, "-C", staging, "package"]);
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
    assert.throws(() => verifyArchive(forged, { mode: "snapshot" }), /dirty working tree/);
    assert.throws(() => verifyArchive(forged, {}), /retired implementation/);
    assert.throws(() => verifyArchive(forged, {}), /missing runtime/);
    assert.throws(() => verifyArchive(forged, {}), /missing declarations .\/dist\/types\/index/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("prereleases publish under next and other versions under the policy tag", () => {
  assert.equal(policy.prereleaseDistTag, "next");
  assert.equal(releaseDistTag("0.3.0-alpha.0", policy), "next");
  assert.equal(releaseDistTag("0.3.0", policy), policy.distTag);
  assert.equal(manifest.publishConfig.tag, releaseDistTag(manifest.version, policy));
});

test("a version of a React Native line also belongs under the line's tag", () => {
  assert.equal(releaseLine("0.86.0-rc.1"), "0.86");
  assert.equal(releaseLine("0.86.3"), "0.86");
  assert.equal(releaseLine("1.0.0-rc.5"), null);
  assert.equal(releaseLine("0.860.1"), "0.860");
  assert.deepEqual(releaseDistTags("0.86.0-rc.1", policy), ["next"]);
  assert.deepEqual(releaseDistTags("0.86.0", { ...policy, distTag: "rn-0.86" }), ["rn-0.86"]);
  assert.deepEqual(releaseDistTags("0.88.0", { ...policy, distTag: "rn-0.88" }), ["rn-0.88"]);
  assert.deepEqual(releaseDistTags("0.86.0", { ...policy, distTag: "latest" }), [
    "latest",
    "rn-0.86",
  ]);
  assert.deepEqual(releaseDistTags("1.0.0-rc.5", policy), ["next"]);
  // npm refuses a dist-tag that is a version range, so the tag is never the bare line.
  assert.match(releaseDistTags("0.88.1", { ...policy, distTag: "latest" })[1], /^rn-/);
  assert.deepEqual(
    releaseDistTags(manifest.version, policy),
    manifest.version.includes("-") ? ["next"] : ["rn-0.88"],
  );
  assert.equal(manifest.publishConfig.tag, releaseDistTags(manifest.version, policy)[0]);
});

test("release readiness blocks unlicensed, untagged, dirty and mislabelled packages", () => {
  // A prerelease of the line the registry reviews, so the device evidence a
  // stable version needs (device-evidence.test.mjs) is not among the blockers.
  const reviewedLine = JSON.parse(readFileSync(resolve(packageRoot, "compatibility/registry.json")))
    .modules["react-native"].version.split(".", 2)
    .join(".");
  const version = `${reviewedLine}.0-next.0`,
    tag = `v${version}`;
  const root = repository(version);
  try {
    const head = git(root, "rev-parse", "HEAD");
    const ready = (options = {}) => inspectRelease(root, options);
    const untagged = ready();
    assert.equal(untagged.ready, false);
    assert.equal(untagged.publishPerformed, false);
    assert.equal(untagged.sourceCommit, head);
    assert.equal(untagged.distTag, releaseDistTag(version, policy));
    assert.deepEqual(untagged.additionalDistTags, []);
    assert.deepEqual(untagged.blockers, [`Release must use tag ${tag} at the source commit`]);
    git(root, "tag", tag);
    assert.equal(ready().ready, true);
    assert.equal(ready({ tag: "v0.0.1" }).ready, false);
    const repositoryName = policy.trustedPublisher.repository;
    assert.equal(ready({ workflowRepository: repositoryName }).ready, true);
    assert.equal(ready({ workflowRepository: "fork/example" }).ready, false);
    writeFileSync(resolve(root, "notes.txt"), "dirty\n");
    assert.ok(ready().blockers.includes("Release requires a clean source tree"));
    rmSync(resolve(root, "notes.txt"));

    const edit = (change) => {
      const value = JSON.parse(readFileSync(resolve(root, "package.json")));
      change(value);
      writeFileSync(resolve(root, "package.json"), JSON.stringify(value));
    };
    const git2 = { head, clean: true, changes: [], tags: [tag] };
    edit((value) => {
      value.publishConfig.tag = "latest";
    });
    assert.ok(
      inspectRelease(root, { git: git2 }).blockers.includes(
        `Release must use the ${releaseDistTag(version, policy)} npm dist-tag`,
      ),
    );
    edit((value) => {
      value.publishConfig.tag = releaseDistTag(version, policy);
      value.repository.url = "https://github.com/fork/example.git";
    });
    assert.ok(
      inspectRelease(root, { git: git2 }).blockers.some((value) =>
        value.includes("Package repository"),
      ),
    );
    edit((value) => {
      value.repository.url = manifest.repository.url;
      value.license = "UNLICENSED";
      value.private = true;
      value.exports["./unreviewed"] = "./src/unknown.ts";
    });
    const blocked = inspectRelease(root, { git: { head: null, clean: false, tags: [] } });
    assert.ok(blocked.blockers.some((value) => value.includes("license")));
    assert.ok(blocked.blockers.some((value) => value.includes("private")));
    assert.ok(blocked.blockers.includes("Release requires an existing source commit"));
    assert.ok(inspectPublicApi(root).failures.some((value) => value.includes("unreviewed")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a version below 1.0 must be for the React Native line the registry reviews", () => {
  const wrong = repository("0.9.0-next.0");
  try {
    const head = git(wrong, "rev-parse", "HEAD");
    const result = inspectRelease(wrong, {
      git: { head, clean: true, changes: [], tags: ["v0.9.0-next.0"] },
    });
    assert.ok(
      result.blockers.some(
        (value) =>
          value.includes("is for React Native 0.9") &&
          value.includes(`reviews React Native ${activeLine}`),
      ),
    );
  } finally {
    rmSync(wrong, { recursive: true, force: true });
  }
  // A stable version of the line needs device evidence, as 1.x versions did.
  const stableVersion = `${activeLine}.0`;
  const stable = repository(stableVersion);
  try {
    const head = git(stable, "rev-parse", "HEAD");
    const result = inspectRelease(stable, {
      git: { head, clean: true, changes: [], tags: [`v${stableVersion}`] },
    });
    assert.ok(result.blockers.some((value) => value.startsWith("Stable release requires")));
    assert.equal(result.distTag, `rn-${activeLine}`);
    assert.deepEqual(result.additionalDistTags, []);
  } finally {
    rmSync(stable, { recursive: true, force: true });
  }
});

test("the release command refuses to prepare from a dirty tree", () => {
  const root = repository();
  try {
    const run = (...args) =>
      spawnSync(process.execPath, [resolve(packageRoot, "scripts/release.mjs"), ...args], {
        cwd: root,
        encoding: "utf8",
      });
    const clean = run("--prepare");
    assert.equal(clean.status, 0, clean.stderr);
    assert.equal(JSON.parse(clean.stdout).ready, false);
    assert.equal(run("--check").status, 1);
    writeFileSync(resolve(root, "draft.txt"), "dirty\n");
    const dirty = run("--prepare");
    assert.equal(dirty.status, 1);
    assert.ok(JSON.parse(dirty.stdout).blockers.includes("Release requires a clean source tree"));
    const refused = run("--pack", "--snapshot");
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /clean working tree/);
    assert.notEqual(run("--publish").status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
