import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/** The import that resolves to the generated configuration in Roku builds. */
export const envConfigSpecifier = "react-native-config";

/** The env file react-native-config reads: `ENVFILE` if set, else `.env`. */
export function envConfigPath(root, env = process.env) {
  return resolve(root, env.ENVFILE || ".env");
}

/** `KEY=value` lines as react-native-config reads them: no expansion, quotes removed. */
export function parseEnvFile(text) {
  const values = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2];
    const quote = value[0];
    if ((quote === '"' || quote === "'" || quote === "`") && value.indexOf(quote, 1) > 0) {
      value = value.slice(1, value.indexOf(quote, 1));
      if (quote === '"') value = value.replace(/\\n/g, "\n");
    } else value = value.replace(/\s+#.*$/, "").trim();
    values[match[1]] = value;
  }
  return values;
}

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
