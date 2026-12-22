import { readFileSync, existsSync, accessSync, constants } from "node:fs";
import { resolve, dirname, delimiter } from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import toolchainPackages from "./toolchain.cjs";
import { registry } from "./registry.mjs";
import { expoOs } from "./expoPlatformName.mjs";

export const toolchain = Object.freeze(
  JSON.parse(readFileSync(new URL("../config/toolchain.json", import.meta.url))),
);
const buildProfiles = Object.freeze(
  Object.fromEntries(
    ["production", "development"].map((name) => [
      name,
      Object.freeze({
        name,
        development: name === "development",
        defines: Object.freeze({
          global: "globalThis",
          __DEV__: JSON.stringify(name === "development"),
          // Startup phase markers for benchmarks/startup.mjs (src/scene/performanceTrace.ts).
          __RNR_STARTUP_TRACE__: JSON.stringify(process.env.RNR_STARTUP_TRACE === "1"),
          "process.env.NODE_ENV": JSON.stringify(name),
          // Expo's Babel preset inlines this on every platform; Expo libraries read it.
          "process.env.EXPO_OS": JSON.stringify(expoOs),
          "process.env": JSON.stringify({ NODE_ENV: name }),
        }),
      }),
    ]),
  ),
);
/** React compilation profile; channel identity and deployment remain consumer policy. */
export function rokuBuildProfile(name = "production") {
  if (typeof name !== "string" || !Object.hasOwn(buildProfiles, name))
    throw Error("Choose Roku profile production or development");
  return buildProfiles[name];
}
const runtime = createRequire(import.meta.url);
const appReactRange = `~${toolchain.packages.react.replace(/\.\d+$/, ".0")}`;
const peerRanges = Object.freeze(
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).peerDependencies ?? {},
);
/** Whether a version is inside an exact, `~` or `^` range anchored at a reviewed version. */
export function acceptsVersion(range, version) {
  const parse = (value) => /^(\d+)\.(\d+)\.(\d+)$/.exec(value)?.slice(1).map(Number);
  const operator = /^[~^]/.test(range) ? range[0] : "";
  const floor = parse(range.slice(operator.length)),
    actual = parse(version);
  if (!operator || !floor || !actual) return range === version;
  const [major, minor, patch] = actual;
  if (major !== floor[0]) return false;
  if (minor !== floor[1]) return operator === "^" && floor[0] > 0 && minor > floor[1];
  return (
    patch >= floor[2] && (operator === "~" || floor[0] > 0 || floor[1] > 0 || patch === floor[2])
  );
}
/** Select the same React for the build, both bundlers and doctor. */
export function appReactSelection(root, rendererReact) {
  if (rendererReact === true) return { bundled: true, warning: null };
  let installed;
  try {
    installed = installedPackage(root, "react").version;
  } catch {
    return { bundled: rendererReact !== false, warning: null };
  }
  if (typeof installed !== "string" || acceptsVersion(appReactRange, installed))
    return { bundled: false, warning: null };
  const tested = toolchain.packages.react;
  if (rendererReact === undefined)
    return {
      bundled: true,
      warning: `This app uses React ${installed}, so the Roku build will use the renderer's React ${tested}.`,
    };
  const action = /^19\.2\./.test(installed)
    ? 'update React, set "rendererReact": true in roku.config.json, or use react-native-roku@rn-0.86'
    : 'update React or set "rendererReact": true in roku.config.json';
  return {
    bundled: false,
    warning: `This app uses React ${installed} and the Roku renderer is built for React ${tested}, so ${action}.`,
  };
}
export function supportedNode(version = process.versions.node) {
  const parts = version.replace(/^v/, "").split(".").map(Number);
  const floor = toolchain.node.minimum.split(".").map(Number);
  return (
    parts.length === 3 &&
    parts.every(Number.isInteger) &&
    parts[0] === toolchain.node.major &&
    (parts[1] > floor[1] || (parts[1] === floor[1] && parts[2] >= floor[2]))
  );
}
/** A Node newer than the tested major: allowed, with a warning, since the Roku SDK
 * requires only Node 24 or later. */
export function newerNode(version = process.versions.node) {
  const major = Number(version.replace(/^v/, "").split(".")[0]);
  return Number.isInteger(major) && major > toolchain.node.major;
}
export function executable(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
export function findCommand(name) {
  return (
    (process.env.PATH ?? "")
      .split(delimiter)
      .map((directory) => resolve(directory, name))
      .find(executable) ?? null
  );
}
export function findChromium() {
  const explicit = process.env.ROKU_TEST_CHROMIUM;
  if (explicit) return executable(explicit) ? explicit : null;
  return (
    [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/google-chrome",
      findCommand("google-chrome"),
      findCommand("chromium"),
    ].find((path) => path && executable(path)) ?? null
  );
}
// Initialization installs the TV alias. Existing apps can use either reviewed source.
export function checkMetroPackage(root, name) {
  const spec = toolchain.optionalPackages.metro[name];
  const choices = spec.startsWith("npm:") ? [spec.slice(4)] : [name + "@" + spec];
  if (name === "react-native")
    choices.push("react-native@" + registry.modules["react-native"].reactNativeVersion);
  const expected = choices.join(" or ");
  let manifest;
  try {
    manifest = installedPackage(root, name);
  } catch {
    throw Error(
      "Install the optional Metro tool cohort before using the Metro frontend: " + expected,
    );
  }
  const actual = manifest.name + "@" + manifest.version;
  if (!choices.includes(actual))
    throw Error("Review the Metro tool cohort: expected " + expected + ", found " + actual);
}

export function installedPackage(root, name) {
  try {
    return installedPackageAt(root, name);
  } catch (error) {
    // The SDK packages and the default font come with react-native-roku itself when the
    // application does not list them.
    const own = /^@(?:roku-sdk|expo-google-fonts)\//.test(name)
      ? toolchainPackages.toolchainManifest(root, name)
      : null;
    if (!own) throw error;
    return JSON.parse(readFileSync(own));
  }
}
function installedPackageAt(root, name) {
  const require = createRequire(resolve(root, "package.json"));
  let path;
  try {
    path = require.resolve(`${name}/package.json`);
  } catch {
    // Some SDK packages expose only subpaths, with neither a root entry nor
    // package.json exported. Read metadata through Node's package search paths.
    for (const directory of require.resolve.paths(name) ?? []) {
      const candidate = resolve(directory, name, "package.json");
      if (existsSync(candidate)) {
        path = candidate;
        break;
      }
    }
    if (path) return JSON.parse(readFileSync(path));
    let entry;
    try {
      entry = require.resolve(name);
    } catch (error) {
      if (error?.code !== "MODULE_NOT_FOUND") throw error;
      throw Error(`${name} is not installed here; run pnpm install in the app.`);
    }
    let directory = dirname(entry);
    while (directory !== dirname(directory)) {
      const candidate = resolve(directory, "package.json");
      if (existsSync(candidate) && JSON.parse(readFileSync(candidate)).name === name) {
        path = candidate;
        break;
      }
      directory = dirname(directory);
    }
  }
  if (!path) throw Error(`Cannot locate ${name}`);
  return JSON.parse(readFileSync(path));
}
/** The package manager a project uses: the nearest packageManager field or lockfile,
 * looking up from the app to its workspace root, else pnpm. */
export function projectPackageManager(root = process.cwd()) {
  for (let directory = resolve(root); ; directory = dirname(directory)) {
    try {
      const declared = JSON.parse(
        readFileSync(resolve(directory, "package.json"), "utf8"),
      ).packageManager;
      const name = typeof declared === "string" ? declared.split("@")[0] : undefined;
      if (["pnpm", "npm", "yarn", "bun"].includes(name)) return name;
    } catch {
      // No readable manifest here: lockfiles still say.
    }
    for (const [file, name] of [
      ["pnpm-lock.yaml", "pnpm"],
      ["yarn.lock", "yarn"],
      ["bun.lock", "bun"],
      ["bun.lockb", "bun"],
      ["package-lock.json", "npm"],
    ])
      if (existsSync(resolve(directory, file))) return name;
    if (dirname(directory) === directory) return "pnpm";
  }
}

function rendererPackage(name, bundledReact) {
  if (name === "react-reconciler" || (name === "react" && bundledReact))
    return runtime(`${name}/package.json`);
  if (name === "scheduler") {
    const reconciler = createRequire(runtime.resolve("react-reconciler/package.json"));
    return reconciler("scheduler/package.json");
  }
}

export function doctorEnvironment(root = process.cwd(), { browser = true, rendererReact } = {}) {
  const checks = [];
  const manager = projectPackageManager(root);
  const check = (name, work) => {
    try {
      const message = work();
      checks.push({ name, status: "passed", ...(message ? { message } : {}) });
    } catch (error) {
      checks.push({ name, status: "failed", message: error.message });
    }
  };
  check("Node", () => {
    if (newerNode())
      return `Node ${process.versions.node} is newer than the tested Node ${toolchain.node.minimum}; if a build fails, try Node ${toolchain.node.major}`;
    if (!supportedNode())
      throw Error(`Use Node ${toolchain.node.minimum} or later; found ${process.versions.node}`);
  });
  check("host OS", () => {
    if (!["darwin", "linux"].includes(process.platform))
      throw Error("Build/development qualification supports macOS and Linux");
  });
  check("package manager", () => {
    const result = spawnSync(manager, ["--version"], { encoding: "utf8", timeout: 10000 });
    const version = result.status === 0 ? result.stdout.trim() : undefined;
    if (manager !== "pnpm") {
      if (!version) throw Error(`This project uses ${manager}, which is not on PATH`);
      // npm, Yarn and Bun projects build the same way; pnpm is what the package is tested with.
      return `${manager} ${version}; tested with pnpm ${toolchain.pnpm}`;
    }
    if (version !== toolchain.pnpm) throw Error(`Use pnpm ${toolchain.pnpm}`);
    return `pnpm ${version}`;
  });
  for (const name of ["zip", "unzip", "tar"])
    check(name, () => {
      if (!findCommand(name)) throw Error(`Install ${name} and add it to PATH`);
    });
  if (browser)
    check("Chromium", () => {
      const path = findChromium();
      if (!path) throw Error("Install Chrome/Chromium or set ROKU_TEST_CHROMIUM to its executable");
      return path;
    });
  const react = appReactSelection(root, rendererReact);
  for (const [name, version] of Object.entries(toolchain.packages)) {
    if (name === "react" && react.warning) {
      checks.push({ name, status: "warning", message: react.warning });
      continue;
    }
    check(name, () => {
      const installed =
        rendererPackage(name, react.bundled)?.version ?? installedPackage(root, name).version;
      const range = name === "react" ? appReactRange : peerRanges[name];
      if (!range && installed !== version)
        throw Error(`Expected ${name}@${version}; reinstall the pinned graph`);
      if (range && !acceptsVersion(range, installed))
        throw Error(`Install ${name}@${range}; found ${installed}`);
      if (installed !== version) return `${installed} is within ${range}; tested with ${version}`;
    });
  }
  check("node_modules layout", () => {
    // The SDK build resolves its own dependencies from the app root.
    let reachable = true;
    try {
      installedPackage(root, "@roku-sdk/interfaces");
    } catch {
      reachable = false;
    }
    if (!reachable && manager === "yarn")
      throw Error(
        "The Roku SDK packages need Yarn's node-modules linker. Set nodeLinker: node-modules in .yarnrc.yml and run yarn install.",
      );
    if (!reachable)
      throw Error(
        "The Roku SDK's own packages are not installed at the app root. With pnpm, set nodeLinker: hoisted in pnpm-workspace.yaml and install again.",
      );
  });
  return {
    status: checks.every((value) => value.status !== "failed") ? "passed" : "failed",
    checks,
    deviceQualified: false,
  };
}
