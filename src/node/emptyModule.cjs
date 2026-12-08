"use strict";
const { degraded } = require("../host/degrade");

/**
 * The stand-in for a Node module (`fs`, `http`, `stream`, `zlib`, `crypto`...)
 * that a library imports and Roku has no version of. Loading it never throws,
 * and neither does using it: every property is a function that does nothing and
 * returns undefined, and a class can be extended. The first time a development
 * build uses it (reads a property, calls it or constructs it) it says so once,
 * naming the module. Production builds are silent (docs/failure-policy.md, Rule 1).
 */
module.exports = function emptyNodeModule(name) {
  const warn = () =>
    degraded(
      "C40_NODE_BUILTIN",
      `A library used the Node module "${name}", which Roku does not have, so what it asked of it did nothing. ` +
        `If the library needs it, give the app its own package or a "modules" entry in roku.config.json ` +
        `(for example a "${name}" package that works without Node).`,
      `node-builtin:${name}`,
    );
  const property = (target, key) => {
    // Interop checks and promise/inspection probes are not use.
    if (typeof key === "symbol" || key === "__esModule" || key === "then" || key === "toJSON")
      return undefined;
    if (key === "prototype") return target.prototype;
    warn();
    return make();
  };
  // Bundlers copy a CommonJS module's own keys when a file imports names from it. This module
  // has no keys to list, so a name it is asked for falls through to this prototype instead.
  const inherited = new Proxy(Object.create(null), { get: property });
  function make() {
    return new Proxy(function () {}, {
      get: property,
      getPrototypeOf: () => inherited,
      apply() {
        warn();
        return undefined;
      },
      construct(_target, _args, newTarget) {
        warn();
        return Object.create(newTarget.prototype);
      },
    });
  }
  return make();
};
