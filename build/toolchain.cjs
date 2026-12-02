"use strict";
// Where a build finds the Roku SDK packages (`@roku-sdk/*`) and the default font
// package. An application that lists them uses its own copy. One that does not,
// because adding Roku means adding only `react-native-roku`, uses the copy that
// react-native-roku installed for itself, so no application `package.json` edit is needed.
const { createRequire } = require("node:module");
const {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
} = require("node:fs");
const { dirname, resolve } = require("node:path");

const packageRoot = resolve(__dirname, "..");
const ownRequire = createRequire(resolve(packageRoot, "package.json"));
/** Scopes whose packages the SDK stage reads from beside the generated host. */
const scopes = Object.freeze(["@roku-sdk", "@expo-google-fonts"]);

/** The `package.json` of `name` as `from` finds it, also for packages that export only subpaths. */
function manifestFrom(from, name) {
  try {
    return from.resolve(`${name}/package.json`);
  } catch {}
  for (const directory of from.resolve.paths(name) ?? []) {
    const candidate = resolve(directory, name, "package.json");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** The `package.json` of `name`: the application's copy, else react-native-roku's own, else null. */
function toolchainManifest(root, name) {
  return (
    manifestFrom(createRequire(resolve(root, "package.json")), name) ??
    manifestFrom(ownRequire, name)
  );
}
/** The directory of `name` (see `toolchainManifest`), or null. */
function toolchainDirectory(root, name) {
  const manifest = toolchainManifest(root, name);
  return manifest ? dirname(manifest) : null;
}
/** A `require` that loads `name`'s own dependencies, e.g. the SDK tooling's `sharp`. */
function toolchainRequire(root, name) {
  const manifest = toolchainManifest(root, name);
  if (!manifest) throw Error(`${name} is not installed; install react-native-roku's dependencies.`);
  // From the real location, so a linked package finds its own dependencies.
  return createRequire(realpathSync(manifest));
}
/** Resolves a file in a package as the application would, else from react-native-roku's own install. */
function resolveToolchainFile(root, specifier) {
  try {
    return createRequire(resolve(root, "package.json")).resolve(specifier);
  } catch (error) {
    if (error?.code !== "MODULE_NOT_FOUND") throw error;
    return ownRequire.resolve(specifier);
  }
}

/**
 * Makes the packages the application cannot see reachable from the generated host. The SDK
 * build runs inside `directory` and resolves `@roku-sdk/*` (and the TypeScript `extends`)
 * upward from there, so each package that react-native-roku has and the application lacks
 * is linked into `directory/node_modules`. Nothing is linked when the application has them
 * all, and the application's own files are never touched. Returns the names linked.
 */
function linkToolchain(root, directory) {
  const applicationRequire = createRequire(resolve(root, "package.json"));
  const linked = [];
  for (const scope of scopes) {
    // The scope directory that holds react-native-roku's own copies.
    let source;
    for (const base of ownRequire.resolve.paths(`${scope}/x`) ?? [])
      if (existsSync(resolve(base, scope))) {
        source = resolve(base, scope);
        break;
      }
    if (!source) continue;
    for (const entry of readdirSync(source)) {
      const name = `${scope}/${entry}`;
      const link = resolve(directory, "node_modules", scope, entry);
      if (manifestFrom(applicationRequire, name)) {
        // A previous build may have needed the fallback. Leaving it in front of
        // an app-provided SDK can initialize one Solid renderer and call another.
        if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(link);
        continue;
      }
      const target = realpathSync(resolve(source, entry));
      if (!existsSync(resolve(target, "package.json"))) continue;
      mkdirSync(dirname(link), { recursive: true });
      rmSync(link, { force: true, recursive: true });
      symlinkSync(target, link, "dir");
      linked.push(name);
    }
  }
  return linked;
}

// The generated host and react-native-roku can reach distinct physical SDK installs.
// Resolve shared SDK packages from the host so renderer initialization and rendering
// access the same state. Keep the SDK's export conditions and external mappings.
function sharedSdkPackages() {
  return {
    name: "react-native-roku:shared-sdk-packages",
    setup(build) {
      const root = build.initialOptions.absWorkingDir ?? process.cwd();
      const fromHost = createRequire(resolve(root, "package.json"));
      build.onResolve({ filter: /^@roku-sdk\//, namespace: "file" }, (args) => {
        if (args.resolveDir === root) return;
        const name = args.path.split("/").slice(0, 2).join("/");
        if (!manifestFrom(fromHost, name)) return;
        return build.resolve(args.path, { kind: args.kind, resolveDir: root, with: args.with });
      });
    },
  };
}

module.exports = {
  sharedSdkPackages,
  linkToolchain,
  resolveToolchainFile,
  toolchainDirectory,
  toolchainManifest,
  toolchainRequire,
};
