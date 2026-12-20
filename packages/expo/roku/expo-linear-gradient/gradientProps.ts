/**
 * Turns the props expo-linear-gradient's LinearGradient.js sends its native view
 * (colors as processColor numbers, `startPoint` and `endPoint` as [x, y]) into the
 * props of react-native-roku's own gradient (colors as color strings, `start` and
 * `end` as { x, y }).
 *
 * The colors need converting. The library sends `colors.map(processColor)`, and
 * react-native-roku's processColor gives a signed 32-bit 0xAARRGGBB number, as React Native
 * does on Android (so "#ff3366" is a negative number). The gradient reads a number as
 * unsigned 0xRRGGBBAA, rejects a negative one, and then draws nothing. Each number is
 * therefore written back as the "#rrggbbaa" string the gradient reads exactly. A value that
 * is not a number (a string, or the `undefined` processColor gives for a color it cannot
 * read) goes through unchanged.
 */
export interface NativeGradientProps {
  colors?: readonly unknown[];
  locations?: readonly number[] | null;
  startPoint?: readonly [number, number] | readonly number[] | null;
  endPoint?: readonly [number, number] | readonly number[] | null;
  /** Android only: smooths banding. Roku's gradient has no switch for it. */
  dither?: boolean;
  [prop: string]: unknown;
}

export interface RokuGradientProps {
  colors: readonly unknown[];
  locations?: readonly number[];
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  [prop: string]: unknown;
}

/** A processColor number (signed 0xAARRGGBB) as "#rrggbbaa". */
export function argbToHex(value: number): string {
  const argb = value >>> 0;
  const channel = (shift: number) => ((argb >>> shift) & 0xff).toString(16).padStart(2, "0");
  return `#${channel(16)}${channel(8)}${channel(0)}${channel(24)}`;
}

function point(value: readonly number[] | null | undefined): { x: number; y: number } | undefined {
  if (!value || value.length !== 2) return undefined;
  const [x, y] = value;
  return typeof x === "number" && typeof y === "number" ? { x, y } : undefined;
}

export function toRokuGradientProps(props: NativeGradientProps): RokuGradientProps {
  // `dither` is dropped on purpose: expo's own JS only sends it on Android.
  const { colors, locations, startPoint, endPoint, dither: _dither, ...rest } = props;
  const result: RokuGradientProps = {
    ...rest,
    colors: (colors ?? []).map((color) => (typeof color === "number" ? argbToHex(color) : color)),
  };
  if (locations) result.locations = locations;
  const start = point(startPoint);
  if (start) result.start = start;
  const end = point(endPoint);
  if (end) result.end = end;
  return result;
}
