import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { performanceDefines, performanceOptions } from "./performanceOptions.mjs";
import { scriptScopePlugin } from "./scriptScope.mjs";

test("switches are validated, sorted, deduplicated and compiled into the SDK program", async () => {
  const supported = ["first", "second-test"];
  const options = performanceOptions({ experiments: ["second-test", "first", "first"] }, supported);
  assert.deepEqual(options, { experiments: ["first", "second-test"], perfTrace: false });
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
