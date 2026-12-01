"use strict";
const { degraded } = require("../host/degrade");

/**
 * The files of React Native's `promise` package that libraries import for its polyfills
 * (`promise/setimmediate/done`, `finally`, `es6-extensions` and `rejection-tracking`; Sentry and
 * React Native Firebase Crashlytics use them). React Native installs that package and an
 * application built for Roku does not, and the host's Promise already has what they add, so
 * each file is a small stand-in over the native Promise:
 *
 * - `done` adds `Promise.prototype.done(onFulfilled, onRejected)`, which throws an error that
 *   nothing handled on a later tick, as the package does.
 * - `finally` and `es6-extensions` (and the package index, `core`, `lib/*`) give the native
 *   Promise; it already has `finally`, `all`, `allSettled`, `race`, `resolve` and `reject`.
 * - `rejection-tracking` has `enable` and `disable` that do nothing. Without it a library cannot
 *   hook unhandled rejections, so `enable` says so once in development
 *   (Rule 1 in docs/failure-policy.md).
 *
 * An installed `promise` package wins; the build only uses this when it cannot resolve the file.
 */
function addDone(NativePromise) {
  if (typeof NativePromise.prototype.done !== "function")
    Object.defineProperty(NativePromise.prototype, "done", {
      configurable: true,
      writable: true,
      value: function done(onFulfilled, onRejected) {
        const chained = arguments.length ? this.then.apply(this, arguments) : this;
        chained.then(null, (error) => {
          setTimeout(() => {
            throw error;
          }, 0);
        });
      },
    });
}
module.exports = function promisePolyfill(name) {
  const NativePromise = globalThis.Promise;
  const leaf = name.split("/").pop();
  if (leaf === "done") addDone(NativePromise);
  if (leaf === "rejection-tracking")
    return {
      enable() {
        degraded(
          "C40_NODE_BUILTIN",
          "A library asked to track unhandled promise rejections, which the Promise on a Roku does not report to it, so it tracks none.",
          "promise:rejection-tracking",
        );
      },
      disable() {},
    };
  return NativePromise;
};
