import type { LayoutStyle } from "../layout/flexLayout";
import { captureStyle, sameStyle, type LayoutStyleSnapshot } from "../layout/layoutReuse";
import type { SceneFields } from "../scene/sceneGraph.types";

/**
 * React calls `commitUpdate` whenever a parent renders again and builds new
 * props, even when every value in them is the one the node already has (a new
 * style object with the same entries, a new inline callback). Nothing about
 * such a node needs to be laid out, planned or written, so it must not count
 * as a change. These helpers decide that by value.
 */

const none: Pick<ReadonlySet<string>, "has"> = new Set<string>();

/**
 * A detached copy of a style, taken when its props were accepted: apps mutate
 * style objects and transform arrays in place and render again, so a style
 * can only be compared with a copy of what it was. `null` is no style;
 * `undefined` is a style that cannot be copied, which never compares equal.
 */
export type StyleCapture = LayoutStyleSnapshot | null | undefined;

export function captureStyleOf(style: LayoutStyle | undefined): StyleCapture {
  return style ? captureStyle(style, none) : null;
}

function sameCapturedStyle(style: LayoutStyle | undefined, capture: StyleCapture): boolean {
  if (capture === null) return style === undefined || style === null;
  return !!style && !!capture && sameStyle(style, capture, none);
}

/**
 * Whether two values are the same but for the identity of functions: handlers
 * are read from the node when they are called, so a new closure is not a change.
 * Scene node references and other objects with their own identity compare by it.
 */
function sameValue(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === "function" && typeof b === "function") return true;
  if (depth > 16 || !a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const length = a.length;
    for (let index = 0; index < length; index++) {
      if (!(index in a)) continue;
      const left: unknown = a[index];
      const right: unknown = b[index];
      if (!Object.is(left, right) && !sameValue(left, right, depth + 1)) return false;
    }
    return true;
  }
  const proto = Object.getPrototypeOf(a);
  if (proto !== Object.prototype && proto !== null) return false;
  if (Object.getPrototypeOf(b) !== proto) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  for (const key of keys) {
    if (!Object.hasOwn(right, key)) return false;
    const previous = left[key];
    const next = right[key];
    if (!Object.is(previous, next) && !sameValue(previous, next, depth + 1)) return false;
  }
  return true;
}

/** Authored scene fields: equal values, or the same frozen (generated) object. */
export function sameFieldBag(
  a: SceneFields | undefined,
  b: SceneFields | undefined,
  isGenerated: (fields: SceneFields) => boolean,
): boolean {
  if (a === b) return a === undefined || Object.isFrozen(a) || isGenerated(a);
  if (!a || !b) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(b, key)) return false;
    const x = a[key],
      y = b[key];
    // Scene node references are capabilities and compare by identity only.
    if (x && typeof x === "object" && !Array.isArray(x) && "id" in x && "type" in x) {
      if (x !== y) return false;
    } else if (typeof x === "function" || (!Object.is(x, y) && !sameValue(x, y))) {
      return false;
    }
  }
  return true;
}

function sameEventKeys(a: object | undefined, b: object | undefined): boolean {
  if (a === b) return true;
  const keys = Object.keys(a ?? {});
  const next = b ?? {};
  if (keys.length !== Object.keys(next).length) return false;
  for (const key of keys) if (!Object.hasOwn(next, key)) return false;
  return true;
}

interface Layout {
  readonly [key: string]: unknown;
  readonly style?: LayoutStyle;
  readonly radiusStyle?: LayoutStyle;
}

/**
 * The layout of a host element, by value. `style` and `radiusStyle` compare
 * with the copies taken when they were last accepted.
 */
export function sameLayout(
  previous: Layout | undefined,
  next: Layout | undefined,
  style: StyleCapture,
  radius: StyleCapture,
): boolean {
  if (!sameCapturedStyle(next?.style, style) || !sameCapturedStyle(next?.radiusStyle, radius))
    return false;
  if (previous === next) return true;
  if (!previous || !next) return false;
  // The style the node holds now is what a layout reads: if it was mutated since it was
  // accepted, the new one has to equal that as well as the copy.
  if (
    (previous.style !== next.style && !sameValue(previous.style, next.style)) ||
    (previous.radiusStyle !== next.radiusStyle &&
      !sameValue(previous.radiusStyle, next.radiusStyle))
  )
    return false;
  const keys = Object.keys(previous);
  if (keys.length !== Object.keys(next).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(next, key)) return false;
    if (key === "style" || key === "radiusStyle") continue;
    // A view handle is an identity, whatever it holds.
    if (key === "view") {
      if (previous[key] !== next[key]) return false;
      continue;
    }
    const before = previous[key];
    const after = next[key];
    if (!Object.is(before, after) && !sameValue(before, after)) return false;
  }
  return true;
}

export interface HostPropsView {
  readonly fields?: SceneFields;
  readonly events?: object;
  readonly layout?: object;
  readonly backgroundFields?: SceneFields;
}

/**
 * Whether new props leave everything a node's fields, layout and events are
 * made of as it was. Handlers may be new closures; the node reads them when
 * they are called.
 */
export function sameHostProps(
  previous: HostPropsView,
  next: HostPropsView,
  style: StyleCapture,
  radius: StyleCapture,
  isGenerated: (fields: SceneFields) => boolean,
): boolean {
  return (
    sameEventKeys(previous.events, next.events) &&
    sameFieldBag(previous.fields, next.fields, isGenerated) &&
    sameFieldBag(previous.backgroundFields, next.backgroundFields, isGenerated) &&
    sameLayout(
      previous.layout as Layout | undefined,
      next.layout as Layout | undefined,
      style,
      radius,
    )
  );
}
