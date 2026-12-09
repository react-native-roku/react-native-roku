"use strict";
/** Node's `assert` for libraries that reach it. */
const deepEqual = require("./equal.cjs");
class AssertionError extends Error {
  constructor(options) {
    super(options.message);
    this.name = "AssertionError";
    this.code = "ERR_ASSERTION";
    this.actual = options.actual;
    this.expected = options.expected;
    this.operator = options.operator;
    this.generatedMessage = !options.userMessage;
  }
}
function fail(message, actual, expected, operator, fallback) {
  if (message instanceof Error) throw message;
  throw new AssertionError({
    message: message ?? fallback,
    userMessage: message !== undefined,
    actual,
    expected,
    operator,
  });
}
const assert = (value, message) => {
  if (!value) fail(message, value, true, "==", "The expression evaluated to a falsy value");
};
assert.ok = assert;
assert.AssertionError = AssertionError;
assert.fail = (message = "Failed") => fail(message, undefined, undefined, "fail", "Failed");
assert.equal = (a, b, message) => {
  if (!(a == b || (a !== a && b !== b))) fail(message, a, b, "==", `${a} == ${b}`);
};
assert.notEqual = (a, b, message) => {
  if (a == b) fail(message, a, b, "!=", `${a} != ${b}`);
};
assert.strictEqual = (a, b, message) => {
  if (!Object.is(a, b))
    fail(message, a, b, "strictEqual", `Expected values to be strictly equal: ${a} !== ${b}`);
};
assert.notStrictEqual = (a, b, message) => {
  if (Object.is(a, b))
    fail(message, a, b, "notStrictEqual", `Expected "actual" to be strictly unequal to: ${b}`);
};
assert.deepEqual = (a, b, message) => {
  if (!deepEqual(a, b, false))
    fail(message, a, b, "deepEqual", "Expected values to be loosely deep-equal");
};
assert.deepStrictEqual = (a, b, message) => {
  if (!deepEqual(a, b, true))
    fail(message, a, b, "deepStrictEqual", "Expected values to be strictly deep-equal");
};
assert.notDeepStrictEqual = (a, b, message) => {
  if (deepEqual(a, b, true))
    fail(
      message,
      a,
      b,
      "notDeepStrictEqual",
      'Expected "actual" not to be strictly deep-equal to "expected"',
    );
};
assert.notDeepEqual = (a, b, message) => {
  if (deepEqual(a, b, false))
    fail(
      message,
      a,
      b,
      "notDeepEqual",
      'Expected "actual" not to be loosely deep-equal to "expected"',
    );
};
function matchesException(error, expected) {
  if (expected === undefined || typeof expected === "string") return true;
  if (expected instanceof RegExp) return expected.test(String(error));
  if (typeof expected === "function") {
    const prototype = expected.prototype;
    if (prototype && typeof prototype === "object" && error instanceof expected) return true;
    if (expected === Error || Error.isPrototypeOf(expected)) return false;
    return expected(error) === true;
  }
  if (expected === null || typeof expected !== "object")
    throw new TypeError("An exception validator must be a function, regular expression or object");
  const keys = Object.keys(expected);
  if (expected instanceof Error) keys.push("name", "message");
  if (!keys.length)
    throw Object.assign(new TypeError("An exception validator must name at least one property"), {
      code: "ERR_INVALID_ARG_VALUE",
    });
  if (error === null || (typeof error !== "object" && typeof error !== "function")) return false;
  return keys.every((key) => {
    if (!(key in error)) return false;
    const value = expected[key];
    return value instanceof RegExp && typeof error[key] === "string"
      ? value.test(error[key])
      : deepEqual(error[key], value, true);
  });
}

assert.throws = (fn, expected, message) => {
  if (typeof fn !== "function") throw new TypeError("An exception assertion requires a function");
  try {
    fn();
  } catch (error) {
    if (!matchesException(error, expected))
      fail(message, error, expected, "throws", "The thrown exception did not match its validator");
    return;
  }
  fail(
    typeof expected === "string" ? expected : message,
    undefined,
    expected,
    "throws",
    "Missing expected exception",
  );
};
assert.doesNotThrow = (fn, message) => {
  try {
    fn();
  } catch (error) {
    fail(
      typeof message === "string" ? message : undefined,
      error,
      undefined,
      "doesNotThrow",
      "Got unwanted exception: " + (error?.message ?? error),
    );
  }
};
assert.rejects = async (promise, expected, message) => {
  try {
    await (typeof promise === "function" ? promise() : promise);
  } catch (error) {
    if (expected instanceof RegExp && !expected.test(String(error?.message ?? error))) throw error;
    return;
  }
  fail(
    typeof expected === "string" ? expected : message,
    undefined,
    expected,
    "rejects",
    "Missing expected rejection",
  );
};
assert.ifError = (value) => {
  if (value !== null && value !== undefined)
    throw value instanceof Error
      ? value
      : new AssertionError({
          message: "ifError got unwanted exception: " + value,
          actual: value,
          operator: "ifError",
        });
};
assert.match = (value, pattern, message) => {
  if (!pattern.test(value))
    fail(
      message,
      value,
      pattern,
      "match",
      `The input did not match the regular expression ${pattern}`,
    );
};
assert.strict = assert;
module.exports = assert;
