// Prepare the working tree for a stable release in one step.
//
//   pnpm release:stable 1.0.0
//
// For a version from 1.0.0 without a prerelease suffix this edits package.json,
// config/release.json, CHANGELOG.md, README.md, docs/getting-started.md and
// docs/upgrading.md. It writes nothing until every edit has been checked, and it
// never commits, tags, pushes or publishes. Device evidence is not written here;
// see docs/maintenance.md#versions-and-releases.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { RokuUserError } from "../build/errors.mjs";
import { readGitState } from "../build/release.mjs";

const usage = `Usage: pnpm release:stable <version>

  <version>   MAJOR.MINOR.PATCH, 1.0.0 or later, with no prerelease suffix

Sets the version, the latest dist-tag and the qualified release phase, dates the
changelog, and replaces the react-native-roku@next install commands in the docs.
Run it from a clean checkout. It does not write device evidence, commit or tag.`;

/** Docs whose install commands name the `next` tag until a stable version exists. */
const installDocs = ["README.md", "docs/getting-started.md", "docs/upgrading.md"];

const fail = (message) => {
  throw new RokuUserError(message);
};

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
export function prepareStableRelease(root, version, { git = readGitState(root), today } = {}) {
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version))
    fail(
      `"${version ?? ""}" is not a stable version. Use MAJOR.MINOR.PATCH without a prerelease suffix, for example 1.0.0.`,
    );
  if (core(version)[0] < 1) fail(`A stable release is 1.0.0 or later; ${version} is below 1.0.`);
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

  if (policy.phase === "qualified")
    fail('config/release.json already has phase "qualified"; this release looks prepared.');
  if (changelog.includes(`## [${version}]`))
    fail(`CHANGELOG.md already has an entry for ${version}; this release looks prepared.`);
  const order = compareCore(core(version), core(manifest.version));
  if (order < 0) fail(`${version} is older than the current version ${manifest.version}.`);
  if (order === 0 && !manifest.version.includes("-"))
    fail(`package.json already has version ${manifest.version}; this release looks prepared.`);

  const edits = new Map();
  edits.set(
    "package.json",
    replaceOnce(
      replaceOnce(
        manifestText,
        /("publishConfig":\s*\{[^}]*?"tag":\s*")[^"]*(")/,
        "$1latest$2",
        "publishConfig.tag in package.json",
      ),
      /^(\s*"version":\s*")[^"]*(")/m,
      `$1${version}$2`,
      "top-level version in package.json",
    ),
  );
  edits.set(
    "config/release.json",
    replaceOnce(
      replaceOnce(
        policyText,
        /("phase":\s*")[^"]*(")/,
        "$1qualified$2",
        "phase in config/release.json",
      ),
      /("distTag":\s*")[^"]*(")/,
      "$1latest$2",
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

  const commands = {};
  for (const name of installDocs) {
    const text = read(name);
    const count = text.split("react-native-roku@next").length - 1;
    if (!count) fail(`${name} has no react-native-roku@next command to replace.`);
    commands[name] = count;
    edits.set(name, text.replaceAll("react-native-roku@next", "react-native-roku"));
  }

  // Everything is checked; now write.
  for (const [name, text] of edits) writeFileSync(path(name), text);
  const written = JSON.parse(readFileSync(path("package.json"), "utf8"));
  if (written.version !== version || written.publishConfig?.tag !== "latest")
    throw Error("package.json was not updated as intended");

  return {
    version,
    date,
    previousVersion: manifest.version,
    changed: [...edits.keys()],
    installCommands: commands,
  };
}

function main() {
  try {
    const args = process.argv.slice(2);
    if (args.includes("--help")) return console.log(usage);
    if (args.length !== 1 || args[0].startsWith("-")) fail(`Give exactly one version.\n\n${usage}`);
    const root = process.cwd();
    const result = prepareStableRelease(root, args[0]);
    console.log(`Prepared ${result.version} (was ${result.previousVersion}). Changed:`);
    console.log(`  package.json              version ${result.version}, publishConfig.tag latest`);
    console.log(`  config/release.json       phase qualified, distTag latest`);
    console.log(
      `  CHANGELOG.md              ## [${result.version}] - ${result.date}, with an empty ## Unreleased above it`,
    );
    for (const [name, count] of Object.entries(result.installCommands))
      console.log(
        `  ${name.padEnd(25)} ${count} install command${count === 1 ? "" : "s"}: react-native-roku@next -> react-native-roku`,
      );
    console.log(
      "Not changed: compatibility/registry.json (device status stays pending until a signed device record exists), the device evidence, git.",
    );
    console.log(
      `\nNext:\n  1. Review the diff (git diff), then commit it.\n  2. Build the release archive, run the device checks on it and write the evidence:\n     pnpm release:pack, then pnpm release:device-evidence (see docs/maintenance.md#versions-and-releases)\n  3. git tag v${result.version} on the reviewed commit, then pnpm release:check.\n  4. Run release.yml on the tag with the clipping receipt and the device evidence.`,
    );
  } catch (error) {
    if (error instanceof RokuUserError) console.error(`Error: ${error.message}`);
    else console.error(error?.stack ?? String(error));
    process.exitCode = 1;
  }
}

if (import.meta.main) main();
