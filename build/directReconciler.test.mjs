import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { transformSync } from "@babel/core";
import { rokuPlugin } from "./esbuild.mjs";
import { buildRokuReactModules } from "./frontend.mjs";

const root = resolve(import.meta.dirname, "..");

async function directReconcilerFrontend({ inlineRequires = false, plugins = [] } = {}) {
  const result = await buildRokuReactModules(
    {
      absWorkingDir: root,
      entryPoints: [resolve(root, "src/direct/reconciler.ts")],
      outfile: "application.mjs",
      bundle: true,
      format: "esm",
      platform: "neutral",
      target: "es2021",
      write: false,
      logLevel: "silent",
      define: {
        "process.env.NODE_ENV": '"production"',
        __DEV__: "false",
        __RNR_EXPERIMENT_DIRECT_COMMIT__: "true",
        __RNR_PERF_TRACE__: "false",
      },
      plugins: [...plugins, rokuPlugin({ root })],
    },
    { partition: false, inlineRequires },
  );
  return result.outputFiles[0].text;
}

function assertReconcilerScope(source) {
  const scopes = new Map();
  transformSync(source, {
    babelrc: false,
    configFile: false,
    code: false,
    plugins: [
      () => ({
        visitor: {
          FunctionDeclaration(path) {
            const name = path.node.id?.name;
            if (!["createFiber", "beginWork", "commitRoot"].includes(name)) return;
            let count = 0;
            for (
              let scope = path.scope.parent;
              scope && !scope.path.isProgram();
              scope = scope.parent
            )
              if (scope.path.isFunction()) count += Object.keys(scope.bindings).length;
            scopes.set(name, count);
          },
        },
      }),
    ],
  });
  assert.equal(scopes.size, 3);
  for (const [name, count] of scopes) assert.ok(count <= 150, `${name} encloses ${count} bindings`);
  assert.doesNotMatch(
    source,
    /exports\d*\.(?:attemptContinuousHydration|createHydrationContainer) =/,
  );
}

test("the Direct production frontend avoids the React reconciler's large enclosing scope", async () => {
  assertReconcilerScope(await directReconcilerFrontend());
});

test("first-use linking keeps the Direct reconciler outside its original factory scope", async () => {
  assertReconcilerScope(await directReconcilerFrontend({ inlineRequires: true }));
});

test("an alternate React reconciler resolution keeps the consumer's factory", async (t) => {
  const directory = mkdtempSync(resolve(tmpdir(), "rnr-other-reconciler-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = resolve(directory, "reconciler.mjs");
  writeFileSync(file, 'export default () => ({ factory: "test custom reconciler" });');
  const source = await directReconcilerFrontend({
    plugins: [
      {
        name: "test-reconciler-override",
        setup(builder) {
          builder.onResolve({ filter: /^react-reconciler$/ }, () => ({ path: file }));
        },
      },
    ],
  });
  assert.match(source, /test custom reconciler/);
  assert.doesNotMatch(source, /initializeDirectReconciler/);
});
