// Usage: pnpm compat:surface <react-native version> [--tvos <react-native-tvos version> | --no-tvos]
//
// Writes compatibility/react-native/<minor>/surface.json. Downloads go to
// .local/rn-surface-cache/ (ignored by git) and are verified before use.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { packageRoot } from "../build/index.mjs";
import { buildSurface, formatJson, minorOf, registryUrl, surfacePath } from "./rnSurface.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
};
const version = args.find((arg, index) => !arg.startsWith("--") && args[index - 1] !== "--tvos");
if (!version || !/^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(version))
  throw Error("Usage: compat:surface <react-native version> [--tvos <version> | --no-tvos]");

/** The newest react-native-tvos release for the same react-native version, if any. */
async function newestTvos(version) {
  const response = await fetch("https://registry.npmjs.org/react-native-tvos");
  if (!response.ok) throw Error(`Cannot list react-native-tvos (HTTP ${response.status})`);
  const candidates = Object.keys((await response.json()).versions).filter((name) =>
    name.startsWith(version + "-"),
  );
  candidates.sort(
    (a, b) =>
      Number(a.split("-")[1].replace(/\D/g, "")) - Number(b.split("-")[1].replace(/\D/g, "")),
  );
  return candidates.at(-1) ?? null;
}
void registryUrl;

const tvosVersion = args.includes("--no-tvos")
  ? null
  : (flag("--tvos") ?? (await newestTvos(version)));
if (!tvosVersion && !args.includes("--no-tvos"))
  console.warn(`No react-native-tvos release matches ${version}; the surface has no tvOS items.`);
const surface = await buildSurface({
  version,
  tvosVersion,
  cacheRoot: resolve(packageRoot, ".local/rn-surface-cache"),
  packageRoot,
});
const output = surfacePath(packageRoot, minorOf(version));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, await formatJson(surface));
console.log(JSON.stringify({ output, version, tvosVersion, counts: surface.counts }));
