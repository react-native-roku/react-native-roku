import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { build } from "esbuild";
import { envConfigSource, parseEnvFile, writeEnvConfigModule } from "./envConfig.mjs";
import { rokuPlugin } from "./esbuild.mjs";
import { validateDotenvImports } from "./envConfig.mjs";
import { withRoku } from "./metro.cjs";

function project(t, files) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-env-config-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, contents] of Object.entries(files))
    writeFileSync(resolve(root, path), contents);
  return root;
}

test("reads env files as react-native-config does", () => {
  assert.deepEqual(
    parseEnvFile(
      [
        "# comment",
        "API_URL=https://api.example.invalid/v1",
        'export TITLE="My TV App"',
        "SINGLE='a # b'",
        "PLAIN=value # trailing comment",
        "EMPTY=",
        'MULTI="one\\ntwo"',
        "not a line",
      ].join("\n"),
    ),
    {
      API_URL: "https://api.example.invalid/v1",
      TITLE: "My TV App",
      SINGLE: "a # b",
      PLAIN: "value",
      EMPTY: "",
      MULTI: "one\ntwo",
    },
  );
});

test("bundles the app's env file for import Config from 'react-native-config'", async (t) => {
  const root = project(t, {
    "package.json": '{"name":"app","private":true}',
    "roku.config.json": JSON.stringify({ dotenvImports: ["API_URL"] }),
    ".env": "API_URL=https://dev.example.invalid\nPRIVATE=private-marker\n",
    ".env.production": "API_URL=https://prod.example.invalid\n",
    "entry.js":
      'import Config, { Config as Named } from "react-native-config";\nglobalThis.result = [Config.API_URL, Named.API_URL, Object.isFrozen(Config)];\n',
  });
  const run = async () => {
    const output = await build({
      absWorkingDir: root,
      entryPoints: ["entry.js"],
      bundle: true,
      write: false,
      format: "iife",
      plugins: [rokuPlugin({ root })],
    });
    assert.doesNotMatch(output.outputFiles[0].text, /private-marker/);
    const scope = {};
    new Function("globalThis", output.outputFiles[0].text)(scope);
    return scope.result;
  };
  assert.deepEqual(await run(), [
    "https://dev.example.invalid",
    "https://dev.example.invalid",
    true,
  ]);
  process.env.ENVFILE = ".env.production";
  t.after(() => delete process.env.ENVFILE);
  assert.deepEqual(await run(), [
    "https://prod.example.invalid",
    "https://prod.example.invalid",
    true,
  ]);
});

test("gives an empty configuration without an env file, and a file for Metro", (t) => {
  const root = project(t, { "package.json": "{}" });
  assert.match(envConfigSource(root, {}), /const Config = Object\.freeze\(\{\}\);/);
  const path = writeEnvConfigModule(root, {});
  assert.equal(path, resolve(root, ".roku/env/react-native-config.js"));
  assert.match(readFileSync(path, "utf8"), /export default Config;/);
});

test("both frontends export only the app's declared public @env names", async (t) => {
  const root = project(t, {
    "package.json": '{"name":"app","type":"module"}',
    "roku.config.json": JSON.stringify({ name: "App", dotenvImports: ["API_BASE", "MISSING"] }),
    ".env": "API_BASE=public-value\nUNRELATED=ignored-value\n",
    "entry.js": 'export {API_BASE, MISSING} from "@env";',
  });
  const result = await build({
    absWorkingDir: root,
    entryPoints: ["entry.js"],
    bundle: true,
    write: false,
    format: "esm",
    plugins: [rokuPlugin({ root })],
  });
  const compiled = result.outputFiles[0].text;
  assert.doesNotMatch(compiled, /ignored-value/);
  const exports = await import(
    "data:text/javascript;base64," + Buffer.from(compiled).toString("base64")
  );
  assert.equal(exports.API_BASE, "public-value");
  assert.equal(exports.MISSING, undefined);
  const fallback = () => ({ type: "sourceFile", filePath: "original" });
  const context = { resolveRequest: fallback, originModulePath: resolve(root, "entry.js") };
  const { resolver } = withRoku({ projectRoot: root });
  const metro = resolver.resolveRequest(context, "@env", "roku");
  assert.equal(metro.filePath, resolve(root, ".roku/env/named-dotenv.js"));
  assert.doesNotMatch(readFileSync(metro.filePath, "utf8"), /ignored-value/);
  const module = await import(metro.filePath);
  assert.equal(module.API_BASE, "public-value");
  assert.equal(module.MISSING, undefined);
  assert.equal(resolver.resolveRequest(context, "@env", "ios").filePath, "original");
  writeFileSync(resolve(root, "roku.config.json"), '{"name":"App"}');
  assert.equal(
    withRoku({ projectRoot: root }).resolver.resolveRequest(context, "@env", "roku").filePath,
    "original",
  );
  await assert.rejects(
    build({
      absWorkingDir: root,
      entryPoints: ["entry.js"],
      bundle: true,
      write: false,
      logLevel: "silent",
      plugins: [rokuPlugin({ root })],
    }),
    /Could not resolve "@env"/,
  );
});

test("dotenv imports reject duplicate names and JavaScript source in a name", () => {
  for (const value of ["A", [1], ["A", "A"], ["A; export default 1"], ["A-B"]])
    assert.throws(() => validateDotenvImports(value), /distinct environment variable names/);
});

test("react-native-config requires public keys before generating a module", (t) => {
  const root = project(t, { ".env": "PRIVATE=never-include" });
  assert.throws(() => envConfigSource(root, {}), /dotenvImports/);
  writeFileSync(resolve(root, "roku.config.json"), JSON.stringify({ dotenvImports: ["PUBLIC"] }));
  assert.doesNotMatch(readFileSync(writeEnvConfigModule(root, {}), "utf8"), /never-include/);
});
