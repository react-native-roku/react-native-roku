import {
  createElement,
  forwardRef,
  useImperativeHandle,
  type ReactNode,
  type Ref,
  type ForwardRefExoticComponent,
  type RefAttributes,
} from "react";
import { degraded } from "../host/degrade";
import { View } from "../react-native/primitives";

/**
 * Libraries that have no Roku equivalent (a web view, maps, a cast sender, a
 * Skia canvas). Each one resolves to a replacement that keeps the library's
 * import shape, draws an empty view with the style it was given, never says
 * that something loaded or connected when it did not, and warns once in
 * development with what to use on Roku (docs/compatibility.md,
 * docs/failure-policy.md).
 */
export const NO_ROKU_EQUIVALENT = "C32_PLATFORM_API";

/** The one development warning for a library. */
export function noRokuEquivalent(library: string, advice: string): void {
  degraded(
    NO_ROKU_EQUIVALENT,
    `${library} has no Roku equivalent, so it draws an empty view and reports nothing as loaded or connected. ${advice} Guard its use with Platform.OS.`,
    `${NO_ROKU_EQUIVALENT}:${library}`,
  );
}

/** The view props worth passing to the empty view: size comes from `style`. */
export interface BlankViewProps {
  readonly style?: unknown;
  readonly testID?: string;
  readonly nativeID?: string;
  readonly pointerEvents?: "auto" | "none" | "box-none" | "box-only";
  readonly onLayout?: (event: never) => void;
  readonly children?: ReactNode;
}

/**
 * A component that draws an empty View with the given style (and its children
 * when `withChildren`), warns once, and exposes `methods` on its ref.
 */
export function blankView<P extends object = BlankViewProps>(
  library: string,
  advice: string,
  options: {
    readonly withChildren?: boolean;
    readonly style?: (props: P) => unknown;
    readonly methods?: () => object;
  } = {},
): ForwardRefExoticComponent<P & RefAttributes<unknown>> {
  const component = forwardRef<unknown, P>((props, ref: Ref<unknown>) => {
    noRokuEquivalent(library, advice);
    useImperativeHandle(ref, () => options.methods?.() ?? {}, []);
    const view = props as BlankViewProps;
    return createElement(
      View,
      {
        style: (options.style?.(props as unknown as P) ?? view.style) as never,
        testID: view.testID,
        nativeID: view.nativeID,
        pointerEvents: view.pointerEvents,
        onLayout: view.onLayout as never,
      },
      options.withChildren ? view.children : undefined,
    );
  });
  component.displayName = library;
  return component as ForwardRefExoticComponent<P & RefAttributes<unknown>>;
}
