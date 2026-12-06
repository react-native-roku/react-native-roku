import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import {
  environmentPerformanceOptions,
  performanceDefines,
  performanceOptions,
} from "./performanceOptions.mjs";
import { withRoku } from "./metro.cjs";
import { rokuPlugin } from "./esbuild.mjs";
import { nativeRootEnginePlugin } from "./nativeRootEngine.mjs";
import { scriptScopePlugin } from "./scriptScope.mjs";

test("switches are validated, sorted, deduplicated and compiled into the SDK program", async () => {
  const supported = ["first", "second-test"];
  const options = performanceOptions({ experiments: ["second-test", "first", "first"] }, supported);
  assert.deepEqual(options, {
    experiments: ["first", "second-test"],
    perfTrace: false,
    engine: "direct",
  });
  for (const invalid of [{ experiments: ["typo"] }, { experiments: "first" }, { perfTrace: 1 }])
    assert.throws(() => performanceOptions(invalid, supported));
  for (const enabled of [false, true]) {
    const defines = performanceDefines(
      { experiments: enabled ? ["second-test"] : [], perfTrace: enabled },
      supported,
    );
    const output = await build({
      stdin: {
        contents:
          'if (__RNR_PERF_TRACE__) console.log("RNR_COST",Date.now()); if (__RNR_EXPERIMENT_SECOND_TEST__) console.log("second-test");',
      },
      format: "iife",
      bundle: true,
      write: false,
      minifySyntax: true,
      plugins: [scriptScopePlugin(defines)],
    });
    assert.equal(output.outputFiles[0].text.includes("Date.now"), enabled);
    assert.equal(output.outputFiles[0].text.includes("second-test"), enabled);
  }
});

test("ordinary SDK builds erase raster trace markers and their clocks without minifying", async () => {
  for (const perfTrace of [false, true]) {
    const result = await build({
      stdin: {
        contents:
          'import {TextRasterCache} from "./src/graphics/TextRasterCache";globalThis.Cache=TextRasterCache;',
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      format: "iife",
      plugins: [scriptScopePlugin(performanceDefines({ perfTrace }))],
    });
    const program = result.outputFiles[0].text;
    assert.equal(program.includes("RNR_COST raster"), perfTrace);
    assert.equal(program.includes("Date.now()"), perfTrace);
  }
});

test("selects one native engine before esbuild and Metro collect dependencies", async () => {
  for (const enabled of [false, true]) {
    const defines = performanceDefines(
      environmentPerformanceOptions(enabled ? {} : { RNR_ENGINE: "planned" }),
    );
    assert.equal(defines.__RNR_EXPERIMENT_DIRECT_COMMIT__, String(enabled));
    const result = await build({
      stdin: {
        contents: 'export {mountApplication} from "./src/application/mountApplication";',
        resolveDir: process.cwd(),
      },
      bundle: true,
      format: "esm",
      write: false,
      metafile: true,
      define: defines,
      plugins: [nativeRootEnginePlugin, rokuPlugin()],
    });
    const graph = Object.keys(result.metafile.inputs);
    assert.equal(graph.includes("src/direct/index.ts"), enabled);
    assert.equal(graph.includes("src/react-native/createNativeRoot.ts"), !enabled);
    assert.equal(graph.includes("src/renderer/SceneRoot.ts"), !enabled);

    const { resolver } = withRoku({ projectRoot: process.cwd() }, { defines });
    const path = resolver.resolveRequest(
      {
        originModulePath: new URL("../src/application/mountApplication.ts", import.meta.url)
          .pathname,
      },
      "../react-native/nativeRootEngine",
      "roku",
    ).filePath;
    assert.match(path, enabled ? /src[/\\]direct[/\\]index\.ts$/ : /nativeRootEngine\.ts$/);
  }
});

test("the legacy experiment has no effect on either engine selection", () => {
  for (const environment of [{}, { RNR_ENGINE: "planned" }]) {
    assert.deepEqual(
      environmentPerformanceOptions({ ...environment, RNR_EXPERIMENTS: "direct-commit" }),
      environmentPerformanceOptions(environment),
    );
  }
  assert.throws(() => environmentPerformanceOptions({ RNR_ENGINE: "typo" }), /RNR_ENGINE/);
  assert.throws(
    () => environmentPerformanceOptions({ RNR_EXPERIMENTS: "typo" }),
    /Unknown Roku experiment/,
  );
});

test("can disable the direct mask repaint without affecting the planned build", () => {
  const environment = { RNR_DISABLE_MASK_REPAINT: "1" };
  assert.equal(
    performanceDefines({ engine: "planned" }, undefined, environment).__RNR_DISABLE_MASK_REPAINT__,
    undefined,
  );
  assert.equal(performanceDefines({}, undefined, environment).__RNR_DISABLE_MASK_REPAINT__, "true");
});
