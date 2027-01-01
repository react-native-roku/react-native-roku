import type { FocusDirection } from "./nativeOverrides";

/**
 * The prepared directional targets a native router may follow without asking
 * JavaScript. JavaScript computes them with the rules a key press uses
 * (`destination` in focusRequests.ts) and publishes them as a compact table; the
 * render thread then moves focus the moment a key arrives.
 *
 * Only an answer that stays true until the next commit is prepared. Everything
 * else is left for JavaScript to decide: the router sends that key to
 * JavaScript exactly as it does without a table.
 */

/** Table order of a node's four targets. */
export const tableDirections: readonly FocusDirection[] = ["up", "down", "left", "right"];

export type WriteValue = number | string | boolean | readonly number[];
/** Native translation limits and its last committed position, in SceneGraph coordinates. */
export interface PreparedScrollRange {
  readonly axis: 0 | 1;
  readonly min: number;
  readonly max: number;
  readonly origin: readonly [number, number];
}
/** Fields the router writes to one node in the same transaction as a focus move. */
export interface PreparedWrite {
  /** The `id` field of the native node. */
  readonly node: string;
  /** Keep the live translation on this axis within these inclusive bounds. */
  readonly scrollRange?: PreparedScrollRange;
  readonly fields: Readonly<Record<string, WriteValue>>;
}

export interface FocusTableEntry {
  /** Placement IDs for up, down, left and right; "" where JavaScript decides. */
  readonly dirs: readonly [string, string, string, string];
  /** Written when this node gains focus through a native move. */
  readonly gain?: readonly PreparedWrite[];
  /** Written when this node loses focus through a native move. */
  readonly lose?: readonly PreparedWrite[];
}

/** A planned horizontal scroll expressed in screen coordinates. */
export interface RowShift {
  readonly id: number;
  readonly dx: number;
}

/** What the table needs to know about the screen. */
export interface FocusTableSource {
  /** A directional key's answer from `from`; `dynamic` marks one that reads
   * state a commit does not carry, so it cannot be prepared. */
  destination(
    from: string,
    direction: FocusDirection,
    /** Recheck from the position a native gain will paint. */
    shift?: RowShift,
  ): { readonly handled: boolean; readonly target?: string; readonly dynamic: boolean };
  /** The screen changed: forget anything held between searches. */
  refresh?(): void;
  /** Equal values mean no answer can have changed since the last call. A
   * source without one is asked again after every commit. */
  stamp?(): string;
  /** A focus request would be sent to this node now: placed, visible, enabled,
   * outside a blocking modal. Only reuse sampled registrations when
   * stamp ran in this same synchronous preparation. */
  usable(id: string, sampled?: boolean): boolean;
  /** Release any label geometry sampled for this synchronous preparation. */
  finishTable?(): void;
  /** The native writes of a move onto and off this node, when it presents one. */
  writes?(
    id: string,
    detail: "full" | "plain",
  ):
    | { gain?: readonly PreparedWrite[]; lose?: readonly PreparedWrite[]; rowShift?: RowShift }
    | undefined;
}

/** Depth of the search in all four directions, before extending a held row key. */
export const tableRadius = 4;
// A held horizontal key can advance along a shelf while JS is still handling
// the first move. Extend only those two paths, within the same entry budget.
const rowReach = 6;
/** The most nodes one table holds, so a large screen costs a bounded amount. */
export const tableLimit = 64;
/**
 * The entries of every node within `radius` key presses of `origin`, nearest
 * first, up to `limit` of them. A target that is not usable, or whose answer is
 * dynamic, is "" and is not followed.
 *
 * Roku lets scripts name nodes without regard to case, and the router reads the
 * table into a case-insensitive map, so two placement IDs that differ only in
 * case cannot both be prepared: the second is left for JavaScript.
 */
export function focusTableAround(
  source: FocusTableSource,
  origin: string,
  radius = tableRadius,
  limit = tableLimit,
): Map<string, FocusTableEntry> {
  const entries = new Map<string, FocusTableEntry>();
  if (!source.usable(origin)) return entries;
  const spellings = new Map<string, string>([[origin.toLowerCase(), origin]]);
  let unavailable: Set<string> | undefined;
  function targetOf(id: string, direction: FocusDirection, next?: string[]) {
    const { target, dynamic } = source.destination(id, direction);
    if (!target || target === id || dynamic) return "";
    const key = target.toLowerCase();
    const known = spellings.get(key);
    if (known !== undefined) return known === target ? target : "";
    if (unavailable?.has(target)) return "";
    if (!source.usable(target)) {
      (unavailable ??= new Set()).add(target);
      return "";
    }
    spellings.set(key, target);
    next?.push(target);
    return target;
  }

  let layer = [origin];
  for (let hops = 0; layer.length && hops <= radius; hops++) {
    const next: string[] = [];
    for (const id of layer) {
      if (entries.size >= limit) return finish(source, entries, origin);
      const dirs: [string, string, string, string] = ["", "", "", ""];
      for (let i = 0; i < tableDirections.length; i++) {
        dirs[i] = targetOf(id, tableDirections[i], hops < radius ? next : undefined);
      }
      entries.set(id, { dirs });
    }
    layer = next;
  }
  let row: Set<string> | undefined;
  if (radius === tableRadius && source.writes) {
    for (const direction of [2, 3] as const) {
      let at = origin;
      for (let distance = 1; distance <= rowReach; distance++) {
        const id = entries.get(at)?.dirs[direction];
        if (!id || id === origin) break;
        if (!entries.has(id)) {
          if (entries.size >= limit) break;
          // A reversal need not lead back to the previous card. Query both
          // directions, leaving other keys for JS outside the usual radius.
          entries.set(id, { dirs: ["", "", targetOf(id, "left"), targetOf(id, "right")] });
        }
        if (distance > 1) (row ??= new Set()).add(id);
        at = id;
      }
    }
  }
  return finish(source, entries, origin, row);
}

/** Adds the writes of each entry once its neighbourhood is known. A target
 * beyond the limit has no entry, so a move onto it would leave the table and
 * must fall back: its direction is cleared. */
function finish(
  source: FocusTableSource,
  entries: Map<string, FocusTableEntry>,
  origin: string,
  row?: ReadonlySet<string>,
): Map<string, FocusTableEntry> {
  const neighbours = entries.get(origin)?.dirs;
  for (const [id, entry] of entries) {
    let trimmed: [string, string, string, string] | undefined;
    const original = entry.dirs;
    const writes = source.writes?.(
      id,
      id === origin || neighbours?.includes(id) || row?.has(id) ? "full" : "plain",
    );
    // Only adjust existing routes inside the prepared neighbourhood. A turn
    // from the current control still uses its committed position.
    const shift = id !== origin && writes?.rowShift;
    for (let i = 0; i < original.length; i++) {
      const target = original[i];
      if (!target) continue;
      let next = target;
      if (shift && i < 2) {
        const turn = source.destination(id, tableDirections[i], shift);
        next = turn.dynamic ? "" : (turn.target ?? "");
      }
      if (!entries.has(next) || next === id) next = "";
      if (next !== target) (trimmed ??= [...original])[i] = next;
    }
    if (trimmed || writes?.gain || writes?.lose)
      entries.set(id, {
        dirs: trimmed ?? original,
        ...(writes?.gain ? { gain: writes.gain } : {}),
        ...(writes?.lose ? { lose: writes.lose } : {}),
      });
  }
  return entries;
}
