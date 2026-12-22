import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { RokuUserError } from "./errors.mjs";

/** The import that resolves to the generated configuration in Roku builds. */
export const envConfigSpecifier = "react-native-config";

/** The env file react-native-config reads: `ENVFILE` if set, else `.env`. */
export function envConfigPath(root, env = process.env) {
  return resolve(root, env.ENVFILE || ".env");
}

export function validateDotenvImports(value) {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.some((name) => typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) ||
    new Set(value).size !== value.length
  )
    throw new RokuUserError(
      "roku.config.json dotenvImports must be an array of distinct environment variable names.",
    );
  return value;
}

export function appDotenvImports(root) {
  const config = resolve(root, "roku.config.json");
  if (!existsSync(config)) return [];
  return validateDotenvImports(JSON.parse(readFileSync(config, "utf8")).dotenvImports);
}

/** Only the named, public build inputs are included in the @env module. */
export function dotenvImportsSource(root, names, env = process.env) {
  const file = envConfigPath(root, env);
  const values = existsSync(file) ? parseEnvFile(readFileSync(file, "utf8")) : {};
  return names
    .map((name, i) => {
      const literal = Object.hasOwn(values, name) ? JSON.stringify(values[name]) : "undefined";
      return `const value${i} = ${literal};\nexport { value${i} as ${name} };\n`;
    })
    .join("");
}

export function writeDotenvImportsModule(root, names) {
  const path = resolve(root, ".roku", "env", "named-dotenv.js");
  const source = dotenvImportsSource(root, names);
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path) || readFileSync(path, "utf8") !== source) writeFileSync(path, source);
  return path;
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
  const names = appDotenvImports(root);
  if (Object.keys(values).length && !names.length)
    throw new RokuUserError(
      "List public react-native-config keys in roku.config.json dotenvImports before bundling an env file.",
    );
  const config = JSON.stringify(
    Object.fromEntries(
      names.filter((name) => Object.hasOwn(values, name)).map((name) => [name, values[name]]),
    ),
    null,
    2,
  );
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
