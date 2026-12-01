import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { dirname } from "node:path";
import { owningPackage } from "./packageResolution.mjs";

/**
 * `import Lib from "cjs-library"` where the library was compiled by Babel or TypeScript
 * (`exports.__esModule = true`, `exports.default = ...`).
 *
 * Metro runs every import through Babel's interop: when `__esModule` is set the default
 * import is `exports.default`. esbuild instead follows Node: an importing file that is an
 * ES module by Node's rules (a `.mjs` or `.mts` file, or a file under a package.json with
 * `"type": "module"`, which the starter app has) gets the whole `module.exports` as the
 * default. The same library then builds with Metro and breaks with esbuild
 * (`posthog-react-native`: "default is not a constructor").
 *
 * The Roku build matches Metro. A CommonJS library with the `__esModule` marker, imported
 * from a file that esbuild would read in Node's mode, is reached through a small module
 * that re-exports it. esbuild reads a module of its own, which has no Node module type,
 * with the Babel rules.
 */

/** True when esbuild treats the file as an ES module by Node's rules (the Node mode). */
export function isNodeEsmFile(file) {
  if (/\.(?:mjs|mts)$/.test(file)) return true;
  if (/\.(?:cjs|cts)$/.test(file)) return false;
  return owningPackage(dirname(file))?.manifest.type === "module";
}

const head = Buffer.alloc(16 * 1024);
const marked = new Map();
/**
 * True when the file is CommonJS that declares `__esModule` and has no ES module syntax.
 * It reads the first 16 KiB for the marker, and the whole file only after the marker is found.
 */
export function isBabelInteropFile(file) {
  if (marked.has(file)) return marked.get(file);
  let answer = false;
  if (/\.(?:js|jsx|cjs)$/.test(file) && (/\.cjs$/.test(file) || !isNodeEsmFile(file))) {
    let descriptor;
    try {
      descriptor = openSync(file, "r");
      const length = readSync(descriptor, head, 0, head.length, 0);
      if (head.toString("utf8", 0, length).includes("__esModule")) {
        const text = readFileSync(file, "utf8");
        answer = !/^\s*(?:export\s|import[\s{*"'])/m.test(text);
      }
    } catch {
      answer = false;
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  }
  marked.set(file, answer);
  return answer;
}

/** The source of the module that re-exports `target` with Babel's default rules. */
export function interopModuleSource(target) {
  const from = JSON.stringify(target);
  return `export * from ${from};\nexport { default } from ${from};\n`;
}

/**
 * The library file a bare import reaches when it needs the re-export module, or null. `kind`
 * is esbuild's import kind: only `import` statements and dynamic imports are affected,
 * because `require()` returns `module.exports` in both bundlers.
 */
export function needsDefaultInterop({ kind, importer, file }) {
  return (
    (kind === "import-statement" || kind === "dynamic-import") &&
    Boolean(importer) &&
    Boolean(file) &&
    isNodeEsmFile(importer) &&
    isBabelInteropFile(file)
  );
}
