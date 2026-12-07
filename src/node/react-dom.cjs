"use strict";
const { degraded } = require("../host/degrade");

/**
 * `react-dom` for libraries that import it for web-only helpers (tamagui, gluestack and
 * react-aria call `flushSync`; floating-ui calls it too). A Roku has no DOM, so the calls that
 * only order work run it directly, and the calls that need a DOM do the closest harmless thing
 * and say so once in development (Rule 1 in docs/failure-policy.md).
 */
const noDom = (what, did) =>
  degraded(
    "C40_NODE_BUILTIN",
    `A library called react-dom's ${what}, and a Roku has no DOM, so it ${did}.`,
    `react-dom:${what}`,
  );
module.exports = {
  version: "19.3.0",
  flushSync: (callback, argument) => callback?.(argument),
  unstable_batchedUpdates: (callback, argument) => callback(argument),
  createPortal(children) {
    noDom("createPortal", "drew its children where they were rendered");
    return children;
  },
  findDOMNode() {
    noDom("findDOMNode", "found no node");
    return null;
  },
  render() {
    noDom("render", "drew nothing");
  },
  hydrate() {
    noDom("hydrate", "drew nothing");
  },
  unmountComponentAtNode() {
    noDom("unmountComponentAtNode", "removed nothing");
    return false;
  },
  preconnect() {},
  prefetchDNS() {},
  preload() {},
  preinit() {},
};
