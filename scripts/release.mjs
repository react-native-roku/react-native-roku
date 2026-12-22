import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  inspectRelease,
  packArchive,
  packBlockers,
  readGitState,
  removeProvenance,
  verifyArchive,
  writeProvenance,
} from "../build/release.mjs";

const usage = `Usage:
  pnpm release:prepare                 print release readiness; refuses a dirty tree
  pnpm release:check                   fail unless the tagged commit is ready to publish
  pnpm release:pack [--out=FILE]       pack a release from a clean tree tagged v<version>
  pnpm release:snapshot [--out=FILE]   pack a local snapshot from a clean tree
  node scripts/release.mjs --verify-archive=FILE [--mode=release|snapshot|development]`;
const root = process.cwd();
const args = process.argv.slice(2);
const option = (name) =>
  args.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const command = ["--check", "--prepare", "--prepack", "--postpack", "--pack"].find((value) =>
  args.includes(value),
);
const known = (value) =>
  value === command ||
  (command === "--pack" && (value === "--snapshot" || value.startsWith("--out="))) ||
  (!command && (value.startsWith("--verify-archive=") || value.startsWith("--mode=")));

async function main() {
  if (args.some((value) => !known(value)) || (!command && !option("verify-archive")))
    throw Error(usage);
  if (command === "--check" || command === "--prepare") {
    const git = readGitState(root);
    const result = inspectRelease(root, {
      git,
      workflowRepository:
        process.env.GITHUB_ACTIONS === "true" ? process.env.GITHUB_REPOSITORY : undefined,
      tag: process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : undefined,
    });
    console.log(JSON.stringify(result, null, 2));
    // Preparation reports every blocker but never proceeds from a dirty tree.
    if ((command === "--check" && !result.ready) || !git.clean) process.exitCode = 1;
  } else if (command === "--prepack") {
    // Runs for every `pnpm pack`. release:pack and release:snapshot select the
    // stricter mode; qualification lanes pack in development mode.
    const mode = process.env.RNR_PACK_MODE || "development";
    const git = readGitState(root);
    const blockers = packBlockers(root, { git, mode });
    if (blockers.length) throw Error(blockers.join("\n"));
    const { buildDeclarations } = await import("./declarations.mjs");
    buildDeclarations(root);
    console.error(JSON.stringify(writeProvenance(root, { git, mode })));
    const { preparePlatformPackage } = await import("./platform-package.mjs");
    preparePlatformPackage(root);
  } else if (command === "--postpack") removeProvenance(root);
  else if (command === "--pack") {
    const result = packArchive(root, {
      mode: args.includes("--snapshot") ? "snapshot" : "release",
      out: option("out"),
    });
    console.log(JSON.stringify(result, null, 2));
    console.log(`SHA-256 ${result.sha256}  ${result.archive}`);
  } else {
    const archive = resolve(option("verify-archive"));
    const mode = option("mode");
    const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
    // Release and snapshot archives must come from this checkout's commit.
    const result = verifyArchive(archive, {
      mode,
      ...(mode === "release" || mode === "snapshot"
        ? { commit: readGitState(root).head, version }
        : {}),
    });
    console.log(JSON.stringify(result, null, 2));
    console.log(`SHA-256 ${result.sha256}  ${archive}`);
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
