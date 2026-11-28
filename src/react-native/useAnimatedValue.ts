import { useRef } from "react";
import { Value } from "../animation/legacyAnimated";

/** One `Animated.Value` for the lifetime of the component. The optional
 * config is accepted for upstream signature compatibility; `useNativeDriver`
 * has no meaning for the JavaScript animation executor. */
export function useAnimatedValue(initialValue: number, _config?: { useNativeDriver?: boolean }) {
  const ref = useRef<Value | null>(null);
  if (ref.current === null) ref.current = new Value(initialValue);
  return ref.current;
}
