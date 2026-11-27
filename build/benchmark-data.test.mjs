import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

// Result directories committed before docs/campaigns.md set limits on raw data.
const EXEMPT = new Set([
  "benchmarks/navigation/results/2026-11-25-solid-shelf",
  "benchmarks/navigation/results/2026-11-25-standalone",
  "benchmarks/navigation/results/2026-11-25-sustained",
  "benchmarks/navigation/results/2026-11-25-ultra-eight-hour",
  "benchmarks/navigation/results/2026-11-25-ultra-parity",
]);
const FILE_LIMIT = 64 * 1024;
const DIRECTORY_LIMIT = 256 * 1024;

const root = resolve(import.meta.dirname, "..");

/** Group tracked files by their `benchmarks/<suite>/results/<run>` directory. */
function resultDirectories() {
  const tracked = execFileSync("git", ["ls-files", "-z", "--", "benchmarks"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
  const directories = new Map();
  for (const path of tracked) {
    const parts = path.split("/");
    if (parts.length < 5 || parts[2] !== "results") continue;
    const directory = parts.slice(0, 4).join("/");
    if (!directories.has(directory)) directories.set(directory, []);
    directories.get(directory).push(path);
  }
  return directories;
}

test("new benchmark result directories keep raw data out of git", () => {
  const problems = [];
  for (const [directory, files] of resultDirectories()) {
    if (EXEMPT.has(directory)) continue;
    if (!files.includes(directory + "/README.md"))
      problems.push(`${directory} needs a README.md with the decision and summary`);
    let total = 0;
    for (const file of files) {
      const size = statSync(resolve(root, file), { throwIfNoEntry: false })?.size ?? 0;
      total += size;
      if (size > FILE_LIMIT)
        problems.push(`${file} is ${size} bytes; store raw data outside git (limit ${FILE_LIMIT})`);
    }
    if (total > DIRECTORY_LIMIT)
      problems.push(`${directory} holds ${total} bytes (limit ${DIRECTORY_LIMIT})`);
  }
  assert.deepEqual(problems, [], "See docs/campaigns.md#what-goes-in-git");
});
