"use strict";

function matchEntries(left, right, compare) {
  if (left.size !== right.size) return false;
  const available = [...right];
  for (const item of left) {
    const index = available.findIndex((candidate) => compare(item, candidate));
    if (index === -1) return false;
    available.splice(index, 1);
  }
  return true;
}

function sameBytes(left, right) {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index]);
}

function internalType(value) {
  if (Array.isArray(value)) return "array";
  if (value instanceof Date) return "date";
  if (value instanceof RegExp) return "regexp";
  if (value instanceof Error) return "error";
  if (value instanceof Map) return "map";
  if (value instanceof Set) return "set";
  if (value instanceof WeakMap || value instanceof WeakSet || value instanceof Promise)
    return "opaque";
  if (value instanceof DataView) return "view";
  if (
    value instanceof ArrayBuffer ||
    (typeof SharedArrayBuffer === "function" && value instanceof SharedArrayBuffer)
  )
    return "buffer";
  if (
    value instanceof Number ||
    value instanceof String ||
    value instanceof Boolean ||
    value instanceof Symbol ||
    (typeof BigInt === "function" && value instanceof BigInt)
  )
    return "boxed";
  return "object";
}

function compareObjectValues(a, b, kind, compare) {
  switch (kind) {
    case "array":
      return a.length === b.length;
    case "date":
      return Object.is(a.getTime(), b.getTime());
    case "regexp":
      return a.source === b.source && a.flags === b.flags && a.lastIndex === b.lastIndex;
    case "error":
      return (
        a.name === b.name &&
        a.message === b.message &&
        compare(a.cause, b.cause) &&
        compare(a.errors, b.errors)
      );
    case "map":
      return matchEntries(
        a,
        b,
        ([key, value], [otherKey, otherValue]) =>
          compare(key, otherKey) && compare(value, otherValue),
      );
    case "set":
      return matchEntries(a, b, compare);
    case "opaque":
      return false;
    case "boxed":
      return Object.is(a.valueOf(), b.valueOf());
    case "buffer":
      return sameBytes(new Uint8Array(a), new Uint8Array(b));
    case "view":
      return sameBytes(
        new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
        new Uint8Array(b.buffer, b.byteOffset, b.byteLength),
      );
    default:
      return true;
  }
}

function enumerableKeys(object, strict) {
  const keys = Object.keys(object);
  if (strict) {
    for (const key of Object.getOwnPropertySymbols(object))
      if (Object.prototype.propertyIsEnumerable.call(object, key)) keys.push(key);
  }
  return keys;
}

function deepEqual(a, b, strict, skipPrototype = false, seen) {
  if (strict ? Object.is(a, b) : a == b || (a !== a && b !== b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (strict && !skipPrototype && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b))
    return false;
  const kind = internalType(a);
  if (kind !== internalType(b)) return false;

  const pairs = seen ?? [new WeakMap(), new WeakMap()];
  const [left, right] = pairs;
  if (left.has(a) || right.has(b)) return left.get(a) === b && right.get(b) === a;
  left.set(a, b);
  right.set(b, a);
  const compare = (value, other) => deepEqual(value, other, strict, skipPrototype, pairs);
  try {
    if (!compareObjectValues(a, b, kind, compare)) return false;
    const keys = enumerableKeys(a, strict);
    return (
      keys.length === enumerableKeys(b, strict).length &&
      keys.every(
        (key) => Object.prototype.propertyIsEnumerable.call(b, key) && compare(a[key], b[key]),
      )
    );
  } finally {
    left.delete(a);
    right.delete(b);
  }
}

module.exports = deepEqual;
