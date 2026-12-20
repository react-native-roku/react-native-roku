import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { rokuPlugin } from "./esbuild.mjs";
import { withRoku } from "./metro.cjs";

test("Expo Constants loads the same public app config in both Roku bundlers", async (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-expo-constants-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const write = (file, value) => {
    const path = resolve(root, file);
    mkdirSync(resolve(path, ".."), { recursive: true });
    writeFileSync(path, value);
  };
  write("package.json", '{"name":"expo-config-consumer","type":"module"}');
  write("app.json", '{"expo":{"name":"Fallback","extra":{"theme":{"text":"#111"}}}}');
  write(
    "app.config.ts",
    'export default {name:"Current",version:"2.3.4",extra:{theme:{text:"#222"}}};',
  );
  // The loader is installed beneath Expo in a strict workspace install.
  write("node_modules/expo/package.json", '{"name":"expo","version":"1.0.0"}');
  write(
    "node_modules/expo/node_modules/@expo/config/package.json",
    '{"name":"@expo/config","type":"commonjs","main":"index.cjs"}',
  );
  write(
    "node_modules/expo/node_modules/@expo/config/index.cjs",
    `exports.getConfig = (root, options) => {
      if (!options.isPublicConfig) throw Error("Expected the public config");
      if (!options.skipPlugins) throw Error("Native prebuild plugin is unavailable");
      return { exp: require(root + "/app.config.ts").default };
    };`,
  );
  const check = async (path, plugin) => {
    const result = await build({
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      stdin: {
        contents: `export {default, ExecutionEnvironment} from ${JSON.stringify(path)};`,
        resolveDir: root,
      },
      plugins: plugin ? [plugin] : [],
    });
    const output = resolve(root, plugin ? "esbuild.mjs" : "metro.mjs");
    writeFileSync(output, result.outputFiles[0].text);
    const { default: Constants, ExecutionEnvironment } = await import(pathToFileURL(output));
    assert.deepEqual(Constants.expoConfig, {
      name: "Current",
      version: "2.3.4",
      extra: { theme: { text: "#222" } },
    });
    assert.equal(Constants.nativeAppVersion, "2.3.4");
    assert.equal(Constants.executionEnvironment, ExecutionEnvironment.Bare);
  };
  await check("expo-constants", rokuPlugin({ root }));
  const metro = withRoku({ projectRoot: root });
  const { filePath } = metro.resolver.resolveRequest(
    { originModulePath: resolve(root, "App.tsx") },
    "expo-constants",
    "roku",
  );
  await check(filePath);
});
