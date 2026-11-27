import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { acceptsVersion, toolchain } from "./environment.mjs";
/** What each class promises is described in docs/api-stability.md. */
export const stabilityClasses = Object.freeze(["stable", "experimental", "internal"]);
const audiences = ["application", "advanced-host", "build", "testing", "types", "metadata"];
/** Generated declaration path for a TypeScript source export, or null for other targets. */
export function declarationTarget(source) {
  const match = /^\.\/src\/(.+)\.tsx?$/.exec(source);
  return match ? `./dist/types/${match[1]}.d.ts` : null;
}
/** TypeScript sources export `types` first so compilers never read the source. */
function distributionFailure(name, target) {
  if (typeof target === "string")
    return declarationTarget(target)
      ? `Export ${name} must list its generated declarations as the types condition`
      : null;
  const expected = declarationTarget(target?.default ?? "");
  return expected && Object.keys(target).join() === "types,default" && target.types === expected
    ? null
    : `Export ${name} must map types to ${expected ?? "dist/types"} and default to its source`;
}
export function inspectPublicApi(root) {
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json"))),
    catalog = JSON.parse(readFileSync(resolve(root, "compatibility/public-api.json")));
  const failures = [];
  if (catalog.schema !== "react-native-roku-public-api/v2")
    failures.push("Use the react-native-roku-public-api/v2 export catalog");
  if (!catalog.policy || !existsSync(resolve(root, catalog.policy)))
    failures.push("Link the export catalog to its stability policy document");
  const stability = Object.fromEntries(stabilityClasses.map((name) => [name, 0]));
  for (const name of new Set([...Object.keys(manifest.exports), ...Object.keys(catalog.exports)])) {
    const entry = catalog.exports[name];
    if (!entry) failures.push(`Classify public export ${name}`);
    else if (!manifest.exports[name])
      failures.push(`Remove the classification of missing export ${name}`);
    else if (!stabilityClasses.includes(entry.stability))
      failures.push(`Classify public export ${name} as ${stabilityClasses.join(", ")}`);
    else if (
      !audiences.includes(entry.audience) ||
      !entry.contract ||
      !existsSync(resolve(root, entry.contract)) ||
      typeof entry.summary !== "string" ||
      !entry.summary.trim()
    )
      failures.push(`Document public export ${name}`);
    else {
      stability[entry.stability]++;
      const failure = distributionFailure(name, manifest.exports[name]);
      if (failure) failures.push(failure);
    }
  }
  // Installed and tested versions are exact. Peer ranges start at the tested
  // version so applications can take compatible patches without a new release.
  for (const group of ["dependencies", "devDependencies", "peerDependencies"])
    for (const [name, version] of Object.entries(manifest[group] ?? {})) {
      const expected =
        toolchain.packages[name] ??
        (name.startsWith("@roku-sdk/") ? toolchain.packages["@roku-sdk/runtime"] : null);
      if (!expected) continue;
      if (group !== "peerDependencies" && version !== expected)
        failures.push(`Upgrade coordinated cohort ${name}: expected ${expected}, found ${version}`);
      if (
        group === "peerDependencies" &&
        (![`~${expected}`, `^${expected}`].includes(version) || !acceptsVersion(version, expected))
      )
        failures.push(
          `Anchor peer range ${name} at the coordinated cohort: expected ~${expected} or ^${expected}, found ${version}`,
        );
    }
  for (const name of Object.keys(manifest.peerDependencies ?? {}))
    if (manifest.devDependencies?.[name] !== toolchain.packages[name])
      failures.push(`Test peer ${name} with the coordinated cohort version`);
  return {
    status: failures.length ? "failed" : "passed",
    exports: Object.keys(catalog.exports).length,
    stability,
    failures,
  };
}
export function inspectRelease(root, { git, tag, workflowRepository } = {}) {
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json"))),
    policy = JSON.parse(readFileSync(resolve(root, "config/release.json"))),
    api = inspectPublicApi(root),
    blockers = [...api.failures];
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version))
    blockers.push("Use an explicit semantic release version");
  if (manifest.private)
    blockers.push(
      "Package is private; publishing is disabled until an explicit public release decision",
    );
  if (manifest.license === "UNLICENSED" || !existsSync(resolve(root, "LICENSE")))
    blockers.push("Public license selection is pending; publishing is disabled");
  const repository = policy.trustedPublisher.repository;
  if (manifest.repository?.url !== `https://github.com/${repository}.git`)
    blockers.push("Package repository must match the configured npm trusted publisher");
  if (workflowRepository !== undefined && workflowRepository !== repository)
    blockers.push("Release workflow must run in the configured npm trusted publisher repository");
  if (policy.distTag && manifest.publishConfig?.tag !== policy.distTag)
    blockers.push(`Release must use the ${policy.distTag} npm dist-tag`);
  if (!readFileSync(resolve(root, "CHANGELOG.md"), "utf8").includes(`## [${manifest.version}]`))
    blockers.push(`Add changelog entry ${manifest.version}`);
  if (!git) {
    const run = (args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
    const head = run(["rev-parse", "HEAD"]),
      status = run(["status", "--porcelain"]),
      tags = run(["tag", "--points-at", "HEAD"]);
    git = {
      head: head.status === 0 ? head.stdout.trim() : null,
      clean: status.status === 0 && !status.stdout.trim(),
      tags: tags.status === 0 ? tags.stdout.trim().split("\n") : [],
    };
  }
  if (!git.head) blockers.push("Release requires an existing source commit");
  if (Number.parseInt(manifest.version, 10) >= 1 && policy.deviceRequiredForStable) {
    let device;
    try {
      device = JSON.parse(readFileSync(resolve(root, "release-evidence/device.json")));
    } catch {}
    if (
      policy.phase !== "qualified" ||
      device?.deviceQualified !== true ||
      device?.sourceCommit !== git.head ||
      !/^[a-f0-9]{64}$/.test(device?.artifactSha256 ?? "")
    )
      blockers.push(
        "Stable release requires explicit qualified policy and source/artifact-attested device evidence",
      );
  }
  if (!git.clean) blockers.push("Release requires a clean source tree");
  if (!git.tags.includes(`v${manifest.version}`) || (tag && tag !== `v${manifest.version}`))
    blockers.push(`Release must use tag v${manifest.version} at the source commit`);
  return {
    schema: "react-native-roku-release-readiness/v1",
    ready: !blockers.length,
    publishPerformed: false,
    version: manifest.version,
    license: manifest.license,
    phase: policy.phase,
    blockers,
    api,
    sourceCommit: git.head,
  };
}
