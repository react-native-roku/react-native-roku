/**
 * Turns the props expo-linear-gradient's LinearGradient.js sends its native view
 * (colors as processColor numbers, `startPoint` and `endPoint` as [x, y]) into the
 * props of react-native-roku's own gradient (colors as anything `processColor`
 * accepts, `start` and `end` as { x, y }).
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

function point(value: readonly number[] | null | undefined): { x: number; y: number } | undefined {
  if (!value || value.length !== 2) return undefined;
  const [x, y] = value;
  return typeof x === "number" && typeof y === "number" ? { x, y } : undefined;
}

export function toRokuGradientProps(props: NativeGradientProps): RokuGradientProps {
  // `dither` is dropped on purpose: expo's own JS only sends it on Android.
  const { colors, locations, startPoint, endPoint, dither: _dither, ...rest } = props;
  const result: RokuGradientProps = { ...rest, colors: colors ?? [] };
  if (locations) result.locations = locations;
  const start = point(startPoint);
  if (start) result.start = start;
  const end = point(endPoint);
  if (end) result.end = end;
  return result;
}
