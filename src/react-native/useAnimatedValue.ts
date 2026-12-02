import { useRef } from "react";
import { Color, Value, ValueXY, type ColorInput } from "../animation/legacyAnimated";

/** One `Animated.Value` for the lifetime of the component. The optional
 * config is accepted for upstream signature compatibility; `useNativeDriver`
 * has no meaning for the JavaScript animation executor. */
export function useAnimatedValue(initialValue: number, config?: { useNativeDriver?: boolean }) {
  const ref = useRef<Value | null>(null);
  if (ref.current === null) ref.current = new Value(initialValue, config);
  return ref.current;
}

/** One `Animated.ValueXY` for the lifetime of the component. */
export function useAnimatedValueXY(
  initialValue: { x: number; y: number },
  config?: { useNativeDriver?: boolean },
) {
  const ref = useRef<ValueXY | null>(null);
  if (ref.current === null) ref.current = new ValueXY(initialValue, config);
  return ref.current;
}

/** One `Animated.Color` for the lifetime of the component. */
export function useAnimatedColor(
  initialValue?: ColorInput,
  config?: { useNativeDriver?: boolean },
) {
  const ref = useRef<Color | null>(null);
  if (ref.current === null) ref.current = new Color(initialValue, config);
  return ref.current;
}
