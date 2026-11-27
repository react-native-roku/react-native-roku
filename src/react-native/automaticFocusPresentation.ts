import type { LayoutStyle } from "../layout/flexLayout";
import type { FocusPresentation } from "./nativeHostContext";
import type { PressableState } from "./primitives";
import { flattenStyle, rokuColor, type NativeStyle } from "./styleSheet";

type StyleFunction = (state: PressableState) => NativeStyle;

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
): FocusPresentation | undefined {
  const source = view && sources.get(view);
  const style = source?.style;
  if (!source || !style) return undefined;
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

/**
 * Qualifies only when the focused and resting styles are equal except for
 * `backgroundColor`, the function never reads `hovered`, and no call throws.
 * Reading `hovered` rules the card out for good; a call that throws only rules
 * out that function.
 */
function derive(style: StyleFunction, rendered: LayoutStyle, state: PressableState): Answer {
  readsHovered = false;
  try {
    const reusable = !state.pressed && !state.hovered;
    const focusedStyle =
      reusable && state.focused ? rendered : (flattenStyle(style(focusedProbe)) ?? {});
    const restingStyle =
      reusable && !state.focused ? rendered : (flattenStyle(style(restingProbe)) ?? {});
    if (readsHovered) return { style, value: null };
    const focusedColor = focusedStyle.backgroundColor,
      restingColor = restingStyle.backgroundColor;
    if (
      (typeof focusedColor !== "string" && typeof focusedColor !== "number") ||
      (typeof restingColor !== "string" && typeof restingColor !== "number") ||
      rokuColor(focusedColor) === rokuColor(restingColor)
    )
      return { style, value: null, focused: focusedStyle, resting: restingStyle };
    const keys = Object.getOwnPropertyNames(focusedStyle);
    let value: FocusPresentation | null = { focusedColor, restingColor };
    if (keys.length !== Object.getOwnPropertyNames(restingStyle).length) value = null;
    else
      for (const key of keys) {
        if (key === "backgroundColor") continue;
        if (
          !Object.hasOwn(restingStyle, key) ||
          !samePaintValue(focusedStyle[key], restingStyle[key])
        ) {
          value = null;
          break;
        }
      }
    return { style, value, focused: focusedStyle, resting: restingStyle };
  } catch {
    return readsHovered ? { style, value: null } : { style, value: null, threw: true };
  }
}
