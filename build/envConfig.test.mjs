import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { build } from "esbuild";
import { envConfigSource, parseEnvFile, writeEnvConfigModule } from "./envConfig.mjs";
import { rokuPlugin } from "./esbuild.mjs";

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
    ".env": "API_URL=https://dev.example.invalid\n",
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
