import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { envConfigPath, parseEnvFile } from "../build/envConfig.mjs";
/** The module source: the env file's values, or an empty configuration without one. */
export function envConfigSource(root, env = process.env) {
  const path = envConfigPath(root, env);
  const values = existsSync(path) ? parseEnvFile(readFileSync(path, "utf8")) : {};
  const config = JSON.stringify(values, null, 2);
  return [
    `// Generated from ${existsSync(path) ? path.split(/[\\/]/).pop() : "no env file"} for react-native-config on Roku.`,
    `const Config = Object.freeze(${config});`,
    "export { Config };",
    "export const getConstants = () => Config;",
    "export default Config;",
    "",
  ].join("\n");
}

/** Writes the module for bundlers that resolve to files (Metro) and returns its path. */
export function writeEnvConfigModule(root, env = process.env) {
  const path = resolve(root, ".roku", "env", "react-native-config.js");
  mkdirSync(dirname(path), { recursive: true });
  const source = envConfigSource(root, env);
  if (!existsSync(path) || readFileSync(path, "utf8") !== source) writeFileSync(path, source);
  return path;
}
