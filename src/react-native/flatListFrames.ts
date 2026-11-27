import { RokuHostError } from "../scene/sceneGraph.types";

/** Pure key and frame derivation for FlatList.
 *
 * Inline keyExtractor/getItemLayout callbacks get a new identity on every
 * parent render. Rebuilding every key and frame for that would cost O(N) per
 * render. Instead, a changed callback (or extraData) is first compared with
 * the cached result over the mounted rows, their neighbours and both list
 * ends. Only a difference there, or new data, rebuilds the whole list. Equal
 * rebuilt results keep their previous array identity. */

export type KeyExtractor<T> = (item: T, index: number) => string;
export type ItemLayout<T> = (
  data: readonly T[] | null | undefined,
  index: number,
) => { length: number; offset: number; index?: number };

export interface IndexRange {
  readonly first: number;
  readonly last: number;
}

export function itemKey<T>(item: T, index: number): string {
  if (typeof item === "object" && item !== null) {
    const keyed = item as { key?: unknown; id?: unknown };
    if (keyed.key != null) return String(keyed.key);
    if (keyed.id != null) return String(keyed.id);
  }
  return String(index);
}

export interface CollectionKeys<T> {
  readonly data: readonly T[];
  readonly extract: KeyExtractor<T> | undefined;
  readonly extraData: unknown;
  /** keyExtractor output, as reported in viewability tokens. */
  readonly keys: readonly string[];
  /** Unique keys for cells, measurements and anchors. This is the same array
   * as `keys` unless some keys repeat. */
  readonly cellKeys: readonly string[];
  /** Each repeated key once, in the order it first repeats. */
  readonly duplicates: readonly string[];
}

function extractKey<T>(extract: KeyExtractor<T> | undefined, item: T, index: number) {
  return extract?.(item, index) ?? itemKey(item, index);
}

/** React Native warns about repeated keys instead of failing. Later rows with
 * a repeated key get a generated key that no other row uses, so rendering
 * stays deterministic for the same data. Sparse slots stay empty. */
export function deriveKeys<T>(
  data: readonly T[],
  extract: KeyExtractor<T> | undefined,
): Pick<CollectionKeys<T>, "keys" | "cellKeys" | "duplicates"> {
  const seen = new Set<string>();
  let repeated: Set<string> | undefined;
  const keys = data.map((item, index) => {
    const key = extractKey(extract, item, index);
    if (seen.has(key)) (repeated ??= new Set()).add(key);
    else seen.add(key);
    return key;
  });
  if (!repeated) return { keys, cellKeys: keys, duplicates: [] };
  const used = new Set<string>(),
    suffixes = new Map<string, number>();
  const cellKeys = keys.map((key) => {
    if (!used.has(key)) {
      used.add(key);
      return key;
    }
    let suffix = suffixes.get(key) ?? 1,
      candidate: string;
    do candidate = key + "~" + suffix++;
    while (seen.has(candidate) || used.has(candidate));
    suffixes.set(key, suffix);
    used.add(candidate);
    return candidate;
  });
  return { keys, cellKeys, duplicates: [...repeated] };
}

function sameEntries(a: readonly unknown[], b: readonly unknown[]) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    if (index in a !== index in b || a[index] !== b[index]) return false;
  }
  return true;
}

/** Indices compared when only a callback identity or extraData changed:
 * both list ends plus the mounted rows and one neighbour on each side. */
function checkedIndices(length: number, window: IndexRange) {
  const result = new Set<number>();
  if (length === 0) return result;
  result.add(0);
  result.add(length - 1);
  const first = Math.max(0, window.first - 1),
    last = Math.min(length - 1, window.last);
  for (let index = first; index <= last; index++) result.add(index);
  return result;
}

export function resolveKeys<T>(
  previous: CollectionKeys<T> | null,
  data: readonly T[],
  extract: KeyExtractor<T> | undefined,
  extraData: unknown,
  window: IndexRange,
): CollectionKeys<T> {
  if (
    previous &&
    previous.data === data &&
    previous.keys.length === data.length &&
    (previous.extract == null) === (extract == null)
  ) {
    if (previous.extract === extract && previous.extraData === extraData) return previous;
    let unchanged = true;
    for (const index of checkedIndices(data.length, window)) {
      if (index in data && extractKey(extract, data[index], index) !== previous.keys[index]) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return { ...previous, extract, extraData };
  }
  const next = deriveKeys(data, extract);
  if (previous && sameEntries(previous.keys, next.keys))
    return { ...previous, data, extract, extraData };
  return { data, extract, extraData, ...next };
}

export interface CollectionFrame {
  readonly offset: number;
  readonly length: number;
  readonly alignmentLength: number;
  readonly measured: boolean;
}

export interface CollectionLayout {
  readonly frames: readonly CollectionFrame[];
  readonly total: number;
  readonly average: number;
  /** Frames are dense with nondecreasing offsets and ends, so window bounds
   * can use binary search. */
  readonly ordered: boolean;
  /** First index without a declared or measured metric, or frames.length. */
  readonly firstUnmeasured: number;
  /** Declared offset of the first item; frames are relative to it. */
  readonly start: number;
}

export interface LayoutInputs<T> {
  readonly data: readonly T[];
  readonly getItemLayout: ItemLayout<T> | undefined;
  /** Separators make declared lengths span to the next declared offset. */
  readonly separated: boolean;
  readonly cellKeys: readonly string[];
  readonly measurements: ReadonlyMap<string, number>;
  readonly measurementVersion: number;
  /** Estimated length for unmeasured rows before anything is measured. */
  readonly estimate: number;
  readonly extraData: unknown;
}

export interface CollectionLayoutState<T> extends Omit<LayoutInputs<T>, "measurements"> {
  readonly layout: CollectionLayout;
}

function frameAt<T>(
  inputs: LayoutInputs<T>,
  index: number,
  start: number,
  cursor: number,
  average: number,
): CollectionFrame {
  const { data, getItemLayout } = inputs;
  const declared = getItemLayout?.(data, index),
    next =
      inputs.separated && index + 1 < data.length ? getItemLayout?.(data, index + 1) : undefined,
    measured = inputs.measurements.get(inputs.cellKeys[index]);
  const length =
    (declared && next ? next.offset - declared.offset : declared?.length) ?? measured ?? average;
  return {
    offset: declared ? declared.offset - start : cursor,
    length,
    alignmentLength: declared?.length ?? length,
    measured: declared != null || measured != null,
  };
}

export function deriveLayout<T>(inputs: LayoutInputs<T>): CollectionLayout {
  const { data, getItemLayout } = inputs;
  const known = [...inputs.measurements.values()],
    average = known.length
      ? known.reduce((sum, value) => sum + value, 0) / known.length
      : inputs.estimate;
  const start = data.length && getItemLayout ? getItemLayout(data, 0).offset : 0;
  let cursor = 0,
    frameCount = 0,
    firstUnmeasured = data.length,
    lastOffset = -Infinity,
    ordered = data.length >= 64;
  const frames = data.map((_item, index) => {
    frameCount++;
    const frame = frameAt(inputs, index, start, cursor, average),
      { offset: position, length, alignmentLength } = frame;
    if (
      !Number.isFinite(length) ||
      length < 0 ||
      !Number.isFinite(alignmentLength) ||
      alignmentLength < 0 ||
      !Number.isFinite(position) ||
      position < cursor - 0.5
    )
      throw new RokuHostError(
        "C05_LIST_GEOMETRY",
        "Collection geometry must be finite and ordered",
      );
    const end = position + length;
    // Geometry tolerates fractional overlap. Compare offsets and ends
    // independently before selecting binary search for either boundary.
    if (ordered && position < cursor && (position < lastOffset || end < cursor)) ordered = false;
    if (!frame.measured && firstUnmeasured === data.length) firstUnmeasured = index;
    lastOffset = position;
    cursor = end;
    return frame;
  });
  // Array.map can omit sparse slots. Linear checks may stop before reaching
  // one, while binary search could read it immediately.
  return {
    frames,
    total: cursor,
    average,
    ordered: ordered && frameCount === frames.length,
    firstUnmeasured,
    start,
  };
}

function sameFrame(a: CollectionFrame | undefined, b: CollectionFrame) {
  return (
    a != null &&
    a.offset === b.offset &&
    a.length === b.length &&
    a.alignmentLength === b.alignmentLength &&
    a.measured === b.measured
  );
}

function sameLayout(a: CollectionLayout, b: CollectionLayout) {
  if (
    a.total !== b.total ||
    a.average !== b.average ||
    a.ordered !== b.ordered ||
    a.firstUnmeasured !== b.firstUnmeasured ||
    a.start !== b.start ||
    a.frames.length !== b.frames.length
  )
    return false;
  for (let index = 0; index < a.frames.length; index++) {
    const frame = b.frames[index];
    if (index in a.frames !== index in b.frames || (frame && !sameFrame(a.frames[index], frame)))
      return false;
  }
  return true;
}

function declaredFramesMatch<T>(
  layout: CollectionLayout,
  inputs: LayoutInputs<T>,
  window: IndexRange,
) {
  const { data } = inputs;
  if (data.length === 0) return true;
  const start = inputs.getItemLayout!(data, 0).offset;
  if (start !== layout.start) return false;
  for (const index of checkedIndices(data.length, window)) {
    if (
      index in data &&
      !sameFrame(layout.frames[index], frameAt(inputs, index, start, 0, layout.average))
    )
      return false;
  }
  return true;
}

/** Declared frames depend on callbacks; measured frames depend only on the
 * inputs compared here. */
export function resolveLayout<T>(
  previous: CollectionLayoutState<T> | null,
  inputs: LayoutInputs<T>,
  window: IndexRange,
): CollectionLayoutState<T> {
  const { measurements: _measurements, ...state } = inputs;
  if (
    previous &&
    previous.data === inputs.data &&
    previous.layout.frames.length === inputs.data.length &&
    previous.cellKeys === inputs.cellKeys &&
    previous.separated === inputs.separated &&
    previous.measurementVersion === inputs.measurementVersion &&
    previous.estimate === inputs.estimate &&
    (previous.getItemLayout == null) === (inputs.getItemLayout == null)
  ) {
    if (previous.getItemLayout === inputs.getItemLayout && previous.extraData === inputs.extraData)
      return previous;
    if (!inputs.getItemLayout || declaredFramesMatch(previous.layout, inputs, window))
      return { ...state, layout: previous.layout };
  }
  const layout = deriveLayout(inputs);
  return {
    ...state,
    layout: previous && sameLayout(previous.layout, layout) ? previous.layout : layout,
  };
}
