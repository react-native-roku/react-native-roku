import type { LayoutStyle } from "../layout/flexLayout";
import type { FocusPaint, FocusPresentation, ScaleStep } from "./nativeHostContext";
import type { PressableState } from "./primitives";
import { flattenStyle, rokuColor, type NativeStyle } from "./styleSheet";

type StyleFunction = (state: PressableState) => NativeStyle;

declare const __DEV__: boolean;
const development = () => typeof __DEV__ !== "undefined" && __DEV__;

/**
 * Why a style function does not qualify, for the development hints. Only a
 * development build records it.
 */
export type DisqualifyReason =
  | { readonly kind: "hovered" }
  | { readonly kind: "threw"; readonly message: string }
  | {
      readonly kind: "style";
      /** The style key that differs, or whose values the early write cannot use. */
      readonly prop: string;
      /** The values are the wrong kind, rather than the key not being allowed to differ. */
      readonly values?: "color" | "opacity" | "transform";
    };

/**
 * What a Pressable lets a directional focus move know about its style function.
 * The Pressable's insertion effect keeps these fields equal to its last
 * committed render, so a render itself allocates nothing for this feature. A
 * `style` of undefined means the card is not a candidate (no style function, an
 * explicit presentation, disabled or not focusable).
 */
export interface AutomaticPresentationSource {
  style: StyleFunction | undefined;
  state: PressableState;
  paint: LayoutStyle;
  answer?: Answer;
}

/** What one derivation found. `value` is null when the style did not qualify. */
interface Answer {
  /** The style function last seen producing these samples. */
  style: StyleFunction;
  value: FocusPresentation | null;
  /** The two styles the derivation saw. Absent when the function reads
   * `hovered` or threw, so no styles were compared. */
  focused?: LayoutStyle;
  resting?: LayoutStyle;
  /** A call threw. Unlike reading `hovered`, which makes every function of this
   * Pressable ineligible, a throw may belong to one render's data, so the next
   * new style function is derived again. */
  threw?: true;
  /** Why `value` is null, in a development build. */
  reason?: DisqualifyReason;
}

const initialState: PressableState = { pressed: false, focused: false, hovered: false };
const sources = new WeakMap<object, AutomaticPresentationSource>();

export function registerAutomaticPresentation(view: object): AutomaticPresentationSource {
  const source: AutomaticPresentationSource = {
    style: undefined,
    state: initialState,
    paint: {},
  };
  sources.set(view, source);
  return source;
}

/**
 * The highlight of a focus move derived from the Pressable's style function, or
 * undefined when the card does not qualify. The style function is called when a
 * card becomes the source or target of a directional move, and only when the
 * answer is not already known. An answer stays valid for a new function (an
 * inline style is a new function on every render) while the style it renders
 * equals the one the derivation saw for the same focus state: the card is
 * assumed to render the same way, and the commit corrects any difference.
 */
export function automaticFocusPresentation(
  view: object | undefined,
  staticTitle?: FocusPresentation,
): FocusPresentation | undefined {
  const source = view && sources.get(view);
  const style = source?.style;
  // A static card has no style callback to predict. Only use a declared
  // label here. An unsafe dynamic style still declines the entire preview.
  if (!source || !style) return source && staticTitle?.label ? staticTitle : undefined;
  const answer = source.answer;
  if (answer) {
    if (answer.style === style) return answer.value ?? undefined;
    if (!answer.threw) {
      const { state } = source;
      // Reading `hovered` is permanent: the card never qualifies.
      if (!answer.focused) return undefined;
      if (
        !state.pressed &&
        !state.hovered &&
        samePaintValue(source.paint, state.focused ? answer.focused : answer.resting)
      ) {
        answer.style = style;
        return answer.value ?? undefined;
      }
    }
  }
  const next = derive(style, source.paint, source.state);
  source.answer = next;
  return next.value ?? undefined;
}

// Probes for the two variants. Reading `hovered` marks the style as depending on
// more than focus, which keeps the card out of automatic presentation.
let readsHovered = false;
const probe = (focused: boolean): PressableState =>
  Object.freeze({
    focused,
    pressed: false,
    get hovered() {
      readsHovered = true;
      return false;
    },
  });
const focusedProbe = probe(true);
const restingProbe = probe(false);

/** Values that are equal, looking into plain arrays and objects. */
function samePaintValue(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (depth > 3 || typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a)) {
    return (
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, index) => samePaintValue(value, b[index], depth + 1))
    );
  }
  if (Array.isArray(b)) return false;
  const prototype = Object.getPrototypeOf(a);
  if (prototype !== Object.prototype && prototype !== null) return false;
  if (Object.getPrototypeOf(b) !== prototype) return false;
  const keys = Object.getOwnPropertyNames(a);
  return (
    keys.length === Object.getOwnPropertyNames(b).length &&
    keys.every(
      (key) => Object.hasOwn(b, key) && samePaintValue(a[key as never], b[key as never], depth + 1),
    )
  );
}

const scaleKeys = new Set(["scale", "scaleX", "scaleY"]);

/** A transform array made only of finite `scale`, `scaleX` and `scaleY` steps. */
function scaleSteps(value: unknown): readonly ScaleStep[] | undefined {
  if (!Array.isArray(value)) return undefined;
  for (const step of value) {
    if (!step || typeof step !== "object" || Array.isArray(step)) return undefined;
    const keys = Object.keys(step);
    if (keys.length !== 1 || !scaleKeys.has(keys[0])) return undefined;
    if (!Number.isFinite((step as Record<string, unknown>)[keys[0]])) return undefined;
  }
  return value as readonly ScaleStep[];
}

const isColor = (value: unknown): value is string | number =>
  typeof value === "string" || typeof value === "number";

/**
 * Qualifies only when the focused and resting styles are equal except for
 * `backgroundColor`, uniform `borderColor`, `opacity` and scale steps. At least
 * one of those differs, the function never reads `hovered`, and no call throws.
 * A property that differs must have a value in both styles, so an early write
 * leaves the same fields the commit leaves. Reading `hovered` rules the card
 * out for good; a call that throws only rules out that function.
 */
function derive(style: StyleFunction, rendered: LayoutStyle, state: PressableState): Answer {
  readsHovered = false;
  try {
    const reusable = !state.pressed && !state.hovered;
    const focusedStyle =
      reusable && state.focused ? rendered : (flattenStyle(style(focusedProbe)) ?? {});
    const restingStyle =
      reusable && !state.focused ? rendered : (flattenStyle(style(restingProbe)) ?? {});
    if (readsHovered) return { style, value: null, ...note({ kind: "hovered" }) };
    const unqualified = (prop: string, values?: "color" | "opacity" | "transform"): Answer => ({
      style,
      value: null,
      focused: focusedStyle,
      resting: restingStyle,
      ...note({ kind: "style", prop, values }),
    });
    const keys = new Set([
      ...Object.getOwnPropertyNames(focusedStyle),
      ...Object.getOwnPropertyNames(restingStyle),
    ]);
    for (const key of keys) {
      if (
        key === "backgroundColor" ||
        key === "borderColor" ||
        key === "opacity" ||
        key === "transform"
      )
        continue;
      if (
        !Object.hasOwn(focusedStyle, key) ||
        !Object.hasOwn(restingStyle, key) ||
        !samePaintValue(focusedStyle[key], restingStyle[key])
      )
        return unqualified(key);
    }
    let presentation: FocusPresentation = {};
    const focusedColor = focusedStyle.backgroundColor,
      restingColor = restingStyle.backgroundColor;
    if (!samePaintValue(focusedColor, restingColor)) {
      if (!isColor(focusedColor) || !isColor(restingColor))
        return unqualified("backgroundColor", "color");
      if (rokuColor(focusedColor) !== rokuColor(restingColor))
        presentation = { focusedColor, restingColor };
    }
    const border = focusedStyle.borderColor,
      normal = restingStyle.borderColor;
    if (!samePaintValue(border, normal)) {
      // Only uniform, existing edges can be recolored without changing geometry.
      if (!isColor(border) || !isColor(normal)) return unqualified("borderColor", "color");
      if (
        typeof focusedStyle.borderWidth !== "number" ||
        !Number.isFinite(focusedStyle.borderWidth) ||
        focusedStyle.borderWidth <= 0 ||
        [...keys].some(
          (key) => key.startsWith("border") && key !== "borderColor" && key !== "borderWidth",
        )
      )
        return unqualified("borderColor");
      const focused = rokuColor(border),
        resting = rokuColor(normal);
      if (focused !== resting) presentation = { ...presentation, border: { focused, resting } };
    }
    const focusedOpacity = focusedStyle.opacity,
      restingOpacity = restingStyle.opacity;
    let focusedPaint: FocusPaint | undefined;
    let restingPaint: FocusPaint | undefined;
    if (!Object.is(focusedOpacity, restingOpacity)) {
      if (!Number.isFinite(focusedOpacity) || !Number.isFinite(restingOpacity))
        return unqualified("opacity", "opacity");
      focusedPaint = { opacity: focusedOpacity as number };
      restingPaint = { opacity: restingOpacity as number };
    }
    if (!samePaintValue(focusedStyle.transform, restingStyle.transform)) {
      const focusedSteps = scaleSteps(focusedStyle.transform),
        restingSteps = scaleSteps(restingStyle.transform);
      if (!focusedSteps || !restingSteps) return unqualified("transform", "transform");
      const origin = focusedStyle.transformOrigin;
      focusedPaint = { ...focusedPaint, transform: focusedSteps, transformOrigin: origin };
      restingPaint = { ...restingPaint, transform: restingSteps, transformOrigin: origin };
    }
    if (focusedPaint && restingPaint)
      presentation = { ...presentation, focused: focusedPaint, resting: restingPaint };
    const value =
      presentation.focusedColor !== undefined || presentation.border || focusedPaint
        ? presentation
        : null;
    return { style, value, focused: focusedStyle, resting: restingStyle };
  } catch (error) {
    return readsHovered
      ? { style, value: null, ...note({ kind: "hovered" }) }
      : {
          style,
          value: null,
          threw: true,
          ...note({
            kind: "threw",
            message: String((error as { message?: unknown } | null)?.message ?? error).slice(0, 80),
          }),
        };
  }
}

/** The reason, when a development build records one. */
function note(reason: DisqualifyReason): { reason?: DisqualifyReason } {
  return development() ? { reason } : {};
}

/**
 * Why the last derivation for this card found its style function unusable, for
 * a development hint. Undefined in a production build, for a card without a
 * style function and for a style that qualifies or does not change on focus.
 */
export function automaticDisqualification(view: object | undefined): DisqualifyReason | undefined {
  if (!development()) return undefined;
  const source = view && sources.get(view);
  return source?.style && source.answer?.style === source.style && !source.answer.value
    ? source.answer.reason
    : undefined;
}
