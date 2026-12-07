import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { rokuPlugin } from "./esbuild.mjs";
import { withRoku } from "./metro.cjs";
import { readRokuConfig } from "./project.mjs";

const runtime = createRequire(import.meta.url);

test("both Roku bundlers use one selected React for the app, nested packages and JSX runtimes", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "roku-renderer-react-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = createRequire(join(root, "package.json"));
  const fake = join(root, "node_modules/react"),
    dependency = join(root, "node_modules/nested");
  mkdirSync(fake, { recursive: true });
  mkdirSync(dependency, { recursive: true });
  writeFileSync(join(fake, "package.json"), '{"name":"react","version":"19.2.3"}');
  writeFileSync(join(fake, "index.js"), 'exports.version="app";exports.isValidElement=x=>x===17;');
  writeFileSync(join(fake, "jsx-runtime.js"), "exports.jsx=()=>17;");
  writeFileSync(join(fake, "jsx-dev-runtime.js"), "exports.jsxDEV=()=>17;");
  writeFileSync(join(dependency, "index.js"), 'module.exports=require("react");');
  const entry = join(root, "entry.cjs");
  writeFileSync(
    entry,
    `const React=require("react");
    module.exports=[React.version, React === require("nested"), React.isValidElement(require("react/jsx-runtime").jsx("group",{})), typeof require("react/jsx-dev-runtime").jsxDEV];`,
  );
  for (const [rendererReact, enabled] of [
    [undefined, true],
    [false, false],
    [true, true],
  ]) {
    writeFileSync(join(root, "roku.config.json"), JSON.stringify({ rendererReact }));
    const result = await build({
      entryPoints: [entry],
      bundle: true,
      platform: "node",
      format: "cjs",
      write: false,
      plugins: [rokuPlugin({ root })],
      logLevel: "silent",
      define: { "process.env.NODE_ENV": '"development"' },
    });
    const module = { exports: {} };
    new Function("module", "exports", "require", result.outputFiles[0].text)(
      module,
      module.exports,
      runtime,
    );
    assert.deepEqual(module.exports, [
      enabled ? runtime("rnr-renderer-react").version : "app",
      true,
      true,
      "function",
    ]);
    const metro = withRoku({
      projectRoot: root,
      resolver: {
        resolveRequest: (_c, name) => ({ type: "sourceFile", filePath: app.resolve(name) }),
      },
    });
    for (const name of ["react", "react/jsx-runtime", "react/jsx-dev-runtime"]) {
      const expected = enabled
        ? runtime.resolve(name.replace(/^react/, "rnr-renderer-react"))
        : app.resolve(name);
      for (const file of [entry, join(dependency, "index.js"), runtime.resolve("react-reconciler")])
        assert.equal(
          metro.resolver.resolveRequest({ originModulePath: file }, name, "roku").filePath,
          expected,
        );
      assert.equal(
        metro.resolver.resolveRequest({ originModulePath: entry }, name, "android").filePath,
        app.resolve(name),
      );
    }
  }
  writeFileSync(
    join(root, "roku.config.json"),
    JSON.stringify({ name: "Example", rendererReact: "yes" }),
  );
  assert.throws(() => readRokuConfig(root), /rendererReact.*boolean/);
});
