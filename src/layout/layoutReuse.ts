import type { LayoutStyle } from "./flexLayout";

const unsupported = Symbol("uncacheable layout value");
const builtinObjectProperties = new Set([
  "constructor",
  "__defineGetter__",
  "__defineSetter__",
  "hasOwnProperty",
  "__lookupGetter__",
  "__lookupSetter__",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toString",
  "valueOf",
  "__proto__",
  "toLocaleString",
]);

export function hasOnlyBuiltinObjectPrototypeFields() {
  for (const key of Object.getOwnPropertyNames(Object.prototype))
    if (!builtinObjectProperties.has(key)) return false;
  return true;
}

/** Preserve numeric/type distinctions and detached nested style values. JSON
 * would confuse null with NaN and could bypass the ordinary layout validator. */
function capture(value: unknown, depth = 0): unknown {
  if (depth > 16) return unsupported;
  if (value === null || ["undefined", "string", "number", "boolean"].includes(typeof value))
    return value;
  if (Array.isArray(value)) {
    const items = value.map((item) => capture(item, depth + 1));
    return items.includes(unsupported) ? unsupported : items;
  }
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const entries = Object.entries(value).map(
      ([key, item]) => [key, capture(item, depth + 1)] as const,
    );
    return entries.some(([, item]) => item === unsupported)
      ? unsupported
      : Object.fromEntries(entries);
  }
  return unsupported;
}

function same(left: unknown, right: unknown, depth = 0): boolean {
  if (Object.is(left, right)) return true;
  if (depth > 16 || !left || !right || typeof left !== "object" || typeof right !== "object")
    return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (index in left !== index in right) return false;
      const current: unknown = left[index];
      const previous: unknown = right[index];
      if (!Object.is(current, previous) && !same(current, previous, depth + 1)) return false;
    }
    return true;
  }
  if (
    Object.getPrototypeOf(left) !== Object.prototype ||
    Object.getPrototypeOf(right) !== Object.prototype
  )
    return false;
  const entries = Object.entries(left);
  return (
    entries.length === Object.keys(right).length &&
    entries.every(
      ([key, value]) =>
        Object.hasOwn(right, key) &&
        same(value, (right as Record<string, unknown>)[key], depth + 1),
    )
  );
}

export interface LayoutStyleSnapshot {
  readonly values: LayoutStyle;
  readonly count: number;
  readonly ignored: Pick<ReadonlySet<string>, "has"> | undefined;
}
function plainStyle(style: LayoutStyle) {
  const proto = Object.getPrototypeOf(style);
  return proto === Object.prototype || proto === null;
}

/** Detached copy of a value for later comparison, or `uncapturable` when the
 * value holds objects other than plain objects and arrays. */
export const uncapturable: unique symbol = Symbol("uncapturable value");
export function captureValue(value: unknown): unknown {
  const captured = capture(value);
  return captured === unsupported ? uncapturable : captured;
}
export function sameCapturedValue(value: unknown, captured: unknown): boolean {
  return captured !== uncapturable && (Object.is(value, captured) || same(value, captured));
}

/** Snapshot of a style's own properties except `ignored` keys. Styles with a
 * custom prototype or uncapturable values have no snapshot. */
export function captureStyle(
  style: LayoutStyle,
  ignored?: Pick<ReadonlySet<string>, "has">,
): LayoutStyleSnapshot | undefined {
  if (!plainStyle(style)) return undefined;
  const values: Record<string, unknown> = Object.create(null);
  let count = 0;
  for (const key of Object.getOwnPropertyNames(style)) {
    if (ignored?.has(key)) continue;
    // Most style entries are scalars. Only nested values need a detached copy.
    const value = style[key];
    switch (typeof value) {
      case "number":
      case "string":
      case "boolean":
      case "undefined":
        values[key] = value;
        break;
      case "object": {
        const item = value === null ? null : capture(value);
        if (item === unsupported) return undefined;
        values[key] = item;
        break;
      }
      default:
        return undefined;
    }
    count++;
  }
  return { values, count, ignored };
}
/** Compares a style with a snapshot on every key outside `ignored`. The
 * snapshot may have been captured with fewer ignored keys. */
export function sameStyle(
  style: LayoutStyle,
  captured: LayoutStyleSnapshot,
  ignored?: Pick<ReadonlySet<string>, "has">,
): boolean {
  if (!plainStyle(style)) return false;
  let expected = captured.count;
  if (ignored && captured.ignored !== ignored) {
    expected = 0;
    for (const key in captured.values) if (!ignored.has(key)) expected++;
  }
  let count = 0;
  for (const key of Object.getOwnPropertyNames(style)) {
    if (ignored?.has(key)) continue;
    const previous = captured.values[key];
    if (previous === undefined && !Object.hasOwn(captured.values, key)) return false;
    const current = style[key];
    if (!Object.is(current, previous) && !same(current, previous)) return false;
    count++;
  }
  return count === expected;
}
