/**
 * What Roku answers when the library asks for its safe area.
 *
 * Roku gives a channel the whole screen and no overscan or safe-zone value:
 * neither the Scene Graph nor react-native-roku's platform object reports one.
 * So every inset is 0, and the frame is the window, which is the full UI
 * resolution (1280 by 720 or 1920 by 1080 points). This is the one place that
 * says so: if the platform ever reports a safe zone, `rokuInsets` is the only
 * function that changes, and the provider, the view and the module follow.
 *
 * Roku TVs have square corners, so the corner-adapted insets are the insets.
 * Nothing here imports react-native, so node can test it.
 */

export interface EdgeInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The shape of the library's `onInsetsChange` event and of `initialWindowMetrics`. */
export interface Metrics {
  readonly insets: EdgeInsets;
  readonly verticalCornerAdaptedInsets: EdgeInsets;
  readonly horizontalCornerAdaptedInsets: EdgeInsets;
  readonly frame: Rect;
}

const NO_INSETS: EdgeInsets = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

/** The unsafe border of the screen, in points. Roku reports none. */
export function rokuInsets(): EdgeInsets {
  return NO_INSETS;
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** True when `size` is a window the library can lay out in. */
export function usableSize(
  size: { width?: unknown; height?: unknown } | null | undefined,
): boolean {
  return !!size && finite(size.width) && finite(size.height) && size.width > 0 && size.height > 0;
}

/** True when `value` is a rectangle of finite numbers with a size. */
export function usableFrame(value: Partial<Rect> | null | undefined): value is Rect {
  return !!value && finite(value.x) && finite(value.y) && usableSize(value);
}

/** The metrics for a view at `frame` (window coordinates). */
export function metricsFor(frame: Rect): Metrics {
  const insets = rokuInsets();
  return {
    insets,
    verticalCornerAdaptedInsets: insets,
    horizontalCornerAdaptedInsets: insets,
    frame: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
  };
}

/**
 * `initialWindowMetrics`: the metrics of a view that fills the window, or null
 * when the window has no size yet (the library then waits for the provider's
 * first event instead).
 */
export function windowMetrics(
  window: { width?: unknown; height?: unknown } | null | undefined,
): Metrics | null {
  return usableSize(window)
    ? metricsFor({ x: 0, y: 0, width: window!.width as number, height: window!.height as number })
    : null;
}

export function sameRect(a: Rect | null | undefined, b: Rect | null | undefined): boolean {
  return !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** The event `onInsetsChange` receives, as the native provider would send it. */
export function insetsEvent(frame: Rect): { nativeEvent: Metrics } {
  return { nativeEvent: metricsFor(frame) };
}
