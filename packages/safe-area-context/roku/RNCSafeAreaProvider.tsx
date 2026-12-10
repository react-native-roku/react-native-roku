/**
 * Roku implementation of the `RNCSafeAreaProvider` native component.
 *
 * react-native-roku finds this file through the "react-native-roku" entry in
 * package.json and calls the default export once, the first time the library
 * asks for `codegenNativeComponent('RNCSafeAreaProvider')`. The result is the
 * component the library's SafeAreaProvider and SafeAreaListener render.
 *
 * The native view is a View that reports its insets and its frame through
 * `onInsetsChange`. The library's SafeAreaProvider renders no children until the
 * first event arrives, so this view sends one after it mounts, with the window as
 * its frame. When the view has been laid out it sends another if the frame it
 * measured in the window is different, for a provider that is not full screen.
 * An event is sent only when the frame changed, so a listener that sets state
 * cannot start a loop.
 */
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { View, useWindowDimensions } from "react-native";
import {
  insetsEvent,
  sameRect,
  usableFrame,
  usableSize,
  type Metrics,
  type Rect,
} from "./metrics.ts";

/** The part of react-native-roku's platform object this view uses. */
interface RokuPlatform {
  viewHandle(root: { readonly current: unknown }, methods: Record<string, unknown>): object;
}

interface ProviderProps {
  readonly children?: ReactNode;
  readonly style?: unknown;
  readonly onInsetsChange?: (event: { nativeEvent: Metrics }) => void;
  readonly onLayout?: (event: unknown) => void;
  readonly [prop: string]: unknown;
}

export default function createSafeAreaProvider(platform: RokuPlatform) {
  return forwardRef<object, ProviderProps>(function RNCSafeAreaProvider(
    { onInsetsChange, onLayout, ...rest },
    ref,
  ) {
    const root = useRef<View>(null);
    const handle = useMemo(() => platform.viewHandle(root, {}), []);
    useImperativeHandle(ref, () => handle, [handle]);

    // The latest callbacks, so a new function every render does not send a new event.
    const callbacks = useRef({ onInsetsChange, onLayout });
    callbacks.current = { onInsetsChange, onLayout };
    const sent = useRef<Rect | null>(null);
    const send = useCallback((frame: Rect) => {
      if (sameRect(sent.current, frame)) return;
      sent.current = frame;
      callbacks.current.onInsetsChange?.(insetsEvent(frame));
    }, []);

    const window = useWindowDimensions();
    // A layout effect, so the library's provider renders its children in the same task as the
    // first commit and the app's first screen is not held back by one more pass.
    useLayoutEffect(() => {
      // Once, after the first commit; later changes arrive through the layout.
      if (sent.current === null && usableSize(window))
        send({ x: 0, y: 0, width: window.width, height: window.height });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleLayout = useCallback(
      (event: unknown) => {
        callbacks.current.onLayout?.(event);
        (
          handle as { measureInWindow?: (done: (...frame: number[]) => void) => void }
        ).measureInWindow?.((x, y, width, height) => {
          const frame = { x, y, width, height };
          if (usableFrame(frame)) send(frame);
        });
      },
      [handle, send],
    );

    return <View {...rest} ref={root} onLayout={handleLayout} />;
  });
}
