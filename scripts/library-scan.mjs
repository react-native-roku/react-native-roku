// Scans popular React Native libraries against a react-native-roku build.
//
//   pnpm scan:libraries [--rnr=DIR | --archive=TGZ] [--only=a,b] [--resume]
//
// For each library in compatibility/library-scan/libraries.json the scan makes a
// tiny consumer app that imports the library as its README shows, installs it
// with scripts disabled, builds it for Roku with the packed react-native-roku and
// classifies the outcome. The render child runs the bundled application.
// Installed packages' lifecycle scripts are disabled. See docs/library-scan.md.
import { createRenderLauncher } from "./renderProcess.mjs";
import { renderApplication } from "./hostRender.mjs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statfsSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classify,
  compareResults,
  detectFallbacks,
  inspectBundledFiles,
  inspectPackage,
  libraryWeight,
  mergeMetro,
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
  --operations       Exercise Zustand, AsyncStorage and Video after their first host commit
  --library-archive=TGZ  Test a local package in place of one --only library
  --pair=DIR         With --operations, compare without/with a reviewed local companion pair
  --rnr=DIR          Pack this react-native-roku checkout and scan it (default: this checkout)
  --archive=TGZ      Scan this packed react-native-roku archive instead
  --only=a,b         Scan only these libraries (exact names); writes under the work directory
  --out=DIR          Where results.json and REPORT.md go (default: compatibility/library-scan)
  --label=NAME       Write results.NAME.json and REPORT.NAME.md instead (for a second scan)
  --compare=FILE     A results.json to compare against; the report gains a before/after section
  --work=DIR         Records, store and retained-consumer links (default: .local/library-scan)
  --resume           Reuse the finished libraries of an earlier run of the same archive
  --max-minutes=N    Stop starting libraries after N minutes (finish later with --resume)
  --min-free-gib=N   Stop when the disk has less free space (default 5, or RNR_SCAN_MIN_FREE_GIB)
  --bundler=NAME     esbuild (default) or metro: build through the Metro frontend. Metro results go to
                     results.metro.json and are merged into results.json next to them
  --top=N            Scan only the N most downloaded libraries (after --only)
  --no-render        Skip the render step (load the build output on the host runtime)
  --offline-render   Deny network access to all host renders (macOS sandbox-exec, default off)
  --dev-warnings     Also build the development profile and count its degradation warnings
                     (default with esbuild; --no-dev-warnings turns it off, Metro leaves it off)
  --render-timeout=SECONDS  Time limit for each render run (default 60)
  --timeout=SECONDS  Build time limit per library (default 240, Metro 480)
  --keep             Keep each scratch consumer (default: delete after recording the result)
  --store=DIR        Use a package store shared with other scans or checkouts (also RNR_SCAN_STORE).
                     A shared store is never pruned or deleted by the scan; keep Metro apart
  --keep-store       Keep the package store and this run's base install (default: prune after each library)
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
      "operations",
      "pair",
      "library-archive",
      "rnr",
      "archive",
      "only",
      "out",
      "label",
      "compare",
      "work",
      "bundler",
      "top",
      "no-render",
      "offline-render",
      "dev-warnings",
      "no-dev-warnings",
      "render-timeout",
      "resume",
      "max-minutes",
      "min-free-gib",
      "timeout",
      "keep",
      "keep-store",
      "store",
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

const probing = flag("operations");
if (
  args.some((arg) => arg.startsWith("--operations=")) ||
  (probing && (flag("no-render") || flag("refresh-data") || flag("resume"))) ||
  (args.some((arg) => arg.split("=")[0] === "--pair") &&
    (!option("pair") || !probing || option("archive") || option("rnr")))
)
  throw Error(
    "Use --operations with rendering and fresh inputs. --pair=DIR supplies both archives.",
  );
const probes = probing ? await import("./libraryOperations.mjs") : null;
const pair = option("pair") ? probes.readPair(resolve(option("pair"))) : null;
const scanDirectory = resolve(checkout, "compatibility/library-scan");
const listPath = resolve(scanDirectory, "libraries.json");
const libraryList = JSON.parse(readFileSync(listPath, "utf8"));
const bundler = option("bundler") ?? "esbuild";
if (!["esbuild", "metro"].includes(bundler)) {
  console.error(`--bundler is esbuild or metro, not ${bundler}\n\n${usage}`);
  process.exit(2);
}
const metroRun = bundler === "metro";
// A Metro run keeps its own files beside the esbuild ones and is merged into them.
const label = option("label") ?? (metroRun && !probing ? "metro" : undefined);
const only =
  option("only")?.split(",").filter(Boolean) ?? (probing ? Object.keys(probes.operations) : null);
if (probing && (!only.length || only.some((name) => !Object.hasOwn(probes.operations, name))))
  throw Error("Choose a library with an operation probe");
// A local library is an explicit input. Keep its bytes separate from catalog runs.
const subjectArgs = args.filter((arg) => arg.split("=")[0] === "--library-archive");
let localLibrary;
if (subjectArgs.length) {
  if (
    subjectArgs.length !== 1 ||
    !option("library-archive") ||
    only?.length !== 1 ||
    pair ||
    flag("resume") ||
    flag("refresh-data") ||
    flag("report-only")
  )
    throw Error(
      "Use --library-archive=TGZ with a single --only name and a fresh scan without --pair.",
    );
  const bytes = readFileSync(option("library-archive"));
  const result = spawnSync("tar", ["-xOzf", "-", "package/package.json"], {
    input: bytes,
    encoding: "utf8",
  });
  if (result.status !== 0)
    throw Error("Cannot read package/package.json from the library archive.");
  const { name, version } = JSON.parse(result.stdout);
  if (name !== only[0] || typeof version !== "string" || !version)
    throw Error("Library archive must match --only and have a version.");
  localLibrary = {
    bytes,
    identity: { name, version, sha256: createHash("sha256").update(bytes).digest("hex") },
  };
}
const top = option("top") ? Number(option("top")) : null;
if (top !== null && !(Number.isInteger(top) && top > 0)) {
  console.error(`--top is a positive whole number\n\n${usage}`);
  process.exit(2);
}
const renderOn = !flag("no-render");
const offlineRender = flag("offline-render");
if (args.some((value) => value.startsWith("--offline-render=")) || (offlineRender && !renderOn)) {
  console.error("--offline-render takes no value and requires rendering");
  process.exit(2);
}
const renderNetworkPolicy = offlineRender ? "macos-deny-network" : "host-default";
const devWarningsOn = renderOn && (flag("dev-warnings") || (!metroRun && !flag("no-dev-warnings")));
const work = resolve(option("work") ?? resolve(checkout, ".local/library-scan"));
const out = resolve(
  option("out") ??
    (probing ? resolve(work, "operations", bundler) : only ? resolve(work, "only") : scanDirectory),
);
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
  if (meta.operations)
    summary.operations = {
      passed: results.filter((row) => row.operation?.status === "passed").length,
      regressions: results
        .filter((row) => row.issues?.length)
        .map((row) => ({ name: row.name, issues: row.issues })),
      deviceQualified: false,
    };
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
  mergeCompanion(
    compareTo && compareResults(compareTo.results, previous.results),
    compareTo && labelsFor(compareTo.meta, previous.meta),
  );
  console.log(`Wrote ${reportPath}`);
  process.exit(0);
}

/**
 * The esbuild results (results.json) and the Metro results (results.metro.json) of one directory
 * are two runs of the same libraries. When both exist, results.json gains each library's Metro
 * class and the report shows it beside the esbuild one. Either run can come first.
 */
function mergeCompanion(comparison, comparisonLabels) {
  if (probing || (label && label !== "metro")) return;
  const basePath = resolve(out, "results.json");
  const metroPath = resolve(out, "results.metro.json");
  if (!existsSync(basePath) || !existsSync(metroPath)) return;
  const base = JSON.parse(readFileSync(basePath, "utf8"));
  const metro = JSON.parse(readFileSync(metroPath, "utf8"));
  const merged = mergeMetro(base.results, metro.results);
  base.results = merged;
  base.meta.metro = {
    scannedAt: metro.meta.scannedAt,
    libraryCount: metro.results.length,
    complete: metro.meta.complete,
    archiveSha256: metro.meta.rnr?.archiveSha256,
    sameArchive: metro.meta.rnr?.archiveSha256 === base.meta.rnr?.archiveSha256,
    renderNetworkPolicy: metro.meta.render?.networkPolicy ?? "host-default",
  };
  writeFileSync(basePath, JSON.stringify({ ...base, summary: summarize(merged) }, null, 2) + "\n");
  writeFileSync(
    resolve(out, "REPORT.md"),
    renderReport({ meta: base.meta, results: merged, comparison, comparisonLabels }),
  );
  formatFiles([basePath, resolve(out, "REPORT.md")]);
  console.log(`Merged the Metro results into ${relative(process.cwd(), basePath)}`);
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
      // A package the entry holds at a version its README asks for (a peer on an older major).
      if (library.hold?.includes(name) && library.versions[name]) continue;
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
const launchRender = createRenderLauncher(offlineRender);
mkdirSync(work, { recursive: true });
// A store given with --store or RNR_SCAN_STORE is shared, so several scans reuse each other's
// downloads. It is content addressed and also holds what other scans put there, so this scan
// neither prunes nor deletes it.
const sharedStore = option("store") ?? process.env.RNR_SCAN_STORE;
const store = sharedStore
  ? resolve(sharedStore)
  : resolve(work, metroRun ? "store-metro" : "store");
const ownStore = !sharedStore;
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
if (pair || option("archive")) {
  archive = pair?.archive ?? resolve(option("archive"));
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
const toolchain = JSON.parse(fromArchive("config/toolchain.json") ?? "{}");
const metroCohort = toolchain.optionalPackages?.metro ?? {};
if (metroRun && !Object.keys(metroCohort).length) {
  console.error("This react-native-roku archive lists no Metro tools in config/toolchain.json");
  process.exit(2);
}
// What the scanned runtime does with a native module or view asked for at import time.
const fallbacks = detectFallbacks(fromArchive);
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
  probing ? "operations-v1" : "isolated-v1",
  localLibrary?.identity.sha256 ?? "",
  `${archiveSha256}${metroRun ? "-metro" : ""}${renderOn ? "" : "-norender"}${devWarningsOn ? "" : "-nodev"}${offlineRender ? "-offline-render" : ""}`,
);
mkdirSync(recordsDirectory, { recursive: true });
const timeoutMs = Number(option("timeout") ?? (metroRun ? 480 : 240)) * 1000;
const renderTimeoutMs = Number(option("render-timeout") ?? 60) * 1000;

function appSource(library) {
  if (library.probe) return probes.operationSource(library.name);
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
  if (library.withCompanion) dependencies[pair.receipt.name] = "file:" + pair.companion;
  // The Metro frontend needs its tool cohort, as `react-native-roku init --bundler=metro` installs it.
  if (metroRun) Object.assign(dependencies, metroCohort);
  for (const name of library.packages) dependencies[name] = library.versions?.[name] ?? "latest";
  if (localLibrary && library.name === localLibrary.identity.name) {
    writeFileSync(resolve(directory, "subject.tgz"), localLibrary.bytes);
    dependencies[library.name] = "file:./subject.tgz";
  }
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
    `nodeLinker: hoisted\nautoInstallPeers: false\nstrictPeerDependencies: false\nminimumReleaseAge: 0\npackageImportMethod: ${packageImportMethod}\n`,
  );
  writeFileSync(
    resolve(directory, "roku.config.json"),
    JSON.stringify(
      {
        name: "LibraryScan",
        entry: "src/App.tsx",
        ...(library.withCompanion ? { trustedLibraries: pair.trustedLibraries } : {}),
        ...(metroRun ? { bundler: "metro" } : {}),
      },
      null,
      2,
    ),
  );
  if (metroRun)
    writeFileSync(
      resolve(directory, "babel.config.cjs"),
      'module.exports={presets:["@react-native/babel-preset"]};\n',
    );
  writeFileSync(resolve(directory, "src/App.tsx"), appSource(library));
}

const tail = (text, length = 1500) => String(text ?? "").slice(-length);
const directorySize = (path) => {
  const result = run("du", ["-sk", path]);
  return result.status === 0 ? Number(result.stdout.split("\t")[0]) * 1024 : null;
};

function createIsolatedScratch() {
  // Both TMPDIR and the shared /tmp can contain project files on CI.
  // Apply the same physical ancestor checks to the job's private directory.
  const candidates = [tmpdir(), process.env.RUNNER_TEMP];
  if (process.platform !== "win32") candidates.push("/tmp");
  for (const path of new Set(candidates.filter(Boolean))) {
    if (!existsSync(path)) continue;
    const parent = realpathSync(path);
    let directory = parent;
    for (;;) {
      if (
        ["node_modules", "package.json", "pnpm-workspace.yaml"].some((file) =>
          lstatSync(join(directory, file), { throwIfNoEntry: false }),
        )
      )
        break;
      if (directory === dirname(directory)) {
        return mkdtempSync(join(parent, "rnr-library-scan-"));
      }
      directory = dirname(directory);
    }
  }
  throw Error(
    "No isolated temporary directory for library scan consumers. Set TMPDIR outside any project.",
  );
}

/**
 * Disk is shared and tight. Packages are hardlinked from one store, so a consumer costs
 * almost nothing, but each library adds its packages to the store. The keeper is a
 * consumer that stays installed with the base packages, so `pnpm store prune` after each
 * library removes only that library's own packages and keeps the base.
 */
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
      `--package-import-method=${packageImportMethod}`,
      `--store-dir=${store}`,
      "--reporter=append-only",
    ],
    {
      cwd: keeper,
      timeout: 300_000,
      env: installEnv,
    },
  );
  if (installed.status !== 0) throw Error(`The base install failed:\n${tail(installed.stderr)}`);
}
/**
 * Warnings that every scan app prints, whatever the library (the runtime itself asks for a native
 * module while it starts). They come from building the development profile of the keeper app once
 * and running it, and are left out of each library's count so the count is the library's own.
 */
let baselineWarnings;
function ensureBaseline() {
  if (baselineWarnings || !devWarningsOn) return;
  baselineWarnings = new Set();
  const buildOut = resolve(keeper, "baseline-build.json");
  const harness = resolve(keeper, ".scan", "harness.mjs");
  runBuild(keeper, buildOut, [`--harness=${harness}`], "development");
  const build = existsSync(buildOut) ? JSON.parse(readFileSync(buildOut, "utf8")) : null;
  if (!build?.ok) return;
  const baseline = renderConsumer(keeper, build, [keeper, work]);
  for (const item of baseline.warnings ?? []) baselineWarnings.add(`${item.code}\n${item.message}`);
}
function pruneStore() {
  if (!ownStore) return directorySize(store);
  run("pnpm", ["store", "prune", `--store-dir=${store}`], { cwd: keeper, timeout: 120_000 });
  const bytes = directorySize(store);
  // Prune keeps what the keeper links. If the store still grew past the limit, start over.
  if (bytes && bytes > storeLimitMiB * 1048576) {
    rmSync(store, { recursive: true, force: true });
    rmSync(keeper, { recursive: true, force: true });
  }
  return bytes;
}
const storeLimitMiB = Number(option("store-limit-mib") ?? (metroRun ? 3000 : 1100));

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

/** Run the frontend build of a scratch consumer in a child process (see library-scan-build.mjs). */
function runBuild(directory, buildOut, extraArgs = [], profile = "production") {
  return run(
    process.execPath,
    [
      resolve(here, "library-scan-build.mjs"),
      `--consumer=${directory}`,
      `--out=${buildOut}`,
      `--profile=${profile}`,
      ...extraArgs,
    ],
    {
      cwd: directory,
      timeout: timeoutMs,
      killSignal: "SIGKILL",
      env: { ...consumerEnv, CI: "1", ROKU_JSON: "1" },
    },
  );
}

function renderConsumer(directory, build, roots) {
  return renderApplication(directory, build, roots, renderTimeoutMs, launchRender);
}

function scanLibrary(library) {
  const directory = resolve(
    consumers,
    slug(library.name) + (library.withCompanion ? "-companion" : ""),
  );
  rmSync(directory, { recursive: true, force: true });
  createConsumer(directory, library);
  const roots = [directory, scratch, work];
  const observation = {
    name: library.name,
    adapter: adapted.has(library.name),
    nativeLibrarySupport: registry.nativeLibrarySupport?.[library.name],
    fallbacks,
  };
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
          `--package-import-method=${packageImportMethod}`,
          `--store-dir=${store}`,
          "--reporter=append-only",
        ],
        {
          cwd: directory,
          timeout: 150_000,
          env: installEnv,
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
  let render = renderOn ? { status: "skipped", reason: "no build" } : null;
  let devWarnings = null;
  if (installed.status === 0) {
    const libraryRoot = resolve(directory, "node_modules", library.name);
    inspection = existsSync(libraryRoot) ? inspectPackage(libraryRoot) : null;
    if (localLibrary && inspection?.version !== localLibrary.identity.version)
      throw Error("Installed library version differs from the supplied archive.");
    const buildOut = resolve(directory, "scan-build.json");
    const harness = resolve(directory, ".scan", "harness.mjs");
    started = Date.now();
    const child = runBuild(
      directory,
      buildOut,
      renderOn ? [`--harness=${harness}`, ...(probing ? ["--operation=" + library.name] : [])] : [],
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
    if (Object.hasOwn(build.registrations ?? {}, library.name)) observation.adapter = false;
    observation.bundledPackage = observation.adapter
      ? null
      : Boolean(build.packages?.[library.name]);
    if (renderOn && build.ok) {
      started = Date.now();
      // What goes to the device: the production frontend output.
      render = renderConsumer(directory, build, roots);
      if (devWarningsOn && build.harness) {
        // Only a development build prints degradation warnings; count them from its run.
        const devOut = resolve(directory, "scan-build-dev.json");
        runBuild(directory, devOut, [], "development");
        const dev = existsSync(devOut) ? JSON.parse(readFileSync(devOut, "utf8")) : null;
        if (dev?.ok) {
          const run = renderConsumer(directory, { ...dev, harness: build.harness }, roots);
          const own = (run.warnings ?? []).filter(
            (item) => !baselineWarnings?.has(`${item.code}\n${item.message}`),
          );
          devWarnings = { count: own.length, warnings: own, status: run.status };
        } else devWarnings = { count: null, warnings: [], status: "build-failed" };
      }
      timings.renderMs = Date.now() - started;
    }
  }
  observation.build = build;
  observation.inspection = inspection;
  observation.importTime = importTime;
  const verdict = classify(observation);
  const outlook = library.roku;
  const advice = suggestFix({ ...verdict, name: library.name }, outlook);
  // A clean build whose app throws or hangs on the host runtime needs a look.
  if (advice.fix === "none" && ["throws", "timeout"].includes(render?.status))
    Object.assign(advice, {
      fix: "investigate",
      note: `The app ${render.status === "timeout" ? "never commits" : "throws"} on the host runtime: ${sanitize(render.message ?? "", roots).slice(0, 160)}`,
    });
  const errors = build && !build.ok ? parseBuildErrors(build.error) : null;
  const record = {
    name: library.name,
    category: library.category,
    tv: library.tv,
    weight: libraryWeight(library),
    ...(library.phoneOnly ? { phoneOnly: true } : {}),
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
          ...(probing ? { bundler: build.bundler } : {}),
          implementation: observation.adapter
            ? "adapter"
            : observation.bundledPackage
              ? "installed"
              : "unobserved",
          registration: build.registrations?.[library.name] ?? null,
          outputBytes: build.outputBytes ?? null,
          packages: Object.keys(build.packages ?? {}).length,
          nativeLibraries: (build.nativeLibraries ?? []).map((item) => item.name),
        }
      : null,
    ...(render
      ? {
          render: {
            status: render.status,
            ...(render.reason ? { reason: render.reason } : {}),
            ...(render.message != null ? { message: render.message, frame: render.frame } : {}),
            ...(render.status !== "skipped"
              ? { nodes: render.nodes, appText: render.appText }
              : {}),
            ...(render.rejections ? { rejections: render.rejections } : {}),
          },
        }
      : {}),
    ...(devWarnings
      ? {
          devWarnings: {
            count: devWarnings.count,
            codes: [...new Set(devWarnings.warnings.map((item) => item.code))],
            examples: devWarnings.warnings.slice(0, 3).map((item) => item.message.slice(0, 160)),
            ...(devWarnings.status !== "ok" ? { status: devWarnings.status } : {}),
          },
        }
      : {}),
    ...(peers.length ? { peersInstalled: peers } : {}),
    timings: { ...timings, total: Date.now() - startedLibrary },
  };
  if (probing) {
    record.operation = render?.operation ?? {
      status: "blocked",
      stage: build?.ok ? "render" : observation.install.ok ? "build" : "install",
      message: render?.message ?? record.reason,
    };
    record.selectedFiles = build?.selectedFiles ?? [];
    record.audit = build?.audit ?? null;
    record.provider =
      record.bundle?.registration?.providers?.join(", ") ||
      (observation.adapter ? "renderer" : null);
    if (record.operation.status !== "passed" && record.fix === "none") {
      record.fix = "investigate";
      record.fixNote = record.operation.message;
    }
  }
  record.scratchBytes = directorySize(directory);
  if (!keep) rmSync(directory, { recursive: true, force: true });
  return record;
}
let startedLibrary = Date.now();

// ---------------------------------------------------------------------- the scan
const candidates = libraryList.libraries.filter((item) => !only || only.includes(item.name));
const topNames = top
  ? new Set(
      [...candidates]
        .sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0) || a.name.localeCompare(b.name))
        .slice(0, top)
        .map((item) => item.name),
    )
  : null;
const selected = candidates.filter((item) => !topNames || topNames.has(item.name));
const missingOnly = (only ?? []).filter(
  (name) => !libraryList.libraries.some((item) => item.name === name),
);
if (missingOnly.length) {
  console.error(`Not in libraries.json: ${missingOnly.join(", ")}`);
  process.exit(2);
}
const scratch = createIsolatedScratch();
const keeper = resolve(scratch, "keeper");
const consumers = resolve(scratch, "consumers");
const retained = resolve(work, "scratch", basename(scratch));
const keep = flag("keep");
const keepStore = flag("keep-store");
try {
  mkdirSync(dirname(retained), { recursive: true });
  symlinkSync(scratch, retained, "junction");
} catch (error) {
  rmSync(scratch, { recursive: true });
  throw error;
}
process.on("exit", () => {
  if (!keepStore) rmSync(keeper, { recursive: true, force: true });
  if (!keep) rmSync(consumers, { recursive: true, force: true });
  if (existsSync(keeper) || existsSync(consumers)) {
    console.log(`Kept scan artifacts at ${retained} (physical path ${scratch})`);
  } else {
    rmSync(retained, { force: true });
    rmSync(scratch, { recursive: true, force: true });
  }
});
mkdirSync(store, { recursive: true });
const packageImportMethod = statSync(scratch).dev === statSync(store).dev ? "hardlink" : "copy";
const consumerEnv = { ...process.env, TMPDIR: scratch };
delete consumerEnv.NODE_PATH;
const installEnv = { ...consumerEnv, CI: "1", npm_config_ignore_scripts: "true" };
const freeScanGiB = () =>
  Math.min(freeGiB(scratch), freeGiB(work), freeGiB(existsSync(store) ? store : dirname(store)));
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
  `Scanning ${selected.length} libraries against react-native-roku ${rnrManifest.version}${commit ? ` (${commit.slice(0, 9)})` : ""}, ${freeScanGiB().toFixed(1)} GiB free`,
);
for (const [index, library] of selected.entries()) {
  const recordPath = resolve(recordsDirectory, `${slug(library.name)}.json`);
  if (flag("resume") && existsSync(recordPath)) continue;
  if (Date.now() > deadline) {
    stoppedFor = "time limit";
    break;
  }
  const free = freeScanGiB();
  if (free < minimumFree) {
    stoppedFor = `only ${free.toFixed(1)} GiB free (limit ${minimumFree} GiB)`;
    break;
  }
  startedLibrary = Date.now();
  let record;
  try {
    ensureKeeper();
    ensureBaseline();
    const subject = { ...library, probe: probing, versions: { ...library.versions } };
    if (pair?.pins[library.name]) subject.versions[library.name] = pair.pins[library.name];
    record = scanLibrary(subject);
    if (pair) {
      const control = record;
      record = scanLibrary({ ...subject, withCompanion: true });
      record.control = control;
    }
  } catch (error) {
    record = {
      name: library.name,
      category: library.category,
      tv: library.tv,
      weight: libraryWeight(library),
      ...(library.phoneOnly ? { phoneOnly: true } : {}),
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
  if (probing) {
    record.issues = probes.issuesFor(record, pair);
    console.log(library.name, record.operation?.status ?? "unverified", ...record.issues);
  }
  peakScratch = Math.max(peakScratch, record.scratchBytes ?? 0);
  if (!keepStore) peakStore = Math.max(peakStore, pruneStore() ?? 0);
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
  ...(localLibrary ? { libraryArchive: localLibrary.identity } : {}),
  scannedAt: new Date().toISOString().slice(0, 10),
  node: process.versions.node,
  ...(probing ? { operations: true, device: "unverified", pair: pair?.receipt ?? null } : {}),
  stage: "frontend",
  bundler,
  rnr: {
    version: rnrManifest.version,
    commit,
    branch,
    source,
    archiveSha256,
    fallbacks,
  },
  render: {
    enabled: renderOn,
    networkPolicy: renderOn ? renderNetworkPolicy : "not-run",
    evaluates: `the ${bundler} frontend build output (application.mjs, the production profile) mounted on the host test runtime (RecordingSceneGraph) in a Node process with file writes, child processes and native addons denied`,
    devWarnings: devWarningsOn,
    baselineWarnings: baselineWarnings?.size ?? null,
  },
  ...(top ? { top } : {}),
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
const comparisonLabels = compareTo && labelsFor(compareTo.meta, meta);
const summary = writeOutputs(meta, results, comparison, comparisonLabels);
mergeCompanion(comparison, comparisonLabels);
if (ownStore && !keepStore && (complete || stoppedFor === null))
  rmSync(store, { recursive: true, force: true });
console.log(
  `\n${results.length}/${selected.length} libraries in ${(seconds / 60).toFixed(1)} min; store ${meta.disk.storeMiB} MiB (largest after a prune ${meta.disk.peakStoreMiB} MiB), largest consumer ${meta.disk.largestConsumerMiB} MiB, ${freeScanGiB().toFixed(1)} GiB free`,
);
for (const [name, count] of Object.entries(summary.counts))
  console.log(`  ${name.padEnd(17)} ${count}`);
console.log(
  `Wrote ${relative(process.cwd(), resultsPath)} and ${relative(process.cwd(), reportPath)}`,
);
if (probing && (!results.length || results.some((row) => row.issues.length > 0)))
  process.exitCode = 1;
if (stoppedFor) {
  console.error(`Stopped early: ${stoppedFor}. Run again with --resume to continue.`);
  process.exit(stoppedFor === "time limit" ? 4 : 3);
}
