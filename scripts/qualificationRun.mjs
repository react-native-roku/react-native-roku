import {
  constants,
  cpSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statfsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

const GIB = 1024 ** 3;
const SESSION = "RNR_QUALIFICATION_RUN";

/**
 * Prepare a qualification lane run.
 *
 * Checks that the disk has room for a lane (default 2 GiB, override with
 * RNR_QUALIFICATION_MIN_FREE_GIB), then points TMPDIR at a fresh directory
 * for this run. The directory is deleted when the process exits successfully
 * and kept (with its path printed) when it fails or `--keep` is passed.
 * Nested lanes reuse their parent's directory.
 */
export function prepareQualificationRun({ projectRoot, label = "qualification" } = {}) {
  if (process.env[SESSION]) return process.env[SESSION];
  assertQualificationSpace({ projectRoot });
  // Use the canonical path: on macOS the temp folder is reached through the
  // /var -> /private/var symlink, and tools disagree about which form to report.
  const directory = realpathSync(mkdtempSync(join(tmpdir(), `rnr-${label}-`)));
  for (const name of ["TMPDIR", "TMP", "TEMP"]) process.env[name] = directory;
  process.env[SESSION] = directory;
  const keep = process.argv.includes("--keep");
  process.on("exit", (code) => {
    if (code === 0 && !keep) rmSync(directory, { recursive: true, force: true });
    else console.error(`Qualification scratch kept at ${directory}`);
  });
  return directory;
}

/**
 * Throws unless the disk holding `projectRoot` has room for one lane (default
 * 2 GiB, override with RNR_QUALIFICATION_MIN_FREE_GIB). `before` names the lane
 * in the message. The packed check keeps each lane's evidence until the end, so
 * it calls this before every lane, not only once.
 */
export function assertQualificationSpace({ projectRoot, before, statfs = statfsSync } = {}) {
  const minimum = Number(process.env.RNR_QUALIFICATION_MIN_FREE_GIB ?? 2);
  if (!(minimum >= 0)) throw Error("RNR_QUALIFICATION_MIN_FREE_GIB must be a non-negative number");
  const { bavail, bsize } = statfs(resolve(projectRoot ?? "."));
  const available = (bavail * bsize) / GIB;
  if (available < minimum)
    throw Error(
      `Qualification needs ${minimum} GiB free${before ? ` before ${before}` : ""}; ` +
        `${available.toFixed(1)} GiB is available. ` +
        "Free space or set RNR_QUALIFICATION_MIN_FREE_GIB.",
    );
}

/** Save an independent snapshot of generated evidence without copying installed packages. */
export function copyConsumerEvidence(source, target) {
  cpSync(source, target, {
    recursive: true,
    mode: constants.COPYFILE_FICLONE,
    filter: (path) => !path.split(/[\\/]/).includes("node_modules"),
  });
}

/** Remove reinstallable `node_modules` trees from a finished lane's workspace. */
export function removeLaneDependencies(root) {
  const removed = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const path = join(directory, entry.name);
      if (entry.name === "node_modules") {
        rmSync(path, { recursive: true, force: true });
        removed.push(relative(root, path));
      } else visit(path);
    }
  };
  visit(root);
  return removed;
}
