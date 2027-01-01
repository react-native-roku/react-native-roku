import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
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
  // Development and renderer dependencies stay on the tested cohort.
  if (manifest.dependencies?.react !== toolchain.packages.react || manifest.peerDependencies?.react)
    failures.push("Keep the renderer's React pinned as a dependency without a React peer");
  for (const group of ["dependencies", "devDependencies", "peerDependencies"])
    for (const [name, version] of Object.entries(manifest[group] ?? {})) {
      const expected =
        toolchain.packages[name] ??
        (name.startsWith("@roku-sdk/") ? toolchain.packages["@roku-sdk/runtime"] : null);
      if (!expected) continue;
      if (group !== "peerDependencies" && version !== expected)
        failures.push(`Upgrade coordinated cohort ${name}: expected ${expected}, found ${version}`);
      if (group !== "peerDependencies") continue;
      const ranges = [`~${expected}`, `^${expected}`];
      if (!ranges.includes(version) || !acceptsVersion(version, expected))
        failures.push(
          `Anchor peer range ${name} at the coordinated cohort: expected ${ranges.join(" or ")}, found ${version}`,
        );
      if (manifest.devDependencies?.[name] !== expected)
        failures.push(`Test peer ${name} with the coordinated cohort version ${expected}`);
    }
  return {
    status: failures.length ? "failed" : "passed",
    exports: Object.keys(catalog.exports).length,
    stability,
    failures,
  };
}
/**
 * Where the device evidence for a stable release lives. The file names the
 * commit it was written for, so it cannot be committed; `release-evidence/` is
 * ignored by git and written by scripts/write-device-evidence.mjs.
 */
export const deviceEvidencePath = "release-evidence/device.json";

/** True when `device` is qualified device evidence for the commit `head`. */
export function deviceEvidenceAccepted(evidence, head, version = evidence?.version) {
  const digest = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  const text = (value) => typeof value === "string" && value.trim().length > 0;
  const { smoke, journeys, clipping } = evidence?.receipts ?? {};
  return (
    evidence?.schema === "react-native-roku-device-evidence/v1" &&
    evidence.deviceQualified === true &&
    text(version) &&
    evidence.version === version &&
    typeof head === "string" &&
    /^[a-f0-9]{40}$/.test(head) &&
    evidence.sourceCommit === head &&
    digest(evidence.artifactSha256) &&
    text(evidence.device?.model) &&
    text(evidence.device?.firmware) &&
    text(evidence.recordedAt) &&
    Number.isFinite(Date.parse(evidence.recordedAt)) &&
    digest(smoke?.receiptSha256) &&
    digest(smoke?.zipSha256) &&
    Array.isArray(journeys) &&
    journeys.length > 0 &&
    journeys.every(
      (j) =>
        digest(j?.resultSha256) &&
        digest(j?.zipSha256) &&
        ["summary.json", "direction-score.json"].includes(j.result),
    ) &&
    digest(clipping?.receiptSha256) &&
    digest(clipping?.fixtureSha256) &&
    Number.isSafeInteger(clipping.frames) &&
    clipping.frames > 0
  );
}

/** Match the reviewed evidence to the separately checked physical clipping measurements. */
export function matchesClipping(evidence, receipt) {
  const clipping = evidence?.receipts?.clipping;
  return (
    !!clipping &&
    receipt?.archiveSha256 === evidence.artifactSha256 &&
    receipt.model === evidence.device.model &&
    receipt.firmware === evidence.device.firmware &&
    receipt.fixtureSha256 === clipping.fixtureSha256 &&
    receipt.frames?.length === clipping.frames &&
    clipping.measurementsSha256 ===
      createHash("sha256").update(JSON.stringify(receipt)).digest("hex")
  );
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
  const distTag = releaseDistTag(manifest.version, policy),
    line = releaseLine(manifest.version);
  if (manifest.publishConfig?.tag !== distTag)
    blockers.push(`Release must use the ${distTag} npm dist-tag`);
  if (line) {
    const reviewed = reviewedReactNativeLine(root);
    if (line !== reviewed)
      blockers.push(
        `Version ${manifest.version} is for React Native ${line}, but compatibility/registry.json reviews React Native ${reviewed ?? "none"}`,
      );
    else if (!existsSync(resolve(root, `compatibility/react-native/${line}/status.json`)))
      blockers.push(`Add the status ledger compatibility/react-native/${line}/status.json`);
  }
  if (!readFileSync(resolve(root, "CHANGELOG.md"), "utf8").includes(`## [${manifest.version}]`))
    blockers.push(`Add changelog entry ${manifest.version}`);
  git ??= readGitState(root);
  if (!git.head) blockers.push("Release requires an existing source commit");
  if (requiresDeviceEvidence(manifest.version) && policy.deviceRequiredForStable) {
    let device;
    try {
      device = JSON.parse(readFileSync(resolve(root, deviceEvidencePath)));
    } catch {}
    if (policy.phase !== "qualified" || !deviceEvidenceAccepted(device, git.head, manifest.version))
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
    distTag,
    // `distTag` is what `npm stage publish --tag` gets; the rest are added by the owner afterwards.
    additionalDistTags: releaseDistTags(manifest.version, policy).slice(1),
    license: manifest.license,
    phase: policy.phase,
    blockers,
    api,
    sourceCommit: git.head,
  };
}

/** Commit, cleanliness and tags of the working tree at `root`. */
export function readGitState(root) {
  const run = (args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const head = run(["rev-parse", "HEAD"]),
    status = run(["status", "--porcelain", "--untracked-files=all"]),
    tags = run(["tag", "--points-at", "HEAD"]);
  const changes = status.status === 0 ? status.stdout.split("\n").filter(Boolean) : null;
  return {
    head: head.status === 0 ? head.stdout.trim() : null,
    clean: changes?.length === 0,
    changes: changes ?? ["(git status failed)"],
    tags: tags.status === 0 ? tags.stdout.split("\n").filter(Boolean) : [],
  };
}

/** Prereleases such as 0.86.0-rc.1 publish under `next`; others use the policy tag. */
export function releaseDistTag(version, policy) {
  return version.includes("-") ? policy.prereleaseDistTag : policy.distTag;
}

/**
 * The React Native line a version belongs to: `0.86` for any 0.86.x version, so a
 * version is named for the React Native minor it supports (docs/versioning.md).
 * Versions from 1.0 are not part of a line and give null.
 */
export function releaseLine(version) {
  return /^(0\.\d+)\.\d+(?:-|$)/.exec(version)?.[1] ?? null;
}

/** The React Native minor that `compatibility/registry.json` reviews, such as `0.86`. */
export function reviewedReactNativeLine(root) {
  const registry = JSON.parse(readFileSync(resolve(root, "compatibility/registry.json"), "utf8"));
  const core = registry.modules?.["react-native"];
  return /^(\d+\.\d+)\./.exec(core?.reactNativeVersion ?? core?.version ?? "")?.[1] ?? null;
}

/**
 * Every npm dist-tag the version belongs under: the tag npm publishes with
 * (`releaseDistTag`) and, for a stable version of a React Native line, the tag of that
 * line (`rn-0.86`; npm rejects a tag that parses as a version range, so not `0.86`).
 * Only the first is set when staging; the others are added with `npm dist-tag add`
 * once the staged version is approved.
 */
export function releaseDistTags(version, policy) {
  const line = releaseLine(version);
  const primary = releaseDistTag(version, policy);
  return !version.includes("-") && line && primary !== `rn-${line}`
    ? [primary, `rn-${line}`]
    : [primary];
}

/** A stable version, or any version from 1.0, needs device evidence; a prerelease of a line does not. */
export function requiresDeviceEvidence(version) {
  return !version.includes("-") || Number.parseInt(version, 10) >= 1;
}

/**
 * Pack modes. `release` and `snapshot` refuse a dirty tree; `release` also
 * needs HEAD tagged v<version>. `development` is any other `pnpm pack`, such
 * as a qualification lane, and records the tree state without refusing.
 */
export const packModes = Object.freeze(["development", "snapshot", "release"]);

export function packBlockers(root, { git = readGitState(root), mode = "development" } = {}) {
  if (!packModes.includes(mode)) throw Error(`Choose a pack mode: ${packModes.join(", ")}`);
  const { version } = JSON.parse(readFileSync(resolve(root, "package.json")));
  const blockers = [];
  if (mode === "development") return blockers;
  if (!git.head) blockers.push(`A ${mode} pack needs a git commit`);
  if (!git.clean)
    blockers.push(
      `A ${mode} pack needs a clean working tree; commit or remove: ${git.changes
        .slice(0, 10)
        .map((line) => line.trim())
        .join(", ")}`,
    );
  if (mode === "release" && !git.tags.includes(`v${version}`))
    blockers.push(
      `A release pack needs HEAD tagged v${version}; use --snapshot for a local alpha snapshot`,
    );
  return blockers;
}

/** Source provenance written into every packed archive as provenance.json. */
export function sourceProvenance(root, { git = readGitState(root), mode = "development" } = {}) {
  const { name, version } = JSON.parse(readFileSync(resolve(root, "package.json")));
  return {
    schema: "react-native-roku-provenance/v1",
    name,
    version,
    mode,
    commit: git.head,
    tag: git.tags.includes(`v${version}`) ? `v${version}` : null,
    clean: git.clean,
  };
}

/** prepack: refuse a blocked release/snapshot, then record provenance. */
export function writeProvenance(root, { git = readGitState(root), mode = "development" } = {}) {
  const blockers = packBlockers(root, { git, mode });
  if (blockers.length) throw Error(blockers.join("\n"));
  const provenance = sourceProvenance(root, { git, mode });
  writeFileSync(resolve(root, "provenance.json"), JSON.stringify(provenance, null, 2) + "\n");
  return provenance;
}

export function removeProvenance(root) {
  rmSync(resolve(root, "provenance.json"), { force: true });
}

export function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * Check a packed archive's embedded provenance against the expected source and
 * that every declaration named by the export map was packed.
 */
export function verifyArchive(archive, { commit, mode, version } = {}) {
  const tar = (args) => {
    const result = spawnSync("tar", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (result.status !== 0) throw Error(`Cannot read ${archive}: ${result.stderr}`);
    return result.stdout;
  };
  const listing = new Set(tar(["-tzf", archive]).split("\n").filter(Boolean));
  const license = "src/services/vendor/intlEnglish/LICENSE.md";
  if (
    [...listing].some(
      (entry) =>
        entry.startsWith("package/src/services/vendor/intlEnglish/") && entry.endsWith(".js"),
    )
  ) {
    const file = "package/" + license;
    if (
      !listing.has(file) ||
      tar(["-xzOf", archive, file]) !==
        readFileSync(new URL("../" + license, import.meta.url), "utf8")
    )
      throw Error("Missing or incorrect FormatJS license in " + archive);
  }
  const read = (path) => {
    if (!listing.has(`package/${path}`)) throw Error(`${archive} does not contain ${path}`);
    return JSON.parse(tar(["-xzOf", archive, `package/${path}`]));
  };
  const manifest = read("package.json"),
    provenance = read("provenance.json"),
    failures = [];
  if (provenance.schema !== "react-native-roku-provenance/v1")
    failures.push("Unknown provenance schema");
  if (provenance.name !== manifest.name || provenance.version !== manifest.version)
    failures.push("Provenance names a different package or version");
  if (version !== undefined && manifest.version !== version)
    failures.push(`Archive version ${manifest.version} is not ${version}`);
  if (commit !== undefined && provenance.commit !== commit)
    failures.push(`Archive was packed from ${provenance.commit}, not ${commit}`);
  if (mode !== undefined && provenance.mode !== mode)
    failures.push(`Archive was packed in ${provenance.mode} mode, not ${mode}`);
  if (mode !== undefined && mode !== "development" && provenance.clean !== true)
    failures.push("Archive was packed from a dirty working tree");
  if (mode === "release" && provenance.tag !== `v${manifest.version}`)
    failures.push(`Archive was not packed at tag v${manifest.version}`);
  const registry = read("compatibility/registry.json");
  if (Object.keys(registry.modules).join() !== "react-native")
    failures.push("Archive must register React Native alone");
  for (const [name, target] of Object.entries(manifest.exports ?? {})) {
    const runtime = typeof target === "string" ? target : target.default;
    if (!runtime || !listing.has("package/" + runtime.slice(2)))
      failures.push("Archive is missing runtime " + name);
    if (typeof target === "object" && !listing.has(`package/${target.types.slice(2)}`))
      failures.push(`Archive is missing declarations ${target.types}`);
  }
  for (const path of listing)
    if (
      /^package\/(?:legacy\/|scripts\/lab\/spatialNavigation|build\/(?:labSpatialNavigation|fontRequests)\.)/.test(
        path,
      ) ||
      /^package\/src\/(?:compatibility\/legacy|navigation\/RouterStore|interop\/nativewind|media\/reactNativeVideo|animation\/(?:reanimated|worklets)\.|builtInModules\/)/.test(
        path,
      )
    )
      failures.push("Archive includes retired implementation " + path);
  if (failures.length) throw Error(failures.join("\n"));
  return { archive, sha256: sha256File(archive), provenance };
}

function pnpmPack({ root, out, env }) {
  const result = spawnSync("pnpm", ["pack", "--out", out], { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`pnpm pack exited with ${result.status}`);
}

/**
 * Pack a release (clean tree, HEAD tagged v<version>) or a local snapshot
 * (clean tree). The prepack hook repeats the same checks and writes
 * provenance.json; this verifies the result and returns its SHA-256.
 */
export function packArchive(root, { mode = "release", out, pack = pnpmPack } = {}) {
  if (mode !== "release" && mode !== "snapshot") throw Error("Pack a release or a snapshot");
  const git = readGitState(root);
  const blockers = packBlockers(root, { git, mode });
  if (blockers.length) throw Error(blockers.join("\n"));
  const { version } = JSON.parse(readFileSync(resolve(root, "package.json")));
  const suffix = mode === "snapshot" ? `-snapshot-${git.head.slice(0, 12)}` : "";
  const archive = resolve(root, out ?? `.local/release/react-native-roku-${version}${suffix}.tgz`);
  if (existsSync(archive)) throw Error(`Choose a new archive path; ${archive} already exists`);
  mkdirSync(dirname(archive), { recursive: true });
  pack({ root, out: archive, env: { ...process.env, RNR_PACK_MODE: mode } });
  const after = readGitState(root);
  // The archive itself may be written inside the checkout.
  const changes = after.changes.filter((line) => resolve(root, line.slice(3)) !== archive);
  if (changes.length || after.head !== git.head)
    throw Error(`Packing changed the working tree: ${changes.slice(0, 10).join(", ")}`);
  return verifyArchive(archive, { commit: git.head, mode, version });
}
