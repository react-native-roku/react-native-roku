// Finding and building an app that lives inside this checkout (examples/*).
// The build is the package's own CLI, run from the app directory like any
// consumer would. An example has no node_modules of its own, so it gets a small
// gitignored `node_modules`: links to this checkout's dependencies and
// `react-native-roku` itself.
//
// For the browser preview that is a link to the checkout, so an edit to the
// renderer shows up on reload. For a device build it is a copy of the package
// files (without tests), because the Roku SDK step type-checks whatever it finds
// outside node_modules, and the renderer's source does not pass that check; a
// consumer's installed copy never faces it.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * A north-star app (see compatibility/north-star/apps.json): one that lives outside
 * this checkout, or in a `.local/north-star-apps` folder. It has its own installed
 * node_modules, which the lab must never replace with links, and its journeys live
 * beside the app list because the app itself stays unmodified. Anything else, such as
 * an example or a copy of one made in a scratch folder, gets the checkout's links.
 */
export const isExternalApp = (dir, root = repositoryRoot) => {
  const path = resolve(dir);
  const inside = path.startsWith(resolve(root) + sep);
  return !inside || path.includes(`${sep}.local${sep}north-star-apps${sep}`);
};

/** The journeys file kept in compatibility/north-star for an app directory, or null. */
export function northStarJourneys(dir, root = repositoryRoot) {
  const listPath = join(root, "compatibility/north-star/apps.json");
  if (!existsSync(listPath)) return null;
  for (const app of JSON.parse(readFileSync(listPath, "utf8")).apps ?? []) {
    const suffix = join("/", app.id, app.appDir);
    const file = join(root, "compatibility/north-star", app.id, "journeys.json");
    if (resolve(dir).endsWith(suffix) && existsSync(file)) return file;
  }
  return null;
}

export function resolveApp(path, root = repositoryRoot) {
  const dir = resolve(root, path);
  const configPath = join(dir, "roku.config.json");
  if (!existsSync(configPath))
    throw Error(`${dir} has no roku.config.json; pass --app=examples/<name>`);
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const own = join(dir, "journeys.json");
  const external = isExternalApp(dir, root);
  return {
    dir,
    external,
    name: config.name ?? dir.split("/").pop(),
    displayName: config.displayName ?? config.name,
    config,
    journeys: external && !existsSync(own) ? (northStarJourneys(dir, root) ?? own) : own,
  };
}

function link(target, path) {
  try {
    if (lstatSync(path).isSymbolicLink() && readlinkSync(path) === target) return;
    rmSync(path, { recursive: true, force: true });
  } catch {
    // Nothing there yet.
  }
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path);
}

const newestSource = (directory) => {
  let newest = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) newest = Math.max(newest, newestSource(path));
    else if (!/\.test\.[cm]?[jt]sx?$/.test(entry.name))
      newest = Math.max(newest, statSync(path).mtimeMs);
  }
  return newest;
};

/**
 * The SDK step of a build type-checks the renderer's source unless the package
 * ships declarations, as an installed one does. Build `dist/types` when it is
 * missing or older than the source (about a minute), and leave it otherwise.
 */
export async function ensureDeclarations(root = repositoryRoot, log = () => {}) {
  const stamp = join(root, "dist/.lab-declarations");
  const built =
    existsSync(stamp) && existsSync(join(root, "dist/types")) ? statSync(stamp).mtimeMs : 0;
  const manifestTime = statSync(join(root, "package.json")).mtimeMs;
  if (built > Math.max(newestSource(join(root, "src")), manifestTime)) return false;
  log("build the package declarations (dist/types)");
  const { buildDeclarations } = await import(
    pathToFileURL(join(root, "scripts/declarations.mjs")).href
  );
  buildDeclarations(root);
  writeFileSync(stamp, new Date().toISOString() + "\n");
  utimesSync(stamp, new Date(), new Date());
  return true;
}

/** The package files a consumer's install holds, as listed in package.json "files", without tests. */
export function copyPackage(root, destination) {
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const wanted = new Set(["package.json", "tsconfig.consumer.json"]);
  for (const entry of manifest.files ?? [])
    if (!/^(?:docs|examples)\b|\.md$|^LICENSE$|^provenance\.json$/.test(entry)) wanted.add(entry);
  for (const entry of wanted) {
    if (!existsSync(join(root, entry))) continue;
    cpSync(join(root, entry), join(destination, entry), {
      recursive: true,
      filter: (source) => !/\.test\.(?:ts|tsx|mjs|cjs)$/.test(source),
    });
  }
}

/** Make `<app>/node_modules` resolve what a build needs. Safe to repeat. */
export function ensureAppLinks(appDir, root = repositoryRoot, { copy = false } = {}) {
  const modules = join(appDir, "node_modules");
  const created = [];
  // Every top-level package of this checkout's hoisted install: the package copy
  // resolves its own dependencies from here, as it would from a consumer's tree.
  for (const name of readdirSync(join(root, "node_modules"))) {
    if (name.startsWith(".") || name === "react-native-roku") continue;
    link(join(root, "node_modules", name), join(modules, name));
    created.push(name);
  }
  if (copy) {
    rmSync(join(modules, "react-native-roku"), { recursive: true, force: true });
    copyPackage(root, join(modules, "react-native-roku"));
    // The generated entry (.roku/src/generated/application-entry.ts) imports
    // `react-native-roku/*`. A file inside this checkout belongs to the checkout's own
    // package ("react-native-roku"), so esbuild resolves such an import to the checkout's
    // src through the package's self-reference, not to the copy in node_modules, and the
    // bundle holds two copies of the renderer ("RN primitives must render inside a Roku
    // native root"). The project build writes this package.json itself, but only after
    // the frontend bundle, so the first build in a clean tree needs it written first.
    mkdirSync(join(appDir, ".roku"), { recursive: true });
    writeFileSync(
      join(appDir, ".roku/package.json"),
      JSON.stringify({ name: "roku-generated-host", private: true, type: "module" }),
    );
  } else link(root, join(modules, "react-native-roku"));
  return created;
}

const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

function git(args, cwd) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

/** Build the channel ZIP with the package CLI. Returns the ZIP and what it was built from. */
export async function buildApp(
  app,
  { profile = "production", root = repositoryRoot, log = () => {}, trace = false } = {},
) {
  if (app.external) {
    if (!existsSync(join(app.dir, "node_modules/react-native-roku/bin/react-native-roku.mjs")))
      throw Error(
        `${app.dir} has no react-native-roku overlay; run: pnpm north-star overlay --app=<id>`,
      );
  } else {
    await ensureDeclarations(root, log);
    ensureAppLinks(app.dir, root, { copy: true });
  }
  const started = Date.now();
  log(`build ${app.name} (${profile} profile)`);
  // Run the copy's CLI, as a consumer runs its installed one, so one runtime is used throughout.
  const cli = join(app.dir, "node_modules/react-native-roku/bin/react-native-roku.mjs");
  const result = spawnSync(process.execPath, [cli, "build", `--profile=${profile}`], {
    cwd: app.dir,
    encoding: "utf8",
    env: { ...process.env, ROKU_JSON: "1", ...(trace ? { RNR_PERF_TRACE: "1" } : {}) },
    maxBuffer: 64 << 20,
  });
  if (result.status !== 0)
    throw Error(
      `The build failed (${result.status}):\n${(result.stderr || result.stdout).split("\n").slice(-25).join("\n")}`,
    );
  let zip;
  try {
    zip = JSON.parse(result.stdout.trim().split("\n").pop()).zip;
  } catch {
    zip = null;
  }
  zip = zip
    ? resolve(app.dir, zip)
    : join(
        app.dir,
        profile === "development" ? "dist/roku-app-development.zip" : "dist/roku-app.zip",
      );
  if (!existsSync(zip)) throw Error(`The build reported success but ${zip} does not exist`);
  return { ...describeBuild(zip, root), profile, buildMs: Date.now() - started };
}

/** What a channel ZIP is, and the checkout it is taken to come from. */
export function describeBuild(zip, root = repositoryRoot) {
  return {
    zip,
    profile: "given",
    buildMs: null,
    zipSha256: sha256(zip),
    commit: git(["rev-parse", "HEAD"], root),
    dirty: Boolean(
      git(["status", "--porcelain", "--", "src", "examples", "native", "build"], root),
    ),
  };
}
