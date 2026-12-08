import {
  createContext,
  createElement,
  forwardRef,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
  type ComponentPropsWithoutRef,
} from "react";
import { useNativeHost } from "./nativeHostContext";
import { View } from "./primitives";
import { flattenStyle, type NativeStyle } from "./styleSheet";
import type { NativeViewHandle } from "./nativeViewHandle";
import { RokuHostError } from "../scene/sceneGraph.types";
import { degraded, warnOnce } from "../host/degrade";

interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}
interface Frame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
const ZERO = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });
export const SafeAreaInsetsContext = createContext<Insets | null>(null);
export const SafeAreaFrameContext = createContext<Frame | null>(null);
export const initialWindowMetrics = null;

export function SafeAreaProvider({
  children,
  initialMetrics,
}: {
  readonly children?: ReactNode;
  readonly initialMetrics?: { insets: Insets; frame: Frame } | null;
}) {
  const host = useNativeHost();
  const insets = initialMetrics?.insets ?? ZERO,
    frame = initialMetrics?.frame ?? { x: 0, y: 0, ...host.viewport };
  for (const value of Object.values(insets))
    if (!Number.isFinite(value) || value < 0)
      throw new RokuHostError("C03_SAFE_AREA", "Insets must be finite and nonnegative");
  return createElement(
    SafeAreaInsetsContext.Provider,
    { value: insets },
    createElement(SafeAreaFrameContext.Provider, { value: frame }, children),
  );
}
export function useSafeAreaInsets(): Insets {
  return useContext(SafeAreaInsetsContext) ?? ZERO;
}
export function useSafeAreaFrame(): Frame {
  const host = useNativeHost();
  return useContext(SafeAreaFrameContext) ?? { x: 0, y: 0, ...host.viewport };
}
export const SafeAreaView = forwardRef<
  NativeViewHandle,
  ComponentPropsWithoutRef<typeof View> & { readonly edges?: readonly (keyof Insets)[] }
>(({ style: authoredStyle, edges, children, ...viewProps }, ref) => {
  const insets = useSafeAreaInsets(),
    style = flattenStyle(authoredStyle) ?? {},
    padding: Record<string, number> = {};
  for (const edge of edges ?? ["top", "right", "bottom", "left"]) {
    if (!insets[edge]) continue;
    const name = `padding${edge[0].toUpperCase()}${edge.slice(1)}`;
    const axis =
      style[edge === "top" || edge === "bottom" ? "paddingVertical" : "paddingHorizontal"];
    const authored = style[name] ?? axis ?? style.padding ?? 0;
    let points: number;
    if (typeof authored === "number") {
      points = authored;
    } else {
      degraded(
        "C03_SAFE_AREA",
        "A safe-area edge uses point padding and its inset because relative padding cannot be added.",
        "safe-area-relative-padding",
      );
      points =
        [axis, style.padding].find((value): value is number => typeof value === "number") ?? 0;
    }
    padding[name] = points + insets[edge];
  }
  return createElement(View, { ...viewProps, ref, style: [style, padding] }, children);
});
SafeAreaView.displayName = "RokuSafeAreaView";

const warnSafeAreaObserver = () =>
  warnOnce(
    "safe-area-observer",
    "C03_SAFE_AREA_CALLBACK",
    "A safe-area callback failed. Later committed measurements can still be observed.",
  );

/** A View that reports the insets and frame it sits in: once after it mounts and again when
 * either changes (the library's native view reports through `onChange`). */
export const SafeAreaListener = forwardRef<
  NativeViewHandle,
  {
    readonly children?: ReactNode;
    readonly style?: NativeStyle;
    readonly onChange?: (metrics: { insets: Insets; frame: Frame }) => void;
    readonly nativeID?: string;
    readonly testID?: string;
  }
>(({ onChange, children, ...rest }, ref) => {
  const insets = useSafeAreaInsets(),
    frame = useSafeAreaFrame(),
    latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (!latest.current) return;
    try {
      void Promise.resolve(latest.current({ insets, frame })).catch(warnSafeAreaObserver);
    } catch {
      warnSafeAreaObserver();
    }
  }, [
    insets.top,
    insets.right,
    insets.bottom,
    insets.left,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
  ]);
  return createElement(View, { ...rest, ref }, children);
});
SafeAreaListener.displayName = "RokuSafeAreaListener";

export const SafeAreaConsumer = SafeAreaInsetsContext.Consumer;
export { SafeAreaInsetsContext as SafeAreaContext };
export { useSafeAreaInsets as useSafeArea };
export * from "../compatibility/safeArea";
