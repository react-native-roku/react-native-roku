// How much Roku-only code does a consuming app still carry? The product goal is that this
// trends to zero as react-native-roku takes over: an app that builds for Roku
// unchanged needs no Roku-specific files.
//
//   node scripts/player-roku-metric.mjs --player=DIR [--history=FILE] [--date=YYYY-MM-DD] [--dry-run]
//
// Definition (version 1). Only files tracked by git in the app's checkout count,
// and nothing under vendor/ (a vendored copy of this package is not the app's code).
// A file is counted once, in the first category that matches:
//
//   roku-suffixed  a basename with a ".roku." part: foo.roku.ts, foo.roku.tsx,
//                  foo.roku.test.ts, dev.roku.json. These replace a shared file in
//                  the Roku build, so each one is a place where the app forks for Roku.
//   tooling        a file under apps/roku-react/ (the Roku application workspace:
//                  its sources, config, ledgers and fixtures), or a file inside any
//                  `scripts` or `tools` directory whose basename mentions "roku"
//                  (deploy-roku.mjs, package-roku.mjs, roku-dev.mjs, ...).
//
// Lines are newline counts of text files (a final line without a newline counts);
// a binary file (a NUL byte in its first 8 KiB) counts as a file with no lines.
// Gaps are the entries of apps/roku-react/compatibility-gaps.json: places where
// the app uses a React Native API the Roku build has no contract for, recorded as
// debt. `occurrences` sums each entry's allowedOccurrences.
//
// The script appends a dated record to compatibility/north-star/player-roku-history.json.
// It only reads the app's checkout. Re-running at the same commit with the same
// counts does not add a duplicate record.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const definitionVersion = 1;
export const historySchema = "react-native-roku-player-metric/v1";
export const defaultHistory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../compatibility/north-star/player-roku-history.json",
);

const toolingDirectory = "apps/roku-react/";
const toolingScriptDirectories = new Set(["scripts", "tools"]);

/** Which category a tracked path belongs to: "roku-suffixed", "tooling" or null. */
export function classifyPath(path) {
  const normal = path.replaceAll("\\", "/");
  if (normal.startsWith("vendor/") || normal.split("/").includes("node_modules")) return null;
  const name = basename(normal);
  if (/\.roku\./.test(name)) return "roku-suffixed";
  if (normal.startsWith(toolingDirectory)) return "tooling";
  const directories = normal.split("/").slice(0, -1);
  if (/roku/i.test(name) && directories.some((part) => toolingScriptDirectories.has(part)))
    return "tooling";
  return null;
}

export const isTestFile = (path) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(basename(path));

/** Line count of a file's bytes, or null for a binary file. */
export function countLines(buffer) {
  if (buffer.subarray(0, 8192).includes(0)) return null;
  if (buffer.length === 0) return 0;
  let lines = 0;
  for (const byte of buffer) if (byte === 10) lines++;
  return buffer[buffer.length - 1] === 10 ? lines : lines + 1;
}

const empty = () => ({ files: 0, lines: 0, binaryFiles: 0 });
function add(total, lines) {
  total.files++;
  if (lines === null) total.binaryFiles++;
  else total.lines += lines;
}

/** Count gap entries in the parsed compatibility-gaps document. */
export function countGaps(document) {
  const gaps = Array.isArray(document?.gaps) ? document.gaps : [];
  return {
    entries: gaps.length,
    occurrences: gaps.reduce((sum, gap) => sum + (Number(gap.allowedOccurrences) || 1), 0),
  };
}

/**
 * Measure a file list. `read(path)` returns a path's bytes. Pure apart from `read`,
 * so tests feed it a fake tree.
 */
export function measureFiles(paths, read) {
  const rokuSuffixed = { ...empty(), tests: empty() };
  const tooling = empty();
  let gaps = { entries: 0, occurrences: 0 };
  for (const path of [...paths].sort()) {
    const kind = classifyPath(path);
    if (!kind) continue;
    const lines = countLines(read(path));
    if (kind === "roku-suffixed") {
      add(rokuSuffixed, lines);
      if (isTestFile(path)) add(rokuSuffixed.tests, lines);
    } else add(tooling, lines);
  }
  const gapFile = "apps/roku-react/compatibility-gaps.json";
  if (paths.includes(gapFile)) gaps = countGaps(JSON.parse(read(gapFile).toString("utf8")));
  return {
    rokuSuffixed,
    tooling,
    gaps,
    total: {
      files: rokuSuffixed.files + tooling.files,
      lines: rokuSuffixed.lines + tooling.lines,
    },
  };
}

const git = (directory, ...args) =>
  execFileSync("git", args, { cwd: directory, encoding: "utf8", maxBuffer: 256 << 20 }).trim();

/** Measure an app checkout (read only). */
export function measurePlayer(directory, { date = new Date().toLocaleDateString("en-CA") } = {}) {
  const root = resolve(directory);
  if (!existsSync(join(root, ".git"))) throw Error(`${root} is not a git checkout`);
  const paths = git(root, "ls-files", "-z").split("\0").filter(Boolean);
  const counts = measureFiles(paths, (path) => readFileSync(join(root, path)));
  const dirty = Boolean(git(root, "status", "--porcelain", "--untracked-files=no"));
  return {
    date,
    definition: definitionVersion,
    player: {
      commit: git(root, "rev-parse", "HEAD"),
      branch: git(root, "rev-parse", "--abbrev-ref", "HEAD"),
      dirty,
    },
    counts,
  };
}

const sameMeasurement = (a, b) =>
  a?.player?.commit === b.player.commit &&
  a?.definition === b.definition &&
  JSON.stringify(a.counts) === JSON.stringify(b.counts);

/** Add a record to a history document; a repeat of the last record is not added. */
export function appendRecord(history, record) {
  const records = Array.isArray(history?.records) ? history.records : [];
  if (sameMeasurement(records.at(-1), record)) return { ...history, records, added: false };
  return {
    schema: historySchema,
    definition: definitionVersion,
    records: [...records, record],
    added: true,
  };
}

export function summarize(record) {
  const { rokuSuffixed, tooling, gaps, total } = record.counts;
  return [
    `App ${record.player.commit.slice(0, 9)} on ${record.player.branch}${record.player.dirty ? " (uncommitted changes)" : ""}, ${record.date}`,
    `  .roku. files    ${rokuSuffixed.files} files, ${rokuSuffixed.lines} lines (${rokuSuffixed.tests.files} tests, ${rokuSuffixed.tests.lines} lines)`,
    `  Roku tooling    ${tooling.files} files, ${tooling.lines} lines`,
    `  Roku-only total ${total.files} files, ${total.lines} lines`,
    `  compatibility gaps  ${gaps.entries} entries, ${gaps.occurrences} occurrences`,
  ].join("\n");
}

export function main(argv = process.argv.slice(2)) {
  const option = (name) =>
    argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
  const player = option("player");
  if (!player) {
    console.error(
      "Usage: node scripts/player-roku-metric.mjs --player=DIR [--history=FILE] [--date=YYYY-MM-DD] [--dry-run]",
    );
    return 2;
  }
  const historyPath = resolve(option("history") ?? defaultHistory);
  const record = measurePlayer(player, option("date") ? { date: option("date") } : {});
  console.log(summarize(record));
  if (argv.includes("--dry-run")) return 0;
  const before = existsSync(historyPath) ? JSON.parse(readFileSync(historyPath, "utf8")) : {};
  const { added, ...history } = appendRecord(before, record);
  if (!added) {
    console.log("Same commit and counts as the last record; history unchanged.");
    return 0;
  }
  mkdirSync(dirname(historyPath), { recursive: true });
  writeFileSync(historyPath, JSON.stringify(history, null, 2) + "\n");
  console.log(`Appended to ${historyPath} (${history.records.length} records).`);
  return 0;
}

if (import.meta.main) process.exitCode = main();
