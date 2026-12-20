import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createRequire } from "node:module";
import { cacheKey } from "./buildCache.mjs";
import { compactFirstUseExports } from "./firstUseExports.mjs";
import { installedClosure, sha256 } from "./toolFingerprint.mjs";

const require = createRequire(import.meta.url);

// The SDK debug preset creates a stub for the inspector's CommonJS probe.
// A missing app module must still throw so optional imports can fall back.
const sdkRequireProbe =
  "if(typeof require==='undefined'){globalThis.require=function(){return {};};}";
const sdkRequireFallback = `function (specifier) {
  if (specifier !== "module") throw new Error("Module not found: " + specifier);
}`;

function fixOptionalRequires({ template }, { offset }) {
  return {
    visitor: {
      Program(program) {
        const banner = program
          .get("body")
          .find(({ node }) => node.start <= offset && offset < node.end);
        banner.traverse({
          AssignmentExpression(path) {
            if (path.node.start === offset)
              path.get("right").replaceWith(template.expression.ast(sdkRequireFallback));
          },
        });
      },
    },
  };
}

/**
 * Rewrites `let` and `const` in a built device bundle as function-scoped `var`, renaming
 * bindings that would collide and giving each loop iteration its own copy of a variable
 * a closure captures.
 *
 * The Hermes engine on Roku OS 16 gives `let` and `const` function scope: closures created
 * in a loop all see the loop variable's last value, and two sibling blocks that declare the
 * same name share one variable. The Roku SDK lowers some loops in source files, but not a
 * loop that is the unbraced body of another statement, nor same-named bindings in sibling
 * blocks, which minifiers produce on purpose. Unlowered, esbuild's CommonJS interop returned
 * every export of `react` as its `version` string on the device.
 *
 * Each `.js` file in `directory` is rewritten in place. Its `.map`, when present, is composed
 * so stack traces still decode to the original sources. `compact` removes whitespace.
 * With a `cache` (see buildCache.mjs), a file whose code, map, path and options were lowered
 * before by the same Babel is written from the stored result instead of lowered again.
 */
export function lowerBlockScoping(
  directory,
  { compact = false, compactFirstUse = false, cache } = {},
) {
  const babel = require("@babel/core");
  const blockScoping = require.resolve("@babel/plugin-transform-block-scoping");
  const tools = cache?.enabled
    ? installedClosure(require, "@babel/core", "@babel/plugin-transform-block-scoping")
    : undefined;
  const firstUseOptimizer =
    tools && compactFirstUse
      ? sha256(readFileSync(new URL("./firstUseExports.mjs", import.meta.url)))
      : undefined;
  const files = existsSync(directory)
    ? readdirSync(directory).filter((name) => name.endsWith(".js"))
    : [];
  for (const name of files) {
    const file = join(directory, name),
      mapFile = `${file}.map`;
    const code = readFileSync(file, "utf8").replace(/\n?\/\/# sourceMappingURL=\S*\s*$/, "");
    const mapText = existsSync(mapFile) ? readFileSync(mapFile, "utf8") : undefined;
    const map = mapText === undefined ? undefined : JSON.parse(mapText);
    const probeStart = code.startsWith(";(function(){\nif(typeof WebAssembly==='undefined')")
      ? code.indexOf(sdkRequireProbe, 0)
      : -1;
    const fixRequire = probeStart >= 0 && probeStart < 1024;
    const optimize = compactFirstUse && code.includes("roku-inline-require:");
    const plugins = [
      ...(fixRequire
        ? [[fixOptionalRequires, { offset: probeStart + sdkRequireProbe.indexOf("globalThis") }]]
        : []),
      blockScoping,
      ...(optimize ? [compactFirstUseExports] : []),
    ];
    const options = {
      compact,
      ...(fixRequire && { sdkRequireFallback }),
      ...(optimize && { firstUseOptimizer }),
    };
    // The result is a function of the code, its map, where Babel believes the file is, the
    // options and the installed Babel: nothing else is read.
    const key = tools && cacheKey("block-scoping", tools, options, file, code, mapText ?? null);
    let result = key && cache.get(key);
    result = result ? JSON.parse(result.toString("utf8")) : undefined;
    if (!result) {
      const transformed = babel.transformSync(code, {
        babelrc: false,
        configFile: false,
        sourceType: "script",
        compact,
        comments: !compact,
        plugins,
        sourceMaps: Boolean(map),
        inputSourceMap: map,
        filename: file,
      });
      if (!transformed?.code) throw Error(`Block-scoping lowering produced no code for ${name}`);
      result = { code: transformed.code, map: map && transformed.map ? transformed.map : null };
      if (key) cache.put(key, JSON.stringify(result));
    }
    if (map && result.map) {
      writeFileSync(mapFile, JSON.stringify(result.map));
      writeFileSync(file, `${result.code}\n//# sourceMappingURL=${basename(mapFile)}`);
    } else writeFileSync(file, result.code);
  }
  return files;
}
