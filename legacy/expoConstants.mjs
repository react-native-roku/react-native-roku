import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { resolveRuntime } from "../build/index.mjs";
import { expoAppConfig } from "../build/appManifest.mjs";
const specifier = "expo-constants";
export function expoConstantsSource(root) {
  const config = expoAppConfig(root);
  if (!config) return undefined;
  const adapter = JSON.stringify(resolveRuntime(specifier));
  const metadata = JSON.stringify(JSON.stringify(config));
  return `import base from ${adapter};
export * from ${adapter};
const expoConfig = Object.freeze(JSON.parse(${metadata}));
export default Object.freeze({
  ...base,
  nativeAppVersion: expoConfig.version ?? base.nativeAppVersion,
  expoConfig,
});
`;
}

export function writeExpoConstantsModule(root) {
  const source = expoConstantsSource(root);
  if (!source) return undefined;
  const path = resolve(root, ".roku", "env", "expo-constants.js");
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path) || readFileSync(path, "utf8") !== source) writeFileSync(path, source);
  return path;
}
