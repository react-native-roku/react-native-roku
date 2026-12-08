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

/** What the table needs to know about the screen. */
export interface FocusTableSource {
  /** A directional key's answer from `from`; `dynamic` marks one that reads
   * state a commit does not carry, so it cannot be prepared. */
  destination(
    from: string,
    direction: FocusDirection,
  ): { readonly handled: boolean; readonly target?: string; readonly dynamic: boolean };
  /** The screen changed: forget anything held between searches. */
  refresh?(): void;
  /** Equal values mean no answer can have changed since the last call. A
   * source without one is asked again after every commit. */
  stamp?(): string;
  /** A focus request would be sent to this node now: placed, visible, enabled,
   * outside a blocking modal. */
  usable(id: string): boolean;
  /** The native writes of a move onto and off this node, when it presents one. */
  writes?(
    id: string,
    detail: "full" | "plain",
  ): { gain?: readonly PreparedWrite[]; lose?: readonly PreparedWrite[] } | undefined;
}

/** How far from the focused node the table reaches, in key presses. */
export const tableRadius = 4;
/** The most nodes one table holds, so a large screen costs a bounded amount. */
export const tableLimit = 64;
/** Nodes this many presses from focus or closer also carry their title writes. */
const labelRadius = 1;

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
  const distinct = (id: string) => {
    const known = spellings.get(id.toLowerCase());
    if (known === undefined) {
      spellings.set(id.toLowerCase(), id);
      return true;
    }
    return known === id;
  };
  let layer = [origin];
  for (let hops = 0; layer.length && hops <= radius; hops++) {
    const next: string[] = [];
    for (const id of layer) {
      if (entries.size >= limit) return finish(source, entries, origin);
      const dirs = tableDirections.map((direction) => {
        const answer = source.destination(id, direction);
        const target = answer.target;
        // Reaching the end of the table is not an answer: stop following there.
        if (!target || target === id || answer.dynamic || !source.usable(target)) return "";
        return distinct(target) ? target : "";
      }) as unknown as FocusTableEntry["dirs"];
      entries.set(id, { dirs });
      if (hops < radius)
        for (const target of dirs)
          if (target && !entries.has(target) && !next.includes(target)) next.push(target);
    }
    layer = next;
  }
  return finish(source, entries, origin);
}

/** Adds the writes of each entry once its neighbourhood is known. A target
 * beyond the limit has no entry, so a move onto it would leave the table and
 * must fall back: its direction is cleared. */
function finish(
  source: FocusTableSource,
  entries: Map<string, FocusTableEntry>,
  origin: string,
): Map<string, FocusTableEntry> {
  const near = new Set<string>([origin]);
  const cleared = new Map<string, FocusTableEntry>();
  const origins = [origin];
  // Presses from the origin, for the nodes whose title is written too.
  for (let hops = 0; hops < labelRadius; hops++) {
    for (const id of origins.splice(0)) {
      for (const target of entries.get(id)?.dirs ?? [])
        if (target && !near.has(target)) {
          near.add(target);
          origins.push(target);
        }
    }
  }
  for (const [id, entry] of entries) {
    const dirs = entry.dirs.map((target) =>
      target && entries.has(target) ? target : "",
    ) as unknown as FocusTableEntry["dirs"];
    const writes = source.writes?.(id, near.has(id) ? "full" : "plain");
    cleared.set(id, {
      dirs,
      ...(writes?.gain ? { gain: writes.gain } : {}),
      ...(writes?.lose ? { lose: writes.lose } : {}),
    });
  }
  return cleared;
}
