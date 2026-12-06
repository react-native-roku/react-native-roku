import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import {
  assertManifestShrinks,
  auditEngineRuns,
  readPlannedOnlyManifest,
} from "./direct-test-routing.mjs";

const approvedRevision = "534dc46983b586bece5ae6f22c8808f2986d8b70";
const manifestFile = "scripts/direct-test-planned-only.json";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const manifestAt = (commit) => JSON.parse(git("show", `${commit}:${manifestFile}`));
const manifest = readPlannedOnlyManifest();

// Follow the selected branch's history so a deleted entry cannot later return.
git("merge-base", "--is-ancestor", approvedRevision, "HEAD");
let previous = manifestAt(approvedRevision);
const changes = git(
  "log",
  "--first-parent",
  "--reverse",
  "--format=%H",
  approvedRevision + "..HEAD",
  "--",
  manifestFile,
);
for (const commit of changes ? changes.split("\n") : []) {
  const next = manifestAt(commit);
  assertManifestShrinks(previous, next);
  previous = next;
}
assertManifestShrinks(previous, manifest);

const directory = mkdtempSync(join(tmpdir(), "rnr-direct-check-"));
const vitest = resolve("node_modules/vitest/vitest.mjs");
const coverage = process.argv.find((arg) => arg.startsWith("--coverage="))?.slice(11);
try {
  const env = {
    ...process.env,
    RNR_TEST_ROUTING_DIR: directory,
    RNR_BENCH: join(directory, "structural-bench.txt"),
    WINDOW_BENCH: "1",
  };
  const expectedFiles = JSON.parse(
    execFileSync(process.execPath, [vitest, "list", "--filesOnly", "--json"], {
      encoding: "utf8",
      env: { ...env, RNR_TEST_ENGINE: "direct" },
    }),
  ).map(({ file }) => relative(process.cwd(), file));
  const run = (engine, filters, part) => {
    console.log(`Running the ${engine} engine's assigned Vitest cases ${filters.join(" ")}`.trim());
    const collect = coverage && part;
    const args = collect
      ? ["--coverage", "--reporter=blob", "--outputFile=" + join(coverage, "blobs", part + ".json")]
      : [];
    const result = spawnSync(process.execPath, [vitest, "run", ...filters, ...args], {
      stdio: "inherit",
      env: {
        ...env,
        RNR_TEST_ENGINE: engine,
        ...(collect && { RNR_COVERAGE_PART: join(coverage, part) }),
      },
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      const reason = result.signal ? `signal ${result.signal}` : `exit ${result.status}`;
      console.error(`Vitest ${engine} ${filters.join(" ") || "all files"} stopped with ${reason}`);
    }
    return result.status ?? 1;
  };
  const read = (engine) => {
    const root = join(directory, engine);
    return readdirSync(root, { withFileTypes: true, recursive: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => JSON.parse(readFileSync(join(entry.parentPath, entry.name), "utf8")));
  };

  // Repeated module resets in this suite have crashed Node 24.18.1's V8
  // collector with a forked worker. Isolate it with a threaded worker.
  const hintsFile = "src/react-native/focusPresentation.hints.test.ts";
  const isolateHints = expectedFiles.includes(hintsFile);
  const directExit = run("direct", isolateHints ? ["--exclude", hintsFile] : [], "direct");
  const hintsExit = isolateHints ? run("direct", [hintsFile, "--pool=threads"], "direct-hints") : 0;
  const plannedExit = Object.keys(manifest).length ? run("planned", Object.keys(manifest)) : 0;
  const counts = auditEngineRuns(
    manifest,
    expectedFiles,
    read("direct"),
    Object.keys(manifest).length ? read("planned") : [],
  );
  console.log(
    `Vitest routing verified: ${counts.direct} direct, ${counts.planned} planned, no unrun cases.`,
  );
  process.exitCode = directExit || hintsExit || plannedExit;
} finally {
  rmSync(directory, { recursive: true, force: true });
}
