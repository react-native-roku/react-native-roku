import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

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
 */
export function lowerBlockScoping(directory, { compact = false } = {}) {
  const babel = require("@babel/core");
  const blockScoping = require.resolve("@babel/plugin-transform-block-scoping");
  const files = existsSync(directory)
    ? readdirSync(directory).filter((name) => name.endsWith(".js"))
    : [];
  for (const name of files) {
    const file = join(directory, name),
      mapFile = `${file}.map`;
    const code = readFileSync(file, "utf8").replace(/\n?\/\/# sourceMappingURL=\S*\s*$/, "");
    const map = existsSync(mapFile) ? JSON.parse(readFileSync(mapFile, "utf8")) : undefined;
    const result = babel.transformSync(code, {
      babelrc: false,
      configFile: false,
      sourceType: "script",
      compact,
      comments: !compact,
      plugins: [blockScoping],
      sourceMaps: Boolean(map),
      inputSourceMap: map,
      filename: file,
    });
    if (!result?.code) throw Error(`Block-scoping lowering produced no code for ${name}`);
    if (map && result.map) {
      writeFileSync(mapFile, JSON.stringify(result.map));
      writeFileSync(file, `${result.code}\n//# sourceMappingURL=${basename(mapFile)}`);
    } else writeFileSync(file, result.code);
  }
  return files;
}
