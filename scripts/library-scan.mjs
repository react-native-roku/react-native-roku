// Scans popular React Native libraries against a react-native-roku build.
//
//   pnpm scan:libraries [--rnr=DIR | --archive=TGZ] [--only=a,b] [--resume]
//
// For each library in compatibility/library-scan/libraries.json the scan makes a
// tiny consumer app that imports the library as its README shows, installs it
// with scripts disabled, builds it for Roku with the packed react-native-roku and
// classifies the outcome. Downloaded code is data: it is bundled and parsed,
// never run, and no lifecycle script ever runs. See docs/library-scan.md.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classify,
  compareResults,
  inspectBundledFiles,
  inspectPackage,
  parseBuildErrors,
  renderReport,
  sanitize,
  suggestFix,
  summarize,
} from "./libraryScan.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const checkout = resolve(here, "..");
const GIB = 1024 ** 3;
const usage = `Usage: pnpm scan:libraries [options]
  --rnr=DIR          Pack this react-native-roku checkout and scan it (default: this checkout)
  --archive=TGZ      Scan this packed react-native-roku archive instead
  --only=a,b         Scan only these libraries (exact names); writes under the work directory
  --out=DIR          Where results.json and REPORT.md go (default: compatibility/library-scan)
  --label=NAME       Write results.NAME.json and REPORT.NAME.md instead (for a second scan)
  --compare=FILE     A results.json to compare against; the report gains a before/after section
  --work=DIR         Scratch directory (default: .local/library-scan in this checkout)
  --resume           Reuse the finished libraries of an earlier run of the same archive
  --max-minutes=N    Stop starting libraries after N minutes (finish later with --resume)
  --min-free-gib=N   Stop when the disk has less free space (default 5, or RNR_SCAN_MIN_FREE_GIB)
  --timeout=SECONDS  Build time limit per library (default 240)
  --keep             Keep each scratch consumer (default: delete after recording the result)
  --keep-store       Keep the package store and base install (default: prune after each library)
  --store-limit-mib=N  Start the store over when it is larger than this after a prune (default 1100)
  --report-only      Rebuild REPORT.md from an existing results.json
  --refresh-data     Refresh downloads and pinned versions in libraries.json (network)`;

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) =>
  args.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
for (const value of args) {
  const name = value.replace(/^--/, "").split("=")[0];
  if (
    !value.startsWith("--") ||
    ![
      "rnr",
      "archive",
      "only",
      "out",
      "label",
      "compare",
      "work",
      "resume",
      "max-minutes",
      "min-free-gib",
      "timeout",
      "keep",
      "keep-store",
      "store-limit-mib",
      "report-only",
      "refresh-data",
      "help",
    ].includes(name)
  ) {
    console.error(`Unknown option ${value}\n\n${usage}`);
    process.exit(2);
  }
}
if (flag("help")) {
  console.log(usage);
  process.exit(0);
}

const scanDirectory = resolve(checkout, "compatibility/library-scan");
const listPath = resolve(scanDirectory, "libraries.json");
const libraryList = JSON.parse(readFileSync(listPath, "utf8"));
const label = option("label");
const only = option("only")?.split(",").filter(Boolean);
const work = resolve(option("work") ?? resolve(checkout, ".local/library-scan"));
const out = resolve(option("out") ?? (only ? resolve(work, "only") : scanDirectory));
const resultsPath = resolve(out, label ? `results.${label}.json` : "results.json");
const reportPath = resolve(out, label ? `REPORT.${label}.md` : "REPORT.md");

const freeGiB = (path) => {
  const { bavail, bsize } = statfsSync(path);
  return (bavail * bsize) / GIB;
};
const minimumFree = Number(option("min-free-gib") ?? process.env.RNR_SCAN_MIN_FREE_GIB ?? 5);
const run = (program, programArgs, options = {}) =>
  spawnSync(program, programArgs, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });

function formatFiles(files) {
  const prettier = resolve(checkout, "node_modules/.bin/prettier");
  if (existsSync(prettier)) run(prettier, ["--write", ...files], { cwd: checkout });
}

function writeOutputs(meta, results, comparison, comparisonLabels) {
  mkdirSync(out, { recursive: true });
  const summary = summarize(results);
  writeFileSync(
    resultsPath,
    JSON.stringify(
      { schema: "react-native-roku-library-scan-results/v1", meta, summary, results },
      null,
      2,
    ) + "\n",
  );
  writeFileSync(reportPath, renderReport({ meta, results, comparison, comparisonLabels }));
  formatFiles([resultsPath, reportPath]);
  return summary;
}

if (flag("report-only")) {
  const previous = JSON.parse(readFileSync(resultsPath, "utf8"));
  const compareTo =
    option("compare") && JSON.parse(readFileSync(resolve(option("compare")), "utf8"));
  writeOutputs(
    previous.meta,
    previous.results,
    compareTo && compareResults(compareTo.results, previous.results),
    compareTo && labelsFor(compareTo.meta, previous.meta),
  );
  console.log(`Wrote ${reportPath}`);
  process.exit(0);
}

function labelsFor(before, after) {
  const name = (meta) =>
    `${meta.rnr?.version ?? "?"} ${meta.rnr?.commit ? String(meta.rnr.commit).slice(0, 9) : (meta.rnr?.archiveSha256 ?? "").slice(0, 12)}${meta.rnr?.branch ? ` (${meta.rnr.branch})` : ""}`;
  return { beforeLabel: name(before), afterLabel: name(after) };
}

// ---------------------------------------------------------------- data refresh
async function refreshData() {
  const get = async (url) => {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const response = await fetch(url);
        if (response.ok) return await response.json();
      } catch {}
      await new Promise((done) => setTimeout(done, 1500 * (attempt + 1)));
    }
    return null;
  };
  const encoded = (name) => name.replace("/", "%2f");
  for (const library of libraryList.libraries) {
    const downloads = await get(
      `https://api.npmjs.org/downloads/point/last-month/${encoded(library.name)}`,
    );
    if (downloads?.downloads != null) library.downloads = downloads.downloads;
    library.versions ??= {};
    for (const name of library.packages) {
      const latest = await get(`https://registry.npmjs.org/${encoded(name)}/latest`);
      if (latest?.version) library.versions[name] = latest.version;
      else console.error(`No version for ${name}`);
    }
    console.log(library.name, library.downloads, library.versions[library.name]);
    await new Promise((done) => setTimeout(done, 300));
  }
  libraryList.source.date = new Date().toISOString().slice(0, 10);
  writeFileSync(listPath, JSON.stringify(libraryList, null, 2) + "\n");
  formatFiles([listPath]);
}
if (flag("refresh-data")) {
  await refreshData();
  process.exit(0);
}

// ------------------------------------------------------------------- the target
mkdirSync(work, { recursive: true });
const store = resolve(work, "store");
const archives = resolve(work, "archives");
mkdirSync(archives, { recursive: true });

function git(directory, ...gitArgs) {
  const result = run("git", ["-C", directory, ...gitArgs]);
  return result.status === 0 ? result.stdout.trim() : null;
}

let archive;
let source;
let branch = null;
let commit = null;
if (option("archive")) {
  archive = resolve(option("archive"));
  source = "archive";
} else {
  const directory = resolve(option("rnr") ?? checkout);
  if (!existsSync(resolve(directory, "package.json"))) {
    console.error(`${directory} is not a react-native-roku checkout`);
    process.exit(2);
  }
  commit = git(directory, "rev-parse", "HEAD");
  branch = git(directory, "rev-parse", "--abbrev-ref", "HEAD");
  const dirty = Boolean(git(directory, "status", "--porcelain"));
  source = `checkout${dirty ? " with uncommitted changes" : ""}`;
  archive = resolve(
    archives,
    `rnr-${(commit ?? "unknown").slice(0, 9)}${dirty ? "-dirty" : ""}.tgz`,
  );
  rmSync(archive, { force: true });
  console.log(`Packing ${directory} ...`);
  const packed = run("pnpm", ["pack", "--out", archive], {
    cwd: directory,
    env: { ...process.env, CI: "1" },
  });
  if (packed.status !== 0) {
    console.error(`pnpm pack failed:\n${packed.stdout}\n${packed.stderr}`);
    process.exit(1);
  }
}
if (!existsSync(archive)) {
  console.error(`No archive at ${archive}`);
  process.exit(2);
}
const archiveSha256 = createHash("sha256").update(readFileSync(archive)).digest("hex");
const fromArchive = (path) => {
  const result = run("tar", ["-xOzf", archive, `package/${path}`]);
  return result.status === 0 ? result.stdout : null;
};
const rnrManifest = JSON.parse(fromArchive("package.json"));
const registry = JSON.parse(fromArchive("compatibility/registry.json"));
const starter = JSON.parse(fromArchive("examples/hello-roku/package.template.json"));
const provenance = fromArchive("provenance.json");
if (provenance && !commit) {
  try {
    commit = JSON.parse(provenance).commit ?? null;
  } catch {}
}
// The Roku esbuild plugin replaces these without a registry adapter.
const pluginHandled = new Set(["react-native-config"]);
const adapted = new Set([...Object.keys(registry.modules), ...pluginHandled]);

// ------------------------------------------------------------------ one library
const slug = (name) => name.replace(/^@/, "").replace(/[/@]/g, "__");
const recordsDirectory = resolve(
  work,
  "records",
  `${archiveSha256.slice(0, 12)}-${slug(rnrManifest.version)}`,
);
mkdirSync(recordsDirectory, { recursive: true });
const timeoutMs = Number(option("timeout") ?? 240) * 1000;

function appSource(library) {
  return [
    "// @ts-nocheck",
    'import * as React from "react";',
    'import { View, Text } from "react-native";',
    library.imports,
    "",
    "export default function App() {",
    ...(library.body ? [`  ${library.body}`] : []),
    "  return (",
    "    <View style={{ flex: 1 }}>",
    `      <Text>${library.name}</Text>`,
    ...(library.jsx ? [`      ${library.jsx}`] : []),
    "    </View>",
    "  );",
    "}",
    "",
  ].join("\n");
}

function createConsumer(directory, library) {
  mkdirSync(resolve(directory, "src"), { recursive: true });
  const dependencies = {
    "react-native-roku": `file:${archive}`,
    react: starter.dependencies.react,
    "@expo-google-fonts/inter": starter.dependencies["@expo-google-fonts/inter"],
    esbuild: starter.devDependencies.esbuild,
    // Every React Native app template installs it, and libraries compiled by Babel assume it.
    "@babel/runtime": "7.29.16",
  };
  for (const name of library.packages) dependencies[name] = library.versions?.[name] ?? "latest";
  writeFileSync(
    resolve(directory, "package.json"),
    JSON.stringify(
      { name: "library-scan-consumer", private: true, type: "module", dependencies },
      null,
      2,
    ),
  );
  // Same settings as the packed-consumer lanes: hoisted, no automatic peers.
  writeFileSync(
    resolve(directory, "pnpm-workspace.yaml"),
    "nodeLinker: hoisted\nautoInstallPeers: false\nstrictPeerDependencies: false\nminimumReleaseAge: 0\npackageImportMethod: hardlink\n",
  );
  writeFileSync(
    resolve(directory, "roku.config.json"),
    JSON.stringify({ name: "LibraryScan", entry: "src/App.tsx" }, null, 2),
  );
  writeFileSync(resolve(directory, "src/App.tsx"), appSource(library));
}

const tail = (text, length = 1500) => String(text ?? "").slice(-length);
const directorySize = (path) => {
  const result = run("du", ["-sk", path]);
  return result.status === 0 ? Number(result.stdout.split("\t")[0]) * 1024 : null;
};

/**
 * Disk is shared and tight. Packages are hardlinked from one store, so a consumer costs
 * almost nothing, but each library adds its packages to the store. The keeper is a
 * consumer that stays installed with the base packages, so `pnpm store prune` after each
 * library removes only that library's own packages and keeps the base.
 */
const keeper = resolve(work, "keeper");
function ensureKeeper() {
  if (existsSync(resolve(keeper, "node_modules/react-native-roku/package.json"))) return;
  rmSync(keeper, { recursive: true, force: true });
  createConsumer(keeper, { name: "keeper", packages: [], imports: "", body: "", jsx: "" });
  const installed = run(
    "pnpm",
    [
      "install",
      "--ignore-scripts",
      "--prefer-offline",
      "--no-frozen-lockfile",
      "--package-import-method=hardlink",
      `--store-dir=${store}`,
      "--reporter=append-only",
    ],
    {
      cwd: keeper,
      timeout: 300_000,
      env: { ...process.env, CI: "1", npm_config_ignore_scripts: "true" },
    },
  );
  if (installed.status !== 0) throw Error(`The base install failed:\n${tail(installed.stderr)}`);
}
function pruneStore() {
  run("pnpm", ["store", "prune", `--store-dir=${store}`], { cwd: keeper, timeout: 120_000 });
  const bytes = directorySize(store);
  // Prune keeps what the keeper links. If the store still grew past the limit, start over.
  if (bytes && bytes > storeLimitMiB * 1048576) {
    rmSync(store, { recursive: true, force: true });
    rmSync(keeper, { recursive: true, force: true });
  }
  return bytes;
}
const storeLimitMiB = Number(option("store-limit-mib") ?? 1100);

/** Required peer dependencies of the installed packages that nothing installed yet. */
function requiredPeers(directory, packages, adaptedNames) {
  const skipped = new Set([
    "react",
    "react-dom",
    "react-native",
    "react-native-web",
    "react-native-roku",
  ]);
  const missing = new Map();
  for (const name of packages) {
    let manifest;
    try {
      manifest = JSON.parse(
        readFileSync(resolve(directory, "node_modules", name, "package.json"), "utf8"),
      );
    } catch {
      continue;
    }
    for (const [peer, range] of Object.entries(manifest.peerDependencies ?? {})) {
      if (
        skipped.has(peer) ||
        adaptedNames.has(peer) ||
        manifest.peerDependenciesMeta?.[peer]?.optional
      )
        continue;
      if (existsSync(resolve(directory, "node_modules", peer, "package.json"))) continue;
      missing.set(peer, range);
    }
  }
  return [...missing];
}

function scanLibrary(library) {
  const directory = resolve(work, "consumers", slug(library.name));
  rmSync(directory, { recursive: true, force: true });
  createConsumer(directory, library);
  const roots = [directory, `/private${directory}`, work];
  const observation = { name: library.name, adapter: adapted.has(library.name) };
  const timings = {};
  let started = Date.now();
  const install = () => {
    const attempt = () =>
      run(
        "pnpm",
        [
          "install",
          "--ignore-scripts",
          "--prefer-offline",
          "--no-frozen-lockfile",
          "--package-import-method=hardlink",
          `--store-dir=${store}`,
          "--reporter=append-only",
        ],
        {
          cwd: directory,
          timeout: 150_000,
          env: { ...process.env, CI: "1", npm_config_ignore_scripts: "true" },
        },
      );
    const first = attempt();
    // A registry request can stall; one retry is cheap.
    return first.error?.code === "ETIMEDOUT" ? attempt() : first;
  };
  let installed = install();
  // An app that uses a library has installed the peers it needs. Install the
  // required peers the library asks for, except React Native itself and the
  // packages rnr adapts, which the build replaces.
  const peers = [];
  for (let round = 0; round < 2 && installed.status === 0; round++) {
    const missing = requiredPeers(directory, library.packages, adapted);
    if (!missing.length) break;
    const manifestPath = resolve(directory, "package.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    for (const [name, range] of missing) manifest.dependencies[name] = range;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    peers.push(...missing.map(([name]) => name));
    installed = install();
  }
  timings.installMs = Date.now() - started;
  observation.install = {
    ok: installed.status === 0,
    error:
      installed.status === 0 ? null : sanitize(tail(installed.stderr || installed.stdout), roots),
  };
  let build = null;
  let inspection = null;
  let importTime = [];
  if (installed.status === 0) {
    const libraryRoot = resolve(directory, "node_modules", library.name);
    inspection = existsSync(libraryRoot) ? inspectPackage(libraryRoot) : null;
    const buildOut = resolve(directory, "scan-build.json");
    started = Date.now();
    const child = run(
      process.execPath,
      [resolve(here, "library-scan-build.mjs"), `--consumer=${directory}`, `--out=${buildOut}`],
      {
        cwd: work,
        timeout: timeoutMs,
        killSignal: "SIGKILL",
        env: { ...process.env, CI: "1", ROKU_JSON: "1" },
      },
    );
    timings.buildMs = Date.now() - started;
    if (existsSync(buildOut)) build = JSON.parse(readFileSync(buildOut, "utf8"));
    else
      build = {
        ok: false,
        error: {
          timedOut: child.error?.code === "ETIMEDOUT" || child.signal === "SIGKILL",
          message: tail(child.stderr || child.stdout || String(child.error ?? "the build crashed")),
          errors: [],
        },
      };
    if (build.ok && build.files) {
      importTime = inspectBundledFiles(
        build.files.map(({ path, package: name }) => ({
          path,
          display: path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length),
          name,
        })),
      );
    }
    observation.bundledPackage = observation.adapter
      ? null
      : Boolean(build.packages?.[library.name]);
  }
  observation.build = build;
  observation.inspection = inspection;
  observation.importTime = importTime;
  const verdict = classify(observation);
  const outlook = library.roku;
  const advice = suggestFix({ ...verdict, name: library.name }, outlook);
  const errors = build && !build.ok ? parseBuildErrors(build.error) : null;
  const record = {
    name: library.name,
    category: library.category,
    tv: library.tv,
    downloads: library.downloads,
    version: inspection?.version ?? library.versions?.[library.name] ?? null,
    class: verdict.class,
    reasonCode: verdict.reasonCode,
    reason: sanitize(verdict.reason, roots),
    fix: advice.fix,
    fixNote: advice.note,
    ...(errors
      ? {
          error: sanitize(
            (errors.entries[0]?.text ?? build.error?.message ?? "").slice(0, 700),
            roots,
          ),
        }
      : {}),
    neededModules: {
      unresolved: errors
        ? [...new Set(errors.unresolved.map((item) => item.specifier))].slice(0, 10)
        : [],
      adapters: build?.adaptersUsed ?? [],
      nativeModules: inspection?.nativeModules?.slice(0, 12) ?? [],
      nativeComponents: inspection?.nativeComponents?.slice(0, 12) ?? [],
    },
    static: inspection && {
      hasNativeCode: inspection.hasNativeCode,
      platformFiles: inspection.platformFiles.length,
      platformOnlyFiles: inspection.platformOnlyFiles.slice(0, 5),
      reactNativeEntry: inspection.reactNativeEntry,
      browserEntry: inspection.browserEntry,
      importTimeNative: importTime
        .filter((item) => item.kind)
        .slice(0, 6)
        .map(({ kind, name, file, line, guarded }) => ({ kind, name, file, line, guarded })),
    },
    warnings: (build?.warnings ?? [])
      .map((item) => sanitize(item, roots).slice(0, 300))
      .slice(0, 3),
    bundle: build?.ok
      ? {
          outputBytes: build.outputBytes ?? null,
          packages: Object.keys(build.packages ?? {}).length,
          nativeLibraries: (build.nativeLibraries ?? []).map((item) => item.name),
        }
      : null,
    ...(peers.length ? { peersInstalled: peers } : {}),
    timings: { ...timings, total: Date.now() - startedLibrary },
  };
  record.scratchBytes = directorySize(directory);
  if (!flag("keep")) rmSync(directory, { recursive: true, force: true });
  return record;
}
let startedLibrary = Date.now();

// ---------------------------------------------------------------------- the scan
const selected = libraryList.libraries.filter((item) => !only || only.includes(item.name));
const missingOnly = (only ?? []).filter(
  (name) => !libraryList.libraries.some((item) => item.name === name),
);
if (missingOnly.length) {
  console.error(`Not in libraries.json: ${missingOnly.join(", ")}`);
  process.exit(2);
}
const startedAt = Date.now();
const deadline = option("max-minutes")
  ? startedAt + Number(option("max-minutes")) * 60_000
  : Infinity;
let stoppedFor = null;
let peakScratch = 0;
let peakStore = 0;
let previousTotalSeconds = 0;
const metaPath = resolve(recordsDirectory, "_meta.json");
if (flag("resume") && existsSync(metaPath))
  previousTotalSeconds = JSON.parse(readFileSync(metaPath, "utf8")).seconds ?? 0;
else if (!flag("resume"))
  for (const file of readdirSync(recordsDirectory))
    rmSync(resolve(recordsDirectory, file), { force: true });

console.log(
  `Scanning ${selected.length} libraries against react-native-roku ${rnrManifest.version}${commit ? ` (${commit.slice(0, 9)})` : ""}, ${freeGiB(work).toFixed(1)} GiB free`,
);
for (const [index, library] of selected.entries()) {
  const recordPath = resolve(recordsDirectory, `${slug(library.name)}.json`);
  if (flag("resume") && existsSync(recordPath)) continue;
  if (Date.now() > deadline) {
    stoppedFor = "time limit";
    break;
  }
  const free = freeGiB(work);
  if (free < minimumFree) {
    stoppedFor = `only ${free.toFixed(1)} GiB free (limit ${minimumFree} GiB)`;
    break;
  }
  startedLibrary = Date.now();
  let record;
  try {
    ensureKeeper();
    record = scanLibrary(library);
  } catch (error) {
    record = {
      name: library.name,
      category: library.category,
      tv: library.tv,
      downloads: library.downloads,
      version: null,
      class: "fails-other",
      reasonCode: "scanner-error",
      reason: sanitize(String(error?.message ?? error)).slice(0, 200),
      fix: "investigate",
      fixNote: "The scanner itself failed on this library.",
      neededModules: { unresolved: [], adapters: [], nativeModules: [], nativeComponents: [] },
      warnings: [],
      timings: { total: Date.now() - startedLibrary },
    };
  }
  peakScratch = Math.max(peakScratch, record.scratchBytes ?? 0);
  if (!flag("keep-store")) peakStore = Math.max(peakStore, pruneStore() ?? 0);
  writeFileSync(recordPath, JSON.stringify(record));
  console.log(
    `[${index + 1}/${selected.length}] ${record.class.padEnd(16)} ${library.name} (${((record.timings.total ?? 0) / 1000).toFixed(0)} s) ${record.reason.slice(0, 90)}`,
  );
}
const seconds = previousTotalSeconds + (Date.now() - startedAt) / 1000;
writeFileSync(metaPath, JSON.stringify({ seconds }));

const results = selected
  .map((library) => resolve(recordsDirectory, `${slug(library.name)}.json`))
  .filter((path) => existsSync(path))
  .map((path) => JSON.parse(readFileSync(path, "utf8")));
// Drop machine-local numbers that change on every run from the committed record.
for (const record of results) {
  delete record.scratchBytes;
  if (record.timings) record.timings = { total: Math.round(record.timings.total / 1000) };
}
const complete = results.length === selected.length;
const storeBytes = directorySize(store);
const meta = {
  scannedAt: new Date().toISOString().slice(0, 10),
  node: process.versions.node,
  stage: "frontend",
  bundler: "esbuild",
  rnr: {
    version: rnrManifest.version,
    commit,
    branch,
    source,
    archiveSha256,
  },
  librarySource: libraryList.source,
  libraryCount: selected.length,
  complete,
  durationSeconds: Math.round(seconds),
  disk: {
    // Hardlinked from the store, so a consumer's own size is not extra disk.
    storeMiB: storeBytes ? Math.round(storeBytes / 1048576) : null,
    peakStoreMiB: peakStore ? Math.round(peakStore / 1048576) : null,
    largestConsumerMiB: peakScratch ? Math.round(peakScratch / 1048576) : null,
  },
};
const compareTo = option("compare") && JSON.parse(readFileSync(resolve(option("compare")), "utf8"));
const comparison = compareTo && compareResults(compareTo.results, results);
const summary = writeOutputs(
  meta,
  results,
  comparison,
  compareTo && labelsFor(compareTo.meta, meta),
);
if (!flag("keep-store") && (complete || stoppedFor === null))
  for (const path of [store, keeper]) rmSync(path, { recursive: true, force: true });
console.log(
  `\n${results.length}/${selected.length} libraries in ${(seconds / 60).toFixed(1)} min; store ${meta.disk.storeMiB} MiB (largest after a prune ${meta.disk.peakStoreMiB} MiB), largest consumer ${meta.disk.largestConsumerMiB} MiB, ${freeGiB(work).toFixed(1)} GiB free`,
);
for (const [name, count] of Object.entries(summary.counts))
  console.log(`  ${name.padEnd(17)} ${count}`);
console.log(
  `Wrote ${relative(process.cwd(), resultsPath)} and ${relative(process.cwd(), reportPath)}`,
);
if (stoppedFor) {
  console.error(`Stopped early: ${stoppedFor}. Run again with --resume to continue.`);
  process.exit(stoppedFor === "time limit" ? 4 : 3);
}
