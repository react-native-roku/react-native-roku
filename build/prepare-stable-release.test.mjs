import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { packageRoot } from "./index.mjs";
import { inspectRelease } from "./release.mjs";
import { prepareStableRelease } from "../scripts/prepare-stable-release.mjs";

const script = resolve(packageRoot, "scripts/prepare-stable-release.mjs");
const copied = [
  "package.json",
  "compatibility",
  "config",
  "docs",
  "LICENSE",
  ".gitignore",
  "CHANGELOG.md",
  "examples/hello-roku/package.template.json",
];
const template = "examples/hello-roku/package.template.json";
const registry = JSON.parse(readFileSync(resolve(packageRoot, "compatibility/registry.json")));
const reviewedLine = registry.modules["react-native"].reactNativeVersion.split(".", 2).join(".");
const lineVersion = `${reviewedLine}.0`;
const lineTag = `rn-${reviewedLine}`;

const installDocs = {
  "README.md": "npx --yes react-native-roku@next init my-roku-app\n",
  "docs/getting-started.md": "npm pack react-native-roku@next\n",
  "docs/upgrading.md": "Run `pnpm add react-native-roku@next`.\n",
};

function git(root, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=Release test", "-c", "user.email=release@example.invalid", ...args],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

/**
 * The copy as it was before any 1.x release was prepared: a 0.x version under
 * `next`, the experimental phase and no dated 1.x changelog heading. The tests
 * run the script from that state whatever the checkout itself has prepared.
 */
function unprepare(root) {
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  if (manifest.version !== "0.3.0-alpha.0") {
    manifest.version = "0.3.0-alpha.0";
    manifest.publishConfig = { ...manifest.publishConfig, tag: "next" };
    writeFileSync(resolve(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  }
  const starter = JSON.parse(readFileSync(resolve(root, template), "utf8"));
  starter.dependencies[manifest.name] = manifest.version;
  writeFileSync(resolve(root, template), `${JSON.stringify(starter, null, 2)}\n`);
  const policy = JSON.parse(readFileSync(resolve(root, "config/release.json"), "utf8"));
  if (policy.phase !== "experimental")
    writeFileSync(
      resolve(root, "config/release.json"),
      `${JSON.stringify({ ...policy, phase: "experimental" }, null, 2)}\n`,
    );
  const changelog = readFileSync(resolve(root, "CHANGELOG.md"), "utf8");
  writeFileSync(
    resolve(root, "CHANGELOG.md"),
    changelog.replace(/^## \[(?:[1-9]\d*|0)\.\d+\.\d+[^\]]*\] - \d{4}-\d{2}-\d{2}\n\n/gm, ""),
  );
}

/** A committed copy of the files the script edits, in a fresh git repository. */
function repository(edit) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-stable-"));
  for (const path of copied)
    cpSync(resolve(packageRoot, path), resolve(root, path), { recursive: true });
  for (const [path, content] of Object.entries(installDocs))
    writeFileSync(resolve(root, path), content);
  unprepare(root);
  edit?.(root);
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "Fixture");
  return root;
}

const read = (root, path) => readFileSync(resolve(root, path), "utf8");
const json = (root, path) => JSON.parse(read(root, path));
const today = "2026-12-01";

function withRepository(run, edit) {
  const root = repository(edit);
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("prepares every field of a stable release", () =>
  withRepository((root) => {
    const before = {
      manifest: json(root, "package.json"),
      policy: json(root, "config/release.json"),
      registry: read(root, "compatibility/registry.json"),
      api: read(root, "compatibility/public-api.json"),
      maintenance: read(root, "docs/maintenance.md"),
    };
    const result = prepareStableRelease(root, "1.0.0", { today });
    assert.equal(result.version, "1.0.0");
    assert.equal(result.previousVersion, before.manifest.version);
    assert.deepEqual(result.changed, [
      "package.json",
      "config/release.json",
      "CHANGELOG.md",
      template,
      "README.md",
      "docs/getting-started.md",
      "docs/upgrading.md",
    ]);
    // New apps from the starter template depend on the version being released.
    assert.equal(json(root, template).dependencies["react-native-roku"], "1.0.0");

    // package.json changes only the version and the publish tag.
    const manifest = json(root, "package.json");
    assert.equal(manifest.version, "1.0.0");
    assert.equal(manifest.publishConfig.tag, "latest");
    assert.deepEqual(
      { ...manifest, version: null, publishConfig: { ...manifest.publishConfig, tag: null } },
      {
        ...before.manifest,
        version: null,
        publishConfig: { ...before.manifest.publishConfig, tag: null },
      },
    );

    // The release policy is qualified and on latest; the rest is kept.
    const policy = json(root, "config/release.json");
    assert.equal(policy.phase, "qualified");
    assert.equal(policy.distTag, "latest");
    assert.equal(policy.prereleaseDistTag, before.policy.prereleaseDistTag);
    assert.deepEqual(
      { ...policy, phase: null, distTag: null },
      { ...before.policy, phase: null, distTag: null },
    );

    // The changelog is dated, with a fresh empty Unreleased above it.
    const changelog = read(root, "CHANGELOG.md");
    assert.match(changelog, /^# Changelog\n\n## Unreleased\n\n## \[1\.0\.0\] - 2026-12-01\n\n/);
    assert.equal(changelog.match(/^## Unreleased$/gm).length, 1);
    assert.equal(changelog.match(/^## \[1\.0\.0\]/gm).length, 1);

    // No install command names the next tag any more.
    for (const path of ["README.md", "docs/getting-started.md", "docs/upgrading.md"]) {
      assert.doesNotMatch(read(root, path), /react-native-roku@next/, path);
      assert.ok(result.installCommands[path] >= 1, path);
    }
    assert.match(read(root, "README.md"), /npx --yes react-native-roku init my-roku-app/);
    assert.match(read(root, "docs/getting-started.md"), /npm pack react-native-roku\s/);
    assert.match(read(root, "docs/upgrading.md"), /pnpm add react-native-roku`/);

    // Nothing else moved: no device qualification is invented.
    assert.equal(read(root, "compatibility/registry.json"), before.registry);
    assert.equal(read(root, "compatibility/public-api.json"), before.api);
    assert.equal(read(root, "docs/maintenance.md"), before.maintenance);
    assert.equal(
      git(root, "status", "--porcelain").split("\n").length,
      7,
      "exactly the seven edited files changed",
    );
  }));

test("release.mjs accepts the result except for the device evidence", () =>
  withRepository((root) => {
    prepareStableRelease(root, "1.0.0", { today });
    // The tree is dirty until the owner commits; that and the missing tag are
    // the ordinary steps after the script.
    assert.ok(inspectRelease(root).blockers.some((value) => value.includes("clean source tree")));
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Prepare 1.0.0");
    git(root, "tag", "v1.0.0");
    const result = inspectRelease(root);
    assert.deepEqual(result.blockers, [
      "Stable release requires explicit qualified policy and source/artifact-attested device evidence",
    ]);
    assert.equal(result.distTag, "latest");
    assert.equal(result.phase, "qualified");
    assert.deepEqual(result.api.failures, []);

    // With evidence for this commit and a different archive digest per release,
    // the same tree is ready.
    mkdirSync(resolve(root, "release-evidence"));
    writeFileSync(
      resolve(root, "release-evidence/device.json"),
      JSON.stringify({
        deviceQualified: true,
        sourceCommit: git(root, "rev-parse", "HEAD"),
        artifactSha256: "a".repeat(64),
      }),
    );
    assert.deepEqual(inspectRelease(root).blockers, []);
  }));

test("a later stable version only changes what that version needs", () =>
  withRepository((root) => {
    prepareStableRelease(root, "1.2.3", { today });
    const manifest = json(root, "package.json");
    assert.equal(manifest.version, "1.2.3");
    assert.match(read(root, "CHANGELOG.md"), /## Unreleased\n\n## \[1\.2\.3\] - 2026-12-01\n/);
  }));

test("refuses versions that are not a release or candidate of a supported line", () =>
  withRepository((root) => {
    for (const version of ["1.0", "v1.0.0", "1.0.0+build", "1.0.0-", "1.0.0-rc..1", "", "x"])
      assert.throws(() => prepareStableRelease(root, version), /not a release version/, version);
    assert.throws(() => prepareStableRelease(root, undefined), /not a release version/);
    // 0.<minor> versions are named for a React Native minor, and only the reviewed one is a line.
    for (const version of ["0.3.0", "0.9.9", "0.9.0-rc.1", "0.87.0-rc.1"])
      assert.throws(
        () => prepareStableRelease(root, version),
        {
          message: new RegExp(
            `is for React Native 0\\.\\d+, but compatibility/registry\\.json reviews React Native ${reviewedLine.replace(".", "\\.")}`,
          ),
        },
        version,
      );
    assert.equal(git(root, "status", "--porcelain"), "");
  }));

test("refuses a dirty tree, including an untracked file", () =>
  withRepository((root) => {
    writeFileSync(resolve(root, "notes.txt"), "scratch\n");
    assert.throws(
      () => prepareStableRelease(root, "1.0.0"),
      /uncommitted changes: \?\? notes\.txt/,
    );
    rmSync(resolve(root, "notes.txt"));
    writeFileSync(resolve(root, "README.md"), `${read(root, "README.md")}\nedit\n`);
    assert.throws(() => prepareStableRelease(root, "1.0.0"), /uncommitted changes: M README\.md/);
    git(root, "checkout", "--", "README.md");
    assert.equal(prepareStableRelease(root, "1.0.0", { today }).version, "1.0.0");
  }));

test("refuses to run twice", () =>
  withRepository((root) => {
    prepareStableRelease(root, "1.0.0", { today });
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Prepare 1.0.0");
    for (const version of ["1.0.0", "1.1.0"])
      assert.throws(() => prepareStableRelease(root, version), /looks prepared/, version);
    assert.equal(git(root, "status", "--porcelain"), "");
  }));

test("refuses the current or an older version", () =>
  withRepository(
    (root) => {
      assert.throws(() => prepareStableRelease(root, "1.2.0"), /already has version 1\.2\.0/);
      assert.throws(() => prepareStableRelease(root, "1.1.9"), /older than the current version/);
      assert.equal(prepareStableRelease(root, "1.3.0", { today }).previousVersion, "1.2.0");
    },
    (root) =>
      writeFileSync(
        resolve(root, "package.json"),
        read(root, "package.json").replace(/^(\s*"version": ")[^"]*/m, "$11.2.0"),
      ),
  ));

test("a changelog entry for the version also counts as already prepared", () =>
  withRepository(
    (root) => {
      assert.throws(() => prepareStableRelease(root, "1.0.0"), /CHANGELOG\.md already has/);
    },
    (root) =>
      writeFileSync(
        resolve(root, "CHANGELOG.md"),
        `${read(root, "CHANGELOG.md")}\n## [1.0.0] - 2026-01-01\n`,
      ),
  ));

test("writes nothing when a file is not in the expected state", () => {
  const cases = [
    [
      "README.md",
      (text) => text.replaceAll("react-native-roku@next", "react-native-roku"),
      /README\.md has no react-native-roku@next/,
    ],
    [
      "CHANGELOG.md",
      (text) => text.replace("## Unreleased", "## Next"),
      /no `## Unreleased` heading/,
    ],
    [
      "config/release.json",
      (text) => text.replace(/"distTag": "[^"]*",?/, ""),
      /exactly one distTag/,
    ],
    [
      "package.json",
      (text) => text.replace(/"tag": "next"/, '"registry": "x"'),
      /exactly one publishConfig\.tag/,
    ],
  ];
  for (const [file, change, message] of cases)
    withRepository(
      (root) => {
        assert.throws(() => prepareStableRelease(root, "1.0.0", { today }), message, file);
        assert.equal(git(root, "status", "--porcelain"), "", `${file} left the tree unchanged`);
      },
      (root) => writeFileSync(resolve(root, file), change(read(root, file))),
    );
});

test("the command line prints what changed and the next steps, or one error line", () =>
  withRepository((root) => {
    const run = (...args) =>
      spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
    const refused = run("1.0");
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^Error: .*not a release version/);
    assert.equal(run().status, 1);
    assert.match(run("--help").stdout, /Usage: pnpm release:stable <version>/);

    const done = run("1.0.0");
    assert.equal(done.status, 0, done.stderr);
    for (const text of [
      "Prepared 1.0.0",
      "package.json",
      "config/release.json",
      "phase qualified, distTag latest",
      "react-native-roku@next -> react-native-roku",
      "compatibility/registry.json",
      "pnpm release:device-evidence",
      "git tag v1.0.0",
      "pnpm release:check",
    ])
      assert.ok(done.stdout.includes(text), text);
    assert.ok(
      done.stdout.indexOf("git tag v1.0.0") < done.stdout.indexOf("pnpm release:device-evidence"),
    );
    assert.match(done.stdout, /## \[1\.0\.0\] - \d{4}-\d{2}-\d{2}/);

    const again = run("1.0.0");
    assert.equal(again.status, 1);
    assert.match(again.stderr, /uncommitted changes/);
  }));

test("a package.json script runs it", () => {
  const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json")));
  assert.equal(manifest.scripts["release:stable"], "node scripts/prepare-stable-release.mjs");
  assert.equal(dirname(script), resolve(packageRoot, "scripts"));
});

test("prepares a candidate under next and keeps the install commands", () =>
  withRepository((root) => {
    const before = { readme: read(root, "README.md") };
    const result = prepareStableRelease(root, "1.0.0-rc.1", { today });
    assert.equal(result.distTag, "next");
    assert.deepEqual(result.changed.sort(), [
      "CHANGELOG.md",
      "config/release.json",
      template,
      "package.json",
    ]);
    assert.equal(json(root, template).dependencies["react-native-roku"], "1.0.0-rc.1");
    const manifest = json(root, "package.json");
    assert.equal(manifest.version, "1.0.0-rc.1");
    assert.equal(manifest.publishConfig.tag, "next");
    const policy = json(root, "config/release.json");
    assert.equal(policy.phase, "qualified");
    assert.notEqual(policy.distTag, "latest");
    assert.match(
      read(root, "CHANGELOG.md"),
      /## Unreleased\n\n## \[1\.0\.0-rc\.1\] - 2026-12-01\n/,
    );
    assert.equal(read(root, "README.md"), before.readme);
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Prepare 1.0.0-rc.1");
    git(root, "tag", "v1.0.0-rc.1");
    const readiness = inspectRelease(root);
    assert.equal(readiness.distTag, "next");
    assert.deepEqual(readiness.blockers, [
      "Stable release requires explicit qualified policy and source/artifact-attested device evidence",
    ]);
  }));

test("promotes a prepared candidate to its release", () =>
  withRepository((root) => {
    prepareStableRelease(root, "1.0.0-rc.1", { today });
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Prepare 1.0.0-rc.1");
    const result = prepareStableRelease(root, "1.0.0", { today: "2026-12-08" });
    assert.equal(result.previousVersion, "1.0.0-rc.1");
    assert.equal(result.distTag, "latest");
    const manifest = json(root, "package.json");
    assert.equal(manifest.version, "1.0.0");
    assert.equal(manifest.publishConfig.tag, "latest");
    assert.equal(json(root, "config/release.json").distTag, "latest");
    assert.match(
      read(root, "CHANGELOG.md"),
      /## Unreleased\n\n## \[1\.0\.0\] - 2026-12-08\n\n## \[1\.0\.0-rc\.1\] - 2026-12-01\n/,
    );
    assert.ok(!read(root, "README.md").includes("react-native-roku@next"));
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Prepare 1.0.0");
    // A released version is not promoted again.
    assert.throws(() => prepareStableRelease(root, "1.0.1"), /looks prepared/);
  }));

test("a later candidate may follow an earlier one; an older one may not", () =>
  withRepository((root) => {
    prepareStableRelease(root, "1.0.0-rc.1", { today });
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Prepare 1.0.0-rc.1");
    for (const version of ["1.0.0-beta.9", "1.0.0-rc.0"])
      assert.throws(() => prepareStableRelease(root, version), /older than the current/, version);
    assert.throws(() => prepareStableRelease(root, "1.0.0-rc.1"), /looks prepared/);
    assert.throws(() => prepareStableRelease(root, "1.1.0-rc.1"), /looks prepared/);
    assert.equal(prepareStableRelease(root, "1.0.0-rc.2", { today }).version, "1.0.0-rc.2");
  }));

test("prepares a candidate of the React Native line under next and names the line's tag", () =>
  withRepository((root) => {
    const first = `${lineVersion}-rc.1`;
    const second = `${lineVersion}-rc.2`;
    const result = prepareStableRelease(root, first, { today });
    assert.equal(result.distTag, "next");
    assert.deepEqual(result.additionalDistTags, [lineTag]);
    assert.equal(json(root, "package.json").version, first);
    assert.equal(json(root, "package.json").publishConfig.tag, "next");
    assert.equal(json(root, template).dependencies["react-native-roku"], first);
    assert.ok(read(root, "CHANGELOG.md").includes(`## [${first}] - ${today}`));
    git(root, "add", "-A");
    git(root, "commit", "-qm", `Prepare ${first}`);
    // The next candidate and the release of the same line follow it.
    assert.equal(prepareStableRelease(root, second, { today }).version, second);
  }));

test("preparing a stable RN line changes the recommended tag only with --latest", () => {
  for (const latest of [false, true])
    withRepository((root) => {
      const result = prepareStableRelease(root, lineVersion, { today, latest });
      const tag = latest ? "latest" : lineTag;
      assert.equal(result.distTag, tag);
      assert.equal(json(root, "config/release.json").distTag, tag);
      assert.equal(json(root, "package.json").publishConfig.tag, tag);
      assert.ok(
        read(root, "README.md").includes(
          latest ? "react-native-roku" : `react-native-roku@${lineTag}`,
        ),
      );
    });
});

test("stable patches keep existing install commands for the reviewed RN line", () => {
  for (const latest of [false, true]) {
    withRepository((root) => {
      const guide = "docs/getting-started.md";
      const command = `npx --yes react-native-roku@${lineTag} init app\n`;
      const upgrade = "docs/upgrading.md";
      writeFileSync(resolve(root, guide), command);
      writeFileSync(resolve(root, upgrade), `pnpm add react-native-roku@${lineTag}\n`);
      git(root, "add", "-A");
      git(root, "commit", "-qm", "Document the supported line");
      const result = prepareStableRelease(root, lineVersion, { today, latest });
      assert.equal(read(root, guide), command);
      assert.equal(result.installCommands[guide], 0);
      assert.equal(result.installCommands[upgrade], 0);
      assert.equal(result.installCommands["README.md"], 1);
    });
  }
});

test("mentioning the line or installing another line cannot satisfy a missing command", () =>
  withRepository((root) => {
    const guide = "docs/getting-started.md";
    writeFileSync(
      resolve(root, guide),
      `Use react-native-roku@${lineTag}.\nnpm pack react-native-roku@${lineTag}0\n`,
    );
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Document a different line");
    assert.throws(
      () => prepareStableRelease(root, lineVersion, { today }),
      /no react-native-roku@next/,
    );
    assert.equal(git(root, "status", "--porcelain"), "");
  }));
