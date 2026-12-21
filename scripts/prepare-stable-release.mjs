// Prepare the working tree for a stable release, or a release candidate of one, in
// one step.
//
//   pnpm release:stable 0.86.0-rc.1  # a candidate of a React Native line: publishes under next
//   pnpm release:stable 0.86.0       # the release, or the promotion of its candidate
//
// For a version of the React Native line that compatibility/registry.json reviews
// (0.86.x), or from 1.0.0, this edits package.json, config/release.json,
// CHANGELOG.md and the starter template's dependency
// (examples/hello-roku/package.template.json); a version without a prerelease
// suffix also edits README.md,
// docs/getting-started.md and docs/upgrading.md. It writes nothing until every edit has been checked, and it
// never commits, tags, pushes or publishes. Device evidence is not written here;
// see docs/maintenance.md#versions-and-releases.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { RokuUserError } from "../build/errors.mjs";
import {
  readGitState,
  releaseDistTags,
  releaseLine,
  reviewedReactNativeLine,
} from "../build/release.mjs";

const usage = `Usage: pnpm release:stable <version> [--latest]

  <version>   0.<React Native minor>.PATCH of the line compatibility/registry.json reviews,
              such as 0.86.0, or 1.0.0 or later, or a prerelease of one such as 0.86.0-rc.1

Sets the version, dates the changelog and prepares the policy locally. A stable
RN line defaults to its rn-0.<minor> tag. Pass --latest when the owner
designates this line as recommended. A prerelease uses next. Run this from a clean checkout. It does
not write device evidence, commit or tag.`;

/** Docs whose install commands name the `next` tag until a stable version exists. */
const installDocs = ["README.md", "docs/getting-started.md", "docs/upgrading.md"];

const fail = (message) => {
  throw new RokuUserError(message);
};

/** Semantic version precedence of two prerelease suffixes ("" is a release, which is higher). */
function comparePrerelease(a, b) {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const left = a.split("."),
    right = b.split(".");
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    if (left[index] === undefined) return -1;
    if (right[index] === undefined) return 1;
    const x = left[index],
      y = right[index];
    if (x === y) continue;
    const numeric = /^\d+$/;
    if (numeric.test(x) && numeric.test(y)) return Number(x) - Number(y);
    if (numeric.test(x)) return -1;
    if (numeric.test(y)) return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}
const suffix = (version) => version.split("-").slice(1).join("-");

/** [major, minor, patch] of a version, ignoring a prerelease suffix. */
const core = (version) => version.split("-")[0].split(".").map(Number);

function compareCore(a, b) {
  for (let index = 0; index < 3; index++) if (a[index] !== b[index]) return a[index] - b[index];
  return 0;
}

/** Replace exactly one match of `pattern` in `text`, or fail naming `where`. */
function replaceOnce(text, pattern, replacement, where) {
  const matches = text.match(new RegExp(pattern.source, pattern.flags.replace("g", "") + "g"));
  if (matches?.length !== 1) fail(`Expected exactly one ${where}; found ${matches?.length ?? 0}`);
  return text.replace(pattern, replacement);
}

/** Today's date as YYYY-MM-DD in local time. */
function localDate(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Check every precondition, compute the new contents in memory and write them.
 * Returns what changed. Throws a RokuUserError (and writes nothing) when the
 * version, the working tree or the files are not in the expected state.
 */
export function prepareStableRelease(
  root,
  version,
  { git = readGitState(root), today, latest = false } = {},
) {
  if (
    typeof version !== "string" ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?$/.test(version)
  )
    fail(
      `"${version ?? ""}" is not a release version. Use MAJOR.MINOR.PATCH, for example 0.86.0, or a candidate of it such as 0.86.0-rc.1.`,
    );
  const prerelease = version.includes("-");
  const rnLine = releaseLine(version);
  if (rnLine) {
    // Versions below 1.0 are named for the React Native minor they support.
    const reviewed = reviewedReactNativeLine(root);
    if (rnLine !== reviewed)
      fail(
        `${version} is for React Native ${rnLine}, but compatibility/registry.json reviews React Native ${reviewed ?? "none"}. Use a ${reviewed ?? "0.<minor>"}.x version, or 1.0.0 or later.`,
      );
  } else if (core(version)[0] < 1)
    fail(
      `${version} is not a version of a React Native line (0.<minor>.<patch>) or 1.0.0 or later.`,
    );
  if (!git.head) fail("Run this inside a git checkout with at least one commit.");
  if (!git.clean)
    fail(
      `The working tree has uncommitted changes: ${git.changes
        .slice(0, 10)
        .map((line) => line.trim())
        .join(", ")}. Commit or remove them first.`,
    );

  const path = (name) => resolve(root, name);
  const read = (name) => {
    if (!existsSync(path(name))) fail(`${name} is missing`);
    return readFileSync(path(name), "utf8");
  };
  const manifestText = read("package.json"),
    policyText = read("config/release.json"),
    changelog = read("CHANGELOG.md");
  const manifest = JSON.parse(manifestText),
    policy = JSON.parse(policyText);

  // A prepared candidate of the same MAJOR.MINOR.PATCH (0.86.0-rc.1) may be
  // followed by the next candidate or promoted to the release.
  const promotion =
    manifest.version.includes("-") &&
    compareCore(core(version), core(manifest.version)) === 0 &&
    (releaseLine(manifest.version) !== null || Number.parseInt(manifest.version, 10) >= 1);
  if (policy.phase === "qualified" && !promotion)
    fail('config/release.json already has phase "qualified"; this release looks prepared.');
  if (changelog.includes(`## [${version}]`))
    fail(`CHANGELOG.md already has an entry for ${version}; this release looks prepared.`);
  const order =
    compareCore(core(version), core(manifest.version)) ||
    comparePrerelease(suffix(version), suffix(manifest.version));
  if (order < 0) fail(`${version} is older than the current version ${manifest.version}.`);
  if (order === 0)
    fail(`package.json already has version ${manifest.version}; this release looks prepared.`);
  if (latest && prerelease) fail("--latest requires a stable release.");
  const distTag = prerelease
    ? policy.prereleaseDistTag
    : rnLine && !latest
      ? `rn-${rnLine}`
      : "latest";

  const edits = new Map();
  edits.set(
    "package.json",
    replaceOnce(
      replaceOnce(
        manifestText,
        /("publishConfig":\s*\{[^}]*?"tag":\s*")[^"]*(")/,
        `$1${distTag}$2`,
        "publishConfig.tag in package.json",
      ),
      /^(\s*"version":\s*")[^"]*(")/m,
      `$1${version}$2`,
      "top-level version in package.json",
    ),
  );
  const qualified = replaceOnce(
    policyText,
    /("phase":\s*")[^"]*(")/,
    "$1qualified$2",
    "phase in config/release.json",
  );
  // A candidate publishes under the prerelease tag, so the release tag waits.
  edits.set(
    "config/release.json",
    prerelease
      ? qualified
      : replaceOnce(
          qualified,
          /("distTag":\s*")[^"]*(")/,
          `$1${distTag}$2`,
          "distTag in config/release.json",
        ),
  );

  const heading = /^## Unreleased[ \t]*$/m;
  if (!heading.test(changelog)) fail("CHANGELOG.md has no `## Unreleased` heading to date.");
  const date = today ?? localDate();
  edits.set(
    "CHANGELOG.md",
    replaceOnce(
      changelog,
      heading,
      `## Unreleased\n\n## [${version}] - ${date}`,
      "Unreleased heading",
    ),
  );

  // New apps made from the starter template depend on the version being released.
  const template = "examples/hello-roku/package.template.json";
  edits.set(
    template,
    replaceOnce(
      read(template),
      /("react-native-roku":\s*")[^"]*(")/,
      `$1${version}$2`,
      `the react-native-roku dependency in ${template}`,
    ),
  );

  const commands = {};
  for (const name of prerelease ? [] : installDocs) {
    const text = read(name);
    const count = text.split("react-native-roku@next").length - 1;
    // A patch on an existing RN line already has pinned install instructions.
    // Preserve them even when the owner also promotes this line to latest.
    if (!count) {
      const installedLines = text.matchAll(
        /\b(?:npx(?: --yes)?|npm (?:pack|install)|pnpm add) react-native-roku@rn-(\d+\.\d+)(?![\w.-])/g,
      );
      if (!rnLine || !Array.from(installedLines).some((match) => match[1] === rnLine)) {
        fail(
          `${name} has no react-native-roku@next command to replace or matching RN line install command.`,
        );
      }
    }
    commands[name] = count;
    edits.set(
      name,
      text.replaceAll(
        "react-native-roku@next",
        distTag === "latest" ? "react-native-roku" : `react-native-roku@${distTag}`,
      ),
    );
  }

  // Everything is checked; now write.
  for (const [name, text] of edits) writeFileSync(path(name), text);
  const written = JSON.parse(readFileSync(path("package.json"), "utf8"));
  if (written.version !== version || written.publishConfig?.tag !== distTag)
    throw Error("package.json was not updated as intended");

  return {
    version,
    distTag,
    additionalDistTags: releaseDistTags(version, { ...policy, distTag }).slice(1),
    date,
    previousVersion: manifest.version,
    changed: [...edits.keys()],
    installCommands: commands,
  };
}

function main() {
  try {
    const arguments_ = process.argv.slice(2);
    const latest = arguments_.includes("--latest");
    const args = arguments_.filter((arg) => arg !== "--latest");
    if (args.includes("--help")) return console.log(usage);
    if (args.length !== 1 || args[0].startsWith("-")) fail(`Give exactly one version.\n\n${usage}`);
    const root = process.cwd();
    const result = prepareStableRelease(root, args[0], { latest });
    console.log(`Prepared ${result.version} (was ${result.previousVersion}). Changed:`);
    console.log(
      `  package.json              version ${result.version}, publishConfig.tag ${result.distTag}`,
    );
    console.log(
      `  config/release.json       phase qualified${result.version.includes("-") ? "" : ", distTag " + result.distTag}`,
    );
    console.log(
      `  CHANGELOG.md              ## [${result.version}] - ${result.date}, with an empty ## Unreleased above it`,
    );
    console.log(
      `  examples/hello-roku/package.template.json   react-native-roku ${result.version} for new apps`,
    );
    for (const [name, count] of Object.entries(result.installCommands)) {
      if (count === 0) continue;
      console.log(
        `  ${name.padEnd(25)} ${count} install command${count === 1 ? "" : "s"}: react-native-roku@next -> react-native-roku${result.distTag === "latest" ? "" : "@" + result.distTag}`,
      );
    }
    console.log(
      "Not changed: compatibility/registry.json (module device records are written after the release with pnpm release:device-record), the device evidence, git.",
    );
    if (result.additionalDistTags.length)
      console.log(
        `Also needed after the staged version is approved (owner, npm 2FA): ${result.additionalDistTags
          .map((tag) => `npm dist-tag add react-native-roku@${result.version} ${tag}`)
          .join("; ")}`,
      );
    console.log(
      `\nNext:\n  1. Review the diff (git diff), then commit it.\n  2. Create a signed git tag v${result.version} on the reviewed commit and run release.yml on that tag with blank inputs.\n  3. Verify the downloaded archive and run the device checks on those bytes.\n  4. For stable releases, run pnpm release:device-evidence. Then run pnpm release:check before staging (docs/maintenance.md#versions-and-releases).`,
    );
  } catch (error) {
    if (error instanceof RokuUserError) console.error(`Error: ${error.message}`);
    else console.error(error?.stack ?? String(error));
    process.exitCode = 1;
  }
}

if (import.meta.main) main();
