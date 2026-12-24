import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { RokuUserError } from "./errors.mjs";
import api from "./bindingAPI.json" with { type: "json" };
import { rangeAllowsEarlier, satisfiesRange } from "./semverRange.mjs";

const platform = JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).version;
const packageName = /^(?:@[a-zA-Z0-9_.-]+\/)?[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/;

export function installedManifest(root, name) {
  if (!packageName.test(name))
    throw new RokuUserError(
      "Expected a package name for library discovery, got " + JSON.stringify(name) + ".",
    );
  for (let directory = resolve(root); ; directory = dirname(directory)) {
    const path = resolve(directory, "node_modules", name, "package.json");
    if (existsSync(path)) return path;
    if (dirname(directory) === directory) return undefined;
  }
}

// Follow only installed production edges. Resolve from the real importer directory
// so linked workspaces and nested installs use the same copies as Node.
export function* dependencyGraph(root, additionalDependencies) {
  const start = resolve(root, "package.json");
  if (!existsSync(start)) return;
  const visited = new Set([realpathSync(start)]);
  const providers = new Map();
  const queue = [start];
  const cache = new Map();
  const read = (file) => {
    if (!cache.has(file)) {
      try {
        cache.set(file, JSON.parse(readFileSync(file, "utf8")));
      } catch (error) {
        throw new RokuUserError(file + ": invalid package manifest. " + error.message);
      }
    }
    return cache.get(file);
  };
  for (const parent of queue) {
    const pkg = read(parent);
    const names = new Set([
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.optionalDependencies ?? {}),
      ...Object.keys(pkg.peerDependencies ?? {}),
      ...(parent === start ? additionalDependencies : []),
    ]);
    for (const name of names) {
      if (name === "react-native-roku") continue;
      const path = installedManifest(dirname(parent), name);
      if (!path) continue;
      const real = realpathSync(path);
      if (visited.has(real)) continue;
      visited.add(real);
      queue.push(real);
      const manifest = read(real);
      if (!manifest["react-native-roku"]) continue;
      const previous = providers.get(name);
      if (previous)
        throw new RokuUserError(
          "Multiple installed copies of " +
            name +
            " declare Roku bindings: " +
            previous +
            " and " +
            real +
            ". Deduplicate before building.",
        );
      providers.set(name, real);

      yield {
        name,
        path,
        manifest,
        peer: rendererPeer(real, name, manifest),
        direct: parent === start && Object.hasOwn(pkg.dependencies ?? {}, name),
      };
    }
  }
}

export const supportedBindingLevels = Object.freeze([1]);

// The binding level governs compatibility. A peer records what the author tested.
export function rendererPeer(file, name, manifest) {
  const { binding = 1 } = manifest["react-native-roku"] ?? {};
  if (!supportedBindingLevels.includes(binding))
    throw new RokuUserError(
      `${file}: ${name} declares unsupported Roku binding level ${JSON.stringify(binding)}. react-native-roku ${platform} supports levels ${supportedBindingLevels.join(", ")}.`,
    );
  const range = manifest.peerDependencies?.["react-native-roku"];
  const mismatch = range !== undefined && satisfiesRange(platform, range) !== true;
  return {
    binding,
    version: platform,
    range: range ?? null,
    optional: manifest.peerDependenciesMeta?.["react-native-roku"]?.optional === true,
    ...(mismatch && {
      warning: `${name} declares react-native-roku peer ${JSON.stringify(range)}, building with ${platform} at binding level ${binding}.`,
    }),
  };
}

// Omitting the key preserves legacy packages. Writing even level 1 requires
// the first renderer that can parse it. Prefer a specific import error first.
export function checkBindingLevel(name, manifest) {
  const level = manifest["react-native-roku"]?.binding;
  const range = manifest.peerDependencies?.["react-native-roku"];
  if (level === undefined) return;
  const since = api.levels[level];
  if (rangeAllowsEarlier(range, since))
    throw new RokuUserError(
      `${name} declares binding level ${level}, first available in ${since}. Its renderer peer "${range}" allows an earlier version. Raise the lower bound.`,
    );
}
