import { builtinModules } from "node:module";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Node's own modules (`events`, `util`, `fs`, `http`, `stream`, `zlib`...) that
 * libraries import. Roku has none of them, and many libraries (axios, socket.io,
 * qrcode generators) reach for one on a path a browser or React Native would never
 * take. The build answers each import this way, never with a build error:
 *
 * 1. An installed package of that name wins (`events`, `buffer`, `util`, `stream-browserify`
 *    ... as an app or library installs them, and `browser` field maps such as `"fs": false`).
 * 2. A few small pure modules ship with this package: `events`, `util`, `assert`, `path`, `url`.
 * 3. React Native's `promise` polyfill files get a small stand-in over the native Promise.
 * 4. Anything else is an empty module: every property is a function that does nothing, and the
 *    first use in a development build warns once (`C40_NODE_BUILTIN`, Rule 1 in docs/failure-policy.md).
 */
const shimDirectory = new URL("../src/node/", import.meta.url);
const shims = Object.freeze({
  events: "events.cjs",
  util: "util.cjs",
  assert: "assert.cjs",
  "assert/strict": "assert.cjs",
  path: "path.cjs",
  "path/posix": "path.cjs",
  url: "url.cjs",
});
/** Packages that always get a stand-in, installed or not: they need a DOM a Roku does not have. */
const standIns = Object.freeze({ "react-dom": "react-dom.cjs" });
const known = new Set(builtinModules.filter((name) => !name.startsWith("_")));

/** The file of the stand-in for a web-only package (`react-dom`), or null. */
export function standInFile(specifier) {
  return Object.hasOwn(standIns, specifier)
    ? fileURLToPath(new URL(standIns[specifier], shimDirectory))
    : null;
}

/** The module's name without `node:`, or null when the specifier is not a Node module. */
export function nodeBuiltinName(specifier) {
  const name = specifier.startsWith("node:") ? specifier.slice(5) : specifier;
  return known.has(name) ? name : null;
}

/** The file of the bundled shim for a Node module, or null when it has none (an empty module). */
export function nodeShimFile(name) {
  return Object.hasOwn(shims, name) ? fileURLToPath(new URL(shims[name], shimDirectory)) : null;
}

/**
 * True for a file of React Native's `promise` package (`promise/setimmediate/done`...). React
 * Native installs it; a Roku app does not, so the build gives the polyfills a small stand-in
 * over the native Promise (`src/node/promise.cjs`) unless the app installs the package.
 */
export function isPromisePolyfill(specifier) {
  return /^promise(?:\/|$)/.test(specifier);
}

/** The directory the empty-module source requires from. */
export const nodeShimDirectory = fileURLToPath(shimDirectory);

/** Source of the empty module for `name`, for a bundler's virtual module. */
export function emptyModuleSource(name) {
  const module = isPromisePolyfill(name) ? "./promise.cjs" : "./emptyModule.cjs";
  return `module.exports = require(${JSON.stringify(module)})(${JSON.stringify(name)});\n`;
}

/** Writes the empty module for bundlers that resolve to files (Metro) and returns its path. */
export function writeEmptyModule(root, name) {
  const path = resolve(root, ".roku", "node-builtins", name.replace(/[/\\]/g, "__") + ".js");
  const module = isPromisePolyfill(name) ? "promise.cjs" : "emptyModule.cjs";
  const source = `module.exports = require(${JSON.stringify(
    resolve(nodeShimDirectory, module),
  )})(${JSON.stringify(name)});\n`;
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path) || readFileSync(path, "utf8") !== source) writeFileSync(path, source);
  return path;
}
