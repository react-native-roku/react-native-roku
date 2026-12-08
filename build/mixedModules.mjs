/**
 * A library file that mixes ES module `export` statements with CommonJS exports:
 * `export default X;` beside `module.exports = X;`. `react-native-quick-crypto` ends its
 * `src/index.ts` that way, for consumers that read it either way.
 *
 * Metro's Babel turns such a file into CommonJS, so `module` exists and the last
 * `module.exports = ...` is what the file exports. esbuild reads the same file as an ES
 * module, where `module` is not defined: the bundle compiled and then threw
 * `module is not defined` the first time the library loaded. (A file with `import`
 * statements and no `export` statements is read as CommonJS by esbuild already.)
 *
 * The Roku build follows Metro for these files only (the ones under `node_modules` that
 * have `export` statements and assign to `module.exports` or `exports`). The `export`
 * statements stay the file's exports, which is what a consumer of the ES entry reads, and
 * the file gets its own `module` and `exports` objects, so the CommonJS assignments run
 * without a free variable. The file is written for both readers, and its assignments
 * repeat what its `export` statements say.
 */

const exportSyntax = /^\s*export[\s{*]/m;
/** `module.exports = x`, `module.exports.name = x`, `exports.name = x` at the start of a statement. */
const exportsAssignment = /^\s*(?:module\.exports|exports)(?:\.[\w$]+|\[[^\]\n]+\])*\s*=(?!=)/m;

/** A file that declares its own `module` or `exports` is not given another. */
const ownBinding = /\b(?:var|let|const|function|class)\s+(?:module|exports)\b/;

/** The loader that esbuild's `transform` uses for a file name. */
function loaderOf(file) {
  if (/\.[cm]?tsx$/.test(file)) return "tsx";
  if (/\.[cm]?ts$/.test(file)) return "ts";
  if (/\.jsx$/.test(file)) return "jsx";
  // The Roku build reads `.js` files as JSX, as Metro's Babel does.
  return /\.[cm]js$/.test(file) ? "js" : "jsx";
}

/** True when the file has `export` statements and also assigns to `module.exports` or `exports`. */
export function isMixedModule(source) {
  return (
    source.includes("exports") &&
    exportSyntax.test(source) &&
    exportsAssignment.test(source) &&
    !ownBinding.test(source)
  );
}

/** The `{ contents, loader }` for a file that mixes the two forms, or undefined for any other. */
export function prepareMixedModule(file, source) {
  if (!isMixedModule(source)) return undefined;
  return {
    loader: loaderOf(file),
    // Where the file turns out to be CommonJS after all, `module` and `exports` are kept.
    contents: `var module = typeof module === "undefined" ? { exports: {} } : module, exports = typeof exports === "undefined" ? module.exports : exports; ${source}`,
  };
}
