// The north-star apps: unmodified open-source React Native and Expo TV apps that
// this package should build for Roku. `compatibility/north-star/apps.json` names
// each app, its commit and license; this script reproduces the measurement.
//
//   pnpm north-star fetch   [--app=ID]   clone each app at its pinned commit
//   pnpm north-star install [--app=ID]   install its dependencies with scripts off
//   pnpm north-star overlay [--app=ID]   put this checkout's packed react-native-roku in its node_modules
//   pnpm north-star build   [--app=ID]   build the Roku channel and record the result
//   pnpm north-star render  [--app=ID]   mount the production bundle on RecordingSceneGraph
//   pnpm north-star journey [--app=ID] [--device-timing[=FILE]]   replay focus-checked host journeys
//   pnpm north-star all     [--app=ID]   fetch, install, overlay, build and render
//
// Downloaded code is untrusted. Run builds and renders under OS network isolation.
// The render loads the app in a separate Node permission sandbox. Install scripts are off and
// the only file added to an app is its roku.config.json (kept in this repository).
// Options: --probe=ttf-empty,js-jsx (overlay: apply known workarounds to the overlay's copy,
// see `probes`), --root=DIR (default: .local/north-star-apps of the main checkout), --min-free-gib=N (default 29).
import { journeyTiming } from "./journeyTiming.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/**
 * Apps are large, so every worktree of this repository shares the main checkout's
 * (gitignored) .local/north-star-apps instead of cloning its own.
 */
export function defaultAppsRoot(root = repositoryRoot) {
  try {
    const common = execFileSync(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
    return join(dirname(common), ".local/north-star-apps");
  } catch {
    return join(root, ".local/north-star-apps");
  }
}

export const dataDirectory = join(repositoryRoot, "compatibility/north-star");

export function loadApps(file = join(dataDirectory, "apps.json")) {
  const document = JSON.parse(readFileSync(file, "utf8"));
  for (const app of document.apps) {
    for (const key of ["id", "url", "commit", "license", "appDir", "install"])
      if (!app[key]) throw Error(`north-star app ${app.id ?? "?"} lacks ${key}`);
    if (!/^[0-9a-f]{40}$/.test(app.commit)) throw Error(`${app.id}: commit must be a full SHA`);
    if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(app.url))
      throw Error(`${app.id}: url must be a github.com repository`);
  }
  return document.apps;
}

/** The command that installs an app's dependencies, with every lifecycle script off. */
export function installCommand(app, root = defaultAppsRoot()) {
  const { tool, version, args } = app.install;
  if (tool === "npm")
    return { command: "npm", args: [...args], env: { npm_config_ignore_scripts: "true" } };
  if (tool === "yarn" && /^1\./.test(version))
    return {
      command: "corepack",
      args: [
        `yarn@${version}`,
        ...args,
        "--frozen-lockfile",
        "--ignore-scripts",
        "--non-interactive",
      ],
      env: {
        COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
        COREPACK_ENABLE_AUTO_PIN: "0",
        YARN_IGNORE_SCRIPTS: "true",
      },
    };
  if (tool === "yarn")
    return {
      command: "corepack",
      args: [`yarn@${version}`, ...args],
      env: {
        COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
        COREPACK_ENABLE_AUTO_PIN: "0",
        YARN_ENABLE_SCRIPTS: "false",
        YARN_ENABLE_TELEMETRY: "0",
        YARN_ENABLE_IMMUTABLE_INSTALLS: "true",
        YARN_ENABLE_GLOBAL_CACHE: "true",
        YARN_INSTALL_STATE_PATH: join(root, "_yarn-install-state", app.id + ".gz"),
      },
    };
  throw Error(`${app.id}: unknown install tool ${tool}`);
}

export const paths = (app, root) => {
  const checkout = join(root, app.id);
  return { checkout, appDirectory: resolve(checkout, app.appDir) };
};

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 256 << 20, ...options });
  // A command that could not start has no output; keep the reason where callers read it.
  if (result.error) result.stderr = `${result.stderr ?? ""}${result.error.message}\n`;
  result.stderr ??= "";
  result.stdout ??= "";
  return result;
};

function freeGiB() {
  const stats = statfsSync("/");
  return (stats.bavail * stats.bsize) / 2 ** 30;
}

function requireDisk(minimum) {
  const free = freeGiB();
  if (free < minimum)
    throw Error(
      `Only ${free.toFixed(1)} GiB free; this needs ${minimum} GiB. Free some disk first.`,
    );
}

export function fetchApp(app, root, log = console.log) {
  const { checkout } = paths(app, root);
  if (!existsSync(join(checkout, ".git"))) {
    mkdirSync(checkout, { recursive: true });
    const git = (...args) => execFileSync("git", args, { cwd: checkout, stdio: "pipe" });
    git("init", "-q");
    git("remote", "add", "origin", app.url);
    log(`fetch ${app.id} ${app.commit.slice(0, 9)}`);
    git("fetch", "-q", "--depth", "1", "origin", app.commit);
    git("checkout", "-q", "--detach", "FETCH_HEAD");
  }
  const head = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: checkout,
    encoding: "utf8",
  }).trim();
  if (head !== app.commit) throw Error(`${app.id} is at ${head}, not the pinned ${app.commit}`);
  const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: checkout, encoding: "utf8" })
    .split("\n")
    .filter(
      (line) =>
        line &&
        line !==
          `?? ${relative(checkout, join(paths(app, root).appDirectory, "roku.config.json"))}` &&
        !/^\?\? (?:.*\/)?(?:node_modules|\.roku|dist)\/?$/.test(line),
    );
  return { head, modified: dirty };
}

export function installApp(app, root, minFree, log = console.log) {
  requireDisk(minFree);
  const { checkout } = paths(app, root);
  const plan = installCommand(app, root);
  if (plan.env.YARN_INSTALL_STATE_PATH)
    mkdirSync(dirname(plan.env.YARN_INSTALL_STATE_PATH), { recursive: true });
  log(`install ${app.id}: ${plan.command} ${plan.args.join(" ")}`);
  const result = run(plan.command, plan.args, {
    cwd: checkout,
    env: { ...process.env, CI: "1", ...plan.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0)
    throw Error(
      `install failed (${result.status}):\n${(result.stderr || result.stdout).slice(-2500)}`,
    );
}

/** Pack this checkout once and return the archive. */
export function packRnr(rnr, root, log = console.log) {
  mkdirSync(join(root, "_rnr"), { recursive: true });
  const archive = join(root, "_rnr", "react-native-roku.tgz");
  rmSync(archive, { force: true });
  log(`pack ${rnr}`);
  const packed = run("pnpm", ["pack", "--out", archive], {
    cwd: rnr,
    env: { ...process.env, CI: "1" },
  });
  if (packed.status !== 0)
    throw Error(`pnpm pack failed:\n${(packed.stderr || packed.stdout).slice(-1500)}`);
  return archive;
}

/**
 * Give the app the package the way an installed one looks: its files in
 * node_modules/react-native-roku and the package's own dependencies (esbuild,
 * the Roku SDK, React 19.2.x) beside them. Nothing in the app's package.json or
 * lockfile changes. The package's dependencies are the owner's chosen toolchain, so
 * both installs disable lifecycle scripts.
 */
export function overlayRnr(app, root, archive, log = console.log) {
  const { appDirectory } = paths(app, root);
  const target = join(appDirectory, "node_modules/react-native-roku");
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const unpacked = run("tar", ["-xzf", archive, "-C", target, "--strip-components=1"]);
  if (unpacked.status !== 0) throw Error(`could not unpack ${archive}`);
  // What `react-native-roku add` puts in a consumer's package.json: the Roku SDK build
  // resolves these from the app root, so they are linked there below.
  const starter = JSON.parse(
    readFileSync(join(target, "examples/hello-roku/package.template.json"), "utf8"),
  );
  const toolchain = Object.entries({ ...starter.dependencies, ...starter.devDependencies }).filter(
    ([name]) => /^@roku-sdk\/|^@expo-google-fonts\/|^@types\/node$/.test(name),
  );
  const manifestPath = join(target, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const peers = manifest.peerDependencies;
  // This copy is only an install target: make the toolchain ordinary dependencies, and
  // drop the package's own development dependencies, which `--omit=dev` would skip anyway.
  manifest.dependencies = { ...manifest.dependencies, ...Object.fromEntries(toolchain) };
  delete manifest.devDependencies;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  log(`overlay ${app.id}: install the package's own dependencies`);
  const env = { ...process.env, CI: "1" };
  const installed = run(
    "npm",
    [
      "install",
      "--omit=dev",
      "--no-audit",
      "--no-fund",
      "--no-package-lock",
      "--no-save",
      "--ignore-scripts",
      // Peers are not installed for us: rnr's optional peers (react-native-url-polyfill
      // and others) would pull a whole React Native. Its two real peers are named here.
      "--legacy-peer-deps",
      `react@${peers.react}`,
      `esbuild@${peers.esbuild}`,
    ],
    { cwd: target, env },
  );
  if (installed.status !== 0)
    throw Error(`overlay install failed:\n${(installed.stderr || installed.stdout).slice(-2000)}`);
  // The SDK tooling's only install script makes its bundled binaries executable;
  // this is the owner's toolchain, so run it (and nothing else) by hand.
  const permissions = join(target, "node_modules/@roku-sdk/tooling/scripts/fix-perms.mjs");
  if (existsSync(permissions))
    run(process.execPath, [permissions], { cwd: dirname(dirname(permissions)), env });
  for (const scope of ["@roku-sdk", "@expo-google-fonts"]) {
    const link = join(appDirectory, "node_modules", scope);
    if (!existsSync(link)) symlinkSync(join("react-native-roku/node_modules", scope), link);
  }
  const config = join(dataDirectory, app.id, "roku.config.json");
  cpSync(config, join(appDirectory, "roku.config.json"));
}

/**
 * Workarounds for gaps in this checkout, applied to the overlay's copy of the build
 * (never to the app, never to this checkout). A build that needs one is a probe: it
 * shows what comes after the gap, and the report names the gap. The anchor is the line
 * `nodePaths: [...]` in build/project.mjs.
 */
export const probes = {
  "ttf-empty": { loader: ['".ttf": "empty"'], gap: "A: no esbuild loader for .ttf files" },
  "require-condition": {
    edit: [
      {
        file: "build/esbuild.mjs",
        from: '["roku", "import", "default"]',
        to: '["roku", "default"]',
      },
    ],
    gap: 'A: require() resolves through the "import" condition, so a CJS caller gets a namespace object',
  },
  "js-jsx": { loader: ['".js": "jsx"'], gap: "A: JSX syntax in .js files of dependencies" },
};

export function applyProbes(app, root, names, log = console.log) {
  if (!names.length) return;
  const unknown = names.filter((name) => !probes[name]);
  if (unknown.length)
    throw Error(`unknown probe ${unknown.join(", ")} (known: ${Object.keys(probes).join(", ")})`);
  const overlay = join(paths(app, root).appDirectory, "node_modules/react-native-roku");
  const edit = (relative, change) => {
    const target = join(overlay, relative);
    const text = readFileSync(target, "utf8");
    const next = change(text);
    if (next === null) throw Error(`${target} does not have the text a probe changes`);
    writeFileSync(target, next);
  };
  for (const { file, from, to } of names.flatMap((name) => probes[name].edit ?? []))
    edit(file, (text) => (text.includes(from) ? text.replace(from, to) : null));
  const loaders = names.flatMap((name) => probes[name].loader ?? []);
  if (loaders.length) {
    const anchor = 'nodePaths: [resolve(root, "node_modules")],';
    edit("build/project.mjs", (text) =>
      text.includes(anchor)
        ? text.replace(anchor, `${anchor}\n        loader: { ${loaders.join(", ")} },`)
        : null,
    );
  }
  log(`probe ${app.id}: ${names.map((name) => `${name} (${probes[name].gap})`).join("; ")}`);
}

/** Build the channel with the overlay's CLI. Returns what happened. */
export function buildApp(app, root, log = console.log) {
  const { appDirectory } = paths(app, root);
  const cli = join(appDirectory, "node_modules/react-native-roku/bin/react-native-roku.mjs");
  if (!existsSync(cli))
    throw Error(`${app.id} has no overlay; run: pnpm north-star overlay --app=${app.id}`);
  log(`build ${app.id}`);
  const started = Date.now();
  const result = run(process.execPath, [cli, "build", "--profile=production"], {
    cwd: appDirectory,
    env: { ...process.env, ROKU_JSON: "1", CI: "1" },
    timeout: 25 * 60_000,
  });
  const zip = join(appDirectory, "dist/roku-app.zip");
  return {
    ok: result.status === 0 && existsSync(zip),
    status: result.status,
    seconds: Math.round((Date.now() - started) / 1000),
    zip: existsSync(zip) ? zip : null,
    output: ((result.stderr || "") + (result.stdout || "")).split("\n").slice(-60).join("\n"),
  };
}

function option(name, argv = process.argv) {
  return argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
}

export async function main(argv = process.argv.slice(2)) {
  const step = argv.find((value) => !value.startsWith("--")) ?? "help";
  const steps = {
    fetch: ["fetch"],
    install: ["install"],
    overlay: ["overlay"],
    build: ["build"],
    render: ["render"],
    journey: ["journey"],
    all: ["fetch", "install", "overlay", "build", "render"],
  };
  if (!steps[step]) {
    console.log(
      readFileSync(fileURLToPath(import.meta.url), "utf8")
        .split("\n")
        .slice(0, 18)
        .join("\n")
        .replace(/^\/\/ ?/gm, ""),
    );
    return step === "help" ? 0 : 2;
  }
  const journeyNames = argv
    .filter((arg) => arg.startsWith("--journey="))
    .map((arg) => arg.slice("--journey=".length));
  if (
    journeyNames.length &&
    (step !== "journey" || !option("app", argv) || journeyNames.some((name) => !name))
  )
    throw Error("--journey needs one app and a named host journey");
  const timingFile = option("device-timing", argv);
  const timed = argv.includes("--device-timing") || timingFile !== undefined;
  if (timed && step !== "journey") throw Error("--device-timing needs a host journey");
  if (timingFile === "") throw Error("--device-timing= needs a timing JSON file");
  const deviceTiming = timed
    ? journeyTiming(timingFile ? JSON.parse(readFileSync(resolve(timingFile), "utf8")) : {})
    : undefined;
  const hostFixture = option("host-fixture", argv);
  if (
    hostFixture !== undefined &&
    (!/^[a-z0-9-]+$/.test(hostFixture) ||
      !["render", "journey"].includes(step) ||
      !option("app", argv))
  )
    throw Error("--host-fixture needs one app, a render or journey, and a fixture name");
  const root = resolve(option("root", argv) ?? defaultAppsRoot());
  const minFree = Number(option("min-free-gib", argv) ?? 29);
  const only = option("app", argv);
  const apps = loadApps().filter((app) => !only || app.id === only);
  if (!apps.length) throw Error(`no north-star app named ${only}`);
  let archive;
  let failed = 0;
  for (const app of apps) {
    for (const name of steps[step]) {
      try {
        if (name === "fetch") fetchApp(app, root);
        if (name === "install") installApp(app, root, minFree);
        if (name === "overlay") {
          overlayRnr(app, root, (archive ??= packRnr(repositoryRoot, root)));
          applyProbes(app, root, (option("probe", argv) ?? "").split(",").filter(Boolean));
        }
        if (name === "render" || name === "journey") {
          const { buildRenderHarness, renderApplication } = await import("./hostRender.mjs");
          const { appDirectory } = paths(app, root);
          const application = join(appDirectory, ".roku/src/generated/application.mjs");
          if (!existsSync(application))
            throw Error("No production bundle to render; build the app first");
          const harness = join(appDirectory, ".roku", `north-star-host-${randomUUID()}.mjs`);
          const { readRokuConfig } = await import("../build/project.mjs");
          const config = readRokuConfig(appDirectory);
          const hostStorage = hostFixture
            ? JSON.parse(
                readFileSync(
                  join(dataDirectory, app.id, "host-fixtures", hostFixture + ".json"),
                  "utf8",
                ),
              )
            : undefined;
          const journeys =
            name === "journey"
              ? JSON.parse(readFileSync(join(dataDirectory, app.id, "journeys.json"), "utf8"))
              : undefined;
          if (journeys && hostStorage?.journeys) {
            for (const [id, definition] of Object.entries(hostStorage.journeys)) {
              if (Object.hasOwn(journeys.journeys, id))
                throw Error(`Duplicate host fixture journey: ${id}`);
              journeys.journeys[id] = definition;
            }
          }
          let result;
          try {
            await buildRenderHarness(appDirectory, harness, {
              config: {
                ...(journeyNames.length ? { journeyNames } : {}),
                ...(deviceTiming ? { deviceTiming } : {}),
                ...(hostStorage ? { hostStorage } : {}),
                viewport: config.viewport,
                fonts: config.fonts,
                labFocus: config.labFocus,
                focusEngine: config.focusEngine,
              },
              journeys,
            });
            result = renderApplication(appDirectory, { application, harness }, [
              appDirectory,
              root,
            ]);
          } finally {
            rmSync(harness, { force: true });
          }
          console.log(
            JSON.stringify({
              app: app.id,
              commit: app.commit,
              ...(hostFixture ? { hostFixture } : {}),
              ...(deviceTiming ? { deviceTiming } : {}),
              render: result,
            }),
          );
          if (
            result.status !== "ok" ||
            result.rejections > 0 ||
            (journeys &&
              (!result.journeys?.length || result.journeys.some((j) => j.status !== "passed")))
          )
            failed++;
        }
        if (name === "build") {
          const result = buildApp(app, root);
          console.log(
            `${app.id}: ${result.ok ? "built " + result.zip : "FAILED (" + result.status + ")"} in ${result.seconds} s`,
          );
          if (!result.ok) {
            console.log(result.output);
            failed++;
            break;
          }
        }
      } catch (error) {
        console.error(`${app.id} ${name}: ${error.message}`);
        failed++;
        break;
      }
    }
  }
  return failed ? 1 : 0;
}

if (import.meta.main) process.exitCode = await main();
