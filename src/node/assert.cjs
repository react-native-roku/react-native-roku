"use strict";
/** Node's `assert` for libraries that reach it. Deep equality compares plain data. */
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
function deepEqual(a, b, strict) {
  if (strict ? Object.is(a, b) : a == b || (a !== a && b !== b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof Map && b instanceof Map)
    return (
      a.size === b.size &&
      [...a].every(([key, value]) => b.has(key) && deepEqual(value, b.get(key), strict))
    );
  if (a instanceof Set && b instanceof Set)
    return a.size === b.size && [...a].every((value) => b.has(value));
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key], strict))
  );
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
assert.throws = (fn, expected, message) => {
  try {
    fn();
  } catch (error) {
    if (
      typeof expected === "function" &&
      expected.prototype !== undefined &&
      !(error instanceof expected)
    )
      throw error;
    if (expected instanceof RegExp && !expected.test(String(error?.message ?? error))) throw error;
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
