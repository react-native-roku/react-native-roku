/**
 * What react-native-safe-area-context 5.11.1's native boundary does on Roku.
 *
 * Every native name the library asks for, and every member, prop, event field
 * and value its spec files declare (src/specs/NativeSafeAreaContext.ts,
 * NativeSafeAreaProvider.ts, NativeSafeAreaView.ts, and the EdgeMode type in
 * src/SafeArea.types.ts), is listed here as:
 *
 *   works        does what the library documents
 *   partial      does part of it; the note says what is missing
 *   not-on-roku  does nothing on Roku; the note says why
 *
 * coverage.test.mjs parses the library's files and fails when a name is missing
 * here, so a new upstream prop shows up as a failing test instead of silently
 * doing nothing. The counts are the library's Roku health number.
 *
 * The one thing Roku cannot supply is a safe area: it gives a channel the whole
 * screen and reports no overscan or safe zone, so every inset is 0 (metrics.ts).
 * Everything else the library asks of the platform works.
 */
export type Status = "works" | "partial" | "not-on-roku";
export interface Entry {
  readonly status: Status;
  /** Required for "partial" and "not-on-roku". */
  readonly note?: string;
}
export type Table = Readonly<Record<string, Entry>>;

const works: Entry = { status: "works" };
const worksNote = (note: string): Entry => ({ status: "works", note });
const partial = (note: string): Entry => ({ status: "partial", note });

const ZERO_INSETS =
  "always 0 on every edge: Roku gives a channel the whole screen and reports no overscan or safe zone";
const SQUARE = "the same as the insets, which is right for a TV panel with square corners";

/** The three native names the library looks up (TurboModuleRegistry.get, codegenNativeComponent). */
export const names: Table = {
  RNCSafeAreaContext: worksNote(
    "a module, optional in the library; supplied by roku/RNCSafeAreaContext.ts",
  ),
  RNCSafeAreaProvider: worksNote("a view; supplied by roku/RNCSafeAreaProvider.tsx"),
  RNCSafeAreaView: worksNote("a view; supplied by roku/RNCSafeAreaView.tsx"),
};

/** Members of the `RNCSafeAreaContext` module (`Spec`). */
export const moduleMembers: Table = {
  getConstants: works,
};

/** Constants of `getConstants()`. */
export const constants: Table = {
  initialWindowMetrics: partial(
    `the window as frame and no insets; absent while the window has no size, which the library accepts; the insets are ${ZERO_INSETS}`,
  ),
};

/** Fields of `initialWindowMetrics`. */
export const metricsFields: Table = {
  insets: partial(ZERO_INSETS),
  verticalCornerAdaptedInsets: worksNote(SQUARE),
  horizontalCornerAdaptedInsets: worksNote(SQUARE),
  frame: worksNote("the window, from react-native's Dimensions"),
};

/** Props of `RNCSafeAreaProvider` (the ViewProps it extends are passed to the view as usual). */
export const providerProps: Table = {
  onInsetsChange: worksNote(
    "sent once after the view mounts, then again when its frame in the window changes; never sent twice for the same frame",
  ),
};

/** Fields of the `onInsetsChange` event. */
export const eventFields: Table = {
  insets: partial(ZERO_INSETS),
  verticalCornerAdaptedInsets: worksNote(SQUARE),
  horizontalCornerAdaptedInsets: worksNote(SQUARE),
  frame: worksNote("the view's rectangle in the window, measured after layout"),
};

/** Props of `RNCSafeAreaView` (the ViewProps it extends are passed to the view as usual). */
export const viewProps: Table = {
  mode: worksNote("padding or margin; any other value is padding, with one warning"),
  edges: partial(
    "each edge off, additive or maximum, as the library documents; with Roku's zero insets nothing moves; a padding or margin authored as a percentage, or with start or end, cannot have an inset added and is left as authored, with one warning",
  ),
  cornerAdaptation: worksNote(`accepted; the corner-adapted insets are ${SQUARE}`),
};

/** The edges of `RNCSafeAreaView.edges`. */
export const edgeNames: Table = {
  top: works,
  right: works,
  bottom: works,
  left: works,
};

/** The values of the enumerated props, written `prop=value`. */
export const values: Table = {
  "mode=padding": works,
  "mode=margin": works,
  "cornerAdaptation=none": works,
  "cornerAdaptation=vertical": worksNote(SQUARE),
  "cornerAdaptation=horizontal": worksNote(SQUARE),
  "edge=off": works,
  "edge=additive": works,
  "edge=maximum": works,
};

/** Every table, for the health number. */
export const tables = {
  names,
  "module members": moduleMembers,
  constants,
  "metrics fields": metricsFields,
  "provider props": providerProps,
  "event fields": eventFields,
  "view props": viewProps,
  "edge names": edgeNames,
  values,
} as const;

export function count(table: Table): Record<Status | "total", number> {
  const result = { works: 0, partial: 0, "not-on-roku": 0, total: 0 };
  for (const entry of Object.values(table)) {
    result[entry.status] += 1;
    result.total += 1;
  }
  return result;
}
