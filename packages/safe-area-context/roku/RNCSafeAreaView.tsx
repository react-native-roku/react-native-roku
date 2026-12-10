/**
 * Roku implementation of the `RNCSafeAreaView` native component.
 *
 * react-native-roku finds this file through the "react-native-roku" entry in
 * package.json and calls the default export once, the first time the library
 * asks for `codegenNativeComponent('RNCSafeAreaView')`. The result is the
 * component the library's SafeAreaView renders.
 *
 * The native view is a View that adds the safe-area insets to its padding (or,
 * with mode="margin", to its margin) on each edge `edges` turns on. The insets
 * are the platform's (metrics.ts: none on Roku), so with no inset the view is a
 * plain View and its style is passed on untouched. The arithmetic is in edges.ts.
 */
import { forwardRef, useImperativeHandle, useMemo, useRef, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { insetStyle, readEdges, readMode } from "./edges.ts";
import { rokuInsets } from "./metrics.ts";
import { warnOnce } from "./warn.ts";

/** The part of react-native-roku's platform object this view uses. */
interface RokuPlatform {
  viewHandle(root: { readonly current: unknown }, methods: Record<string, unknown>): object;
}

interface SafeAreaViewProps {
  readonly children?: ReactNode;
  readonly style?: unknown;
  readonly mode?: unknown;
  readonly edges?: unknown;
  /** Corner-adapted insets are the insets on a TV (square corners), so the prop changes nothing. */
  readonly cornerAdaptation?: unknown;
  readonly [prop: string]: unknown;
}

export default function createSafeAreaView(platform: RokuPlatform) {
  return forwardRef<object, SafeAreaViewProps>(function RNCSafeAreaView(
    { mode, edges, cornerAdaptation: _cornerAdaptation, style, ...rest },
    ref,
  ) {
    const root = useRef<View>(null);
    const handle = useMemo(() => platform.viewHandle(root, {}), []);
    useImperativeHandle(ref, () => handle, [handle]);

    const added = useMemo(() => {
      const insets = rokuInsets();
      const modeName = readMode(mode, warnOnce);
      // Padding cannot be negative, so with no inset there is nothing to add.
      if (modeName === "padding" && !(insets.top || insets.right || insets.bottom || insets.left))
        return null;
      return insetStyle(
        StyleSheet.flatten(style as never) as Record<string, unknown> | undefined,
        modeName,
        readEdges(edges, warnOnce),
        insets,
        warnOnce,
      );
    }, [mode, edges, style]);

    return <View {...rest} ref={root} style={(added ? [style, added] : style) as never} />;
  });
}
