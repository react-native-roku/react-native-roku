import type { SceneGraphPort } from "../../scene/sceneGraph.types";
import type { NativeInput } from "../NativeInput";
import { focusTableAround, type FocusTableEntry, type FocusTableSource } from "./focusTable";
import type { FocusDirection } from "./nativeOverrides";
import type { RootLifetime } from "../../direct/engine.types";

/**
 * JavaScript's half of the render-thread focus engine.
 *
 * The router (native/components/RNRFocusRouter) receives arrow keys on the
 * render thread. With a prepared target for the focused node it calls
 * `setFocus(true)` on it at once and sends the key on, annotated with where
 * focus went; without one it only sends the key on and JavaScript decides, as
 * it does when there is no router. This module publishes the table the router
 * reads, and decides when the router must stop trusting it.
 *
 * Wire format, one JSON string in the router's `focusTable` field:
 *
 *   ses    session. The router outlives a reloaded app, and when it hears a
 *          session it has not seen it drops its table and resets its counters,
 *          as the new session's JavaScript starts its own at zero. Keys carry
 *          the session they were routed for, and JavaScript ignores the route
 *          of another one. A session opens with an empty full table.
 *   gen    generation. A request of JavaScript's that must win over a prepared
 *          move starts a new one, with `full` and no nodes, so the router has
 *          nothing to follow until the next table. Keys the router moved on an
 *          older generation are reported as stale (see NativeInput.followRouter).
 *   rev    publication counter, for logs.
 *   seq    the router move JavaScript has applied. A table whose `seq` is
 *          behind the router's own was computed before JavaScript caught up.
 *   focus  the node JavaScript believes has focus.
 *   ack    forwarded arrow presses JavaScript has settled. While the router has
 *          forwarded more than this, JavaScript is still deciding an earlier
 *          key, so a later one must wait its turn instead of overtaking it.
 *   full   replace the router's nodes; otherwise `nodes` and `drop` are a delta.
 *   resetCache  forget native handles even when the same IDs remain in the table.
 *   nodes  placement ID -> { dirs: [up, down, left, right], gain, lose }.
 *   routes  new directions for retained entries with unchanged paint.
 *   drop   placement IDs the router forgets.
 *
 * The table is published after each applied commit, when the device reports a
 * focus change and when input settles, but only while JavaScript is not in the
 * middle of a request, so a table never describes a screen JavaScript is about
 * to change focus on.
 */

export interface FocusEngineContext {
  readonly port: SceneGraphPort;
  readonly input: NativeInput;
  readonly lifetime: RootLifetime;
  readonly source: FocusTableSource;
  /** The committed screen is complete enough to prepare moves on. */
  readonly ready: () => boolean;
}

export interface FocusEngine {
  /** Prepare again after a render. Only native writes may need paint repair. */
  commit(repairPaint?: boolean): void;
  /** A native handle left the scene. Its ID may already belong to a new node. */
  nodesRemoved(): void;
  /** Focus or input changed without a commit. */
  settled(phase?: "routed"): void;
  /** Something the table's answers depend on changed without a commit. */
  topologyChanged(): void;
  /** Stop the router following older tables: JavaScript is about to move focus
   * itself, or input was cancelled. */
  invalidate(): void;
  /** The root is being torn down: the router has no tree to follow. */
  retire(): void;
  /** Counters for tests and development. */
  readonly stats: {
    publications: number;
    bytes: number;
    lastEntries: number;
    milliseconds: number;
    computations: number;
  };
}

let sessions = 0;
const statistics = new WeakMap<NativeInput, FocusEngine["stats"]>();
/** What the engine of this input has published and what it cost. @internal */
export function focusEngineStats(input: NativeInput): FocusEngine["stats"] | undefined {
  return statistics.get(input);
}

export function createFocusEngine(context: FocusEngineContext): FocusEngine | undefined {
  const { port, input, lifetime } = context;
  const publishTable = port.publishFocusTable?.bind(port);
  if (!publishTable) return undefined;
  // Directions can change while the much larger gain and loss writes stay identical.
  type Published = { dirs: FocusTableEntry["dirs"]; paint?: string };
  const published = new Map<string, Published>();
  let revision = 0;
  let resetCache = false;
  let last = "";
  /** What the last table was computed from: the same inputs give the same table. */
  let computedFrom = "";
  /** Answers are valid until the screen changes; one publication asks a node's
   * four directions once however many neighbours reach it. */
  let version = 0;
  /** What a card writes follows its committed props, which a commit can change
   * without moving anything, so it is asked again after every commit. */
  let commits = 0;
  type Directions = Partial<Record<FocusDirection, ReturnType<FocusTableSource["destination"]>>>;
  const memo = {
    version: -1,
    commits: -1,
    destinations: new Map<string, Directions>(),
    writes: new Map<string, ReturnType<NonNullable<FocusTableSource["writes"]>>>(),
  };
  let sampled = false;
  const source: FocusTableSource = {
    destination(from, direction, shift) {
      // A projected route depends on this commit's native writes. It
      // must never replace the answer for the committed layout.
      if (shift) return context.source.destination(from, direction, shift);
      if (memo.commits !== commits || memo.version !== version) reset();
      let answers = memo.destinations.get(from);
      if (!answers) memo.destinations.set(from, (answers = {}));
      return (answers[direction] ??= context.source.destination(from, direction));
    },
    usable(id) {
      return context.source.usable(id, sampled);
    },
    writes: context.source.writes
      ? (id, detail) => {
          if (memo.commits !== commits || memo.version !== version) reset();
          const key = `${id}\n${detail}`;
          if (!memo.writes.has(key)) memo.writes.set(key, context.source.writes!(id, detail));
          return memo.writes.get(key);
        }
      : undefined,
  };
  function reset() {
    if (memo.commits !== commits) {
      memo.commits = commits;
      memo.writes.clear();
    }
    if (memo.version === version) return;
    memo.version = version;
    context.source.refresh?.();
    memo.destinations.clear();
  }
  // One JavaScript session per root: the router outlives it when the app is
  // reloaded inside the same host, and starts afresh when it hears a new one.
  const session = `${Date.now().toString(36)}.${++sessions}`;
  input.beginRouteSession(session);
  const stats = { publications: 0, bytes: 0, lastEntries: 0, milliseconds: 0, computations: 0 };
  statistics.set(input, stats);

  let reported: Pick<ReturnType<typeof header>, "gen" | "ack" | "focus" | "seq"> | undefined;
  const send = (
    message: ReturnType<typeof header> & {
      nodes: object;
      routes?: Record<string, FocusTableEntry["dirs"]>;
      full?: boolean;
      resetCache?: boolean;
      drop?: readonly string[];
      prepared?: boolean;
    },
  ) => {
    // Keep the reset until a message actually goes out. A second commit can
    // supersede a pending publication without changing any focus entry.
    if (resetCache && !message.full) message.resetCache = true;
    const text = JSON.stringify(message);
    publishTable(text);
    reported = { gen: message.gen, ack: message.ack, focus: message.focus, seq: message.seq };
    stats.publications++;
    stats.bytes += text.length;
    resetCache = false;
  };

  /** The forwarded presses the router was last told JavaScript had settled. */
  let acknowledged = 0;
  const header = (quiescent: boolean, state = input.routeState, focus = input.focusedID ?? "") => {
    // Only a quiet input has settled the keys it was sent.
    if (quiescent) acknowledged = state.forwarded;
    return {
      ses: session,
      gen: state.generation,
      rev: ++revision,
      seq: state.sequence,
      ack: acknowledged,
      focus,
    };
  };
  /**
   * Tells the router what JavaScript has applied, without any nodes. A commit
   * that began before JavaScript heard of the router's latest move paints the
   * older focus, and this message, written after the commit's own, is what lets
   * the router put the focus the device really has back on top of it. It is
   * also how the router learns that JavaScript has settled the keys it sent.
   */
  const report = (preservesPaint = false) => {
    if (lifetime.retired || !revision) return;
    const state = input.routeState;
    const quiescent = state.quiescent && context.ready();
    // The router owns its sequence. Without prepared paint to repair, a
    // sequence-only change can ride the next table. Forwarded keys still
    // need their acknowledgement immediately.
    const focus = input.focusedID ?? "";
    if (
      (preservesPaint || !published.size) &&
      !resetCache &&
      reported?.gen === state.generation &&
      reported.ack === (quiescent ? state.forwarded : acknowledged) &&
      reported.focus === focus
    )
      return;
    send({ ...header(quiescent, state, focus), nodes: {} });
  };

  const publish = () => {
    const started = performance.now();
    try {
      prepare();
    } finally {
      stats.milliseconds += performance.now() - started;
    }
  };
  let stamp: string | undefined;
  let stampedCommit = -1;
  let stampedVersion = -1;
  const prepare = () => {
    if (lifetime.retired || !context.ready()) return;
    const state = input.routeState;
    // A request in flight, queued keys or a held move: JavaScript is about to
    // change focus, and the table would describe the screen it leaves.
    if (!state.quiescent) return;
    const origin = input.focusedID;
    if (!origin) return;
    // Observe the registrations after effects have run, in the same turn
    // that refreshes the search pool. Several commits may have coalesced.
    sampled = false;
    if (stampedCommit !== commits || stampedVersion !== version) {
      const next = context.source.stamp?.();
      sampled = next !== undefined;
      if (next === undefined || next !== stamp) version++;
      stamp = next;
      stampedCommit = commits;
      stampedVersion = version;
    }
    // Input settling or a native raster publication can ask again with every
    // input of the last table unchanged: the focused node, the router's state,
    // the screen's version and the commits seen. Nothing it would compute is new.
    const inputs = `${origin}|${state.generation}/${state.sequence}/${state.forwarded}|${version}|${commits}`;
    if (inputs === computedFrom) return;
    stats.computations++;

    let entries: Map<string, FocusTableEntry>;
    try {
      entries = focusTableAround(source, origin);
    } finally {
      context.source.finishTable?.();
    }
    stats.lastEntries = entries.size;
    const changed = new Map<string, Published>();
    const nodes: Record<string, FocusTableEntry> = Object.create(null);
    let routes: Record<string, FocusTableEntry["dirs"]> | undefined;
    const full = published.size === 0;
    for (const [id, entry] of entries) {
      const { dirs, gain, lose } = entry;
      const paint = gain || lose ? JSON.stringify([gain, lose]) : undefined;
      const previous = published.get(id);
      if (!previous || previous.paint !== paint) {
        // A complete replacement also clears writes that no longer apply.
        changed.set(id, { dirs, paint });
        nodes[id] = entry;
      } else if (
        previous.dirs[0] !== dirs[0] ||
        previous.dirs[1] !== dirs[1] ||
        previous.dirs[2] !== dirs[2] ||
        previous.dirs[3] !== dirs[3]
      ) {
        changed.set(id, { dirs, paint });
        (routes ??= Object.create(null))[id] = dirs;
      }
    }
    const drop: string[] = [];
    for (const id of published.keys()) if (!entries.has(id)) drop.push(id);
    const key = `${state.generation}/${state.sequence}/${state.forwarded}/${origin}`;
    if (!changed.size && !drop.length && key === last && !resetCache) {
      computedFrom = inputs;
      return;
    }
    send({
      ...header(true),
      // Entries now include the committed origins of prepared scroll ranges.
      prepared: true,
      ...(full ? { full: true } : {}),
      nodes,
      ...(routes ? { routes } : {}),
      ...(drop.length ? { drop } : {}),
    });
    // Only advance the delta baseline after the transport accepts the update.
    for (const id of drop) published.delete(id);
    for (const [id, entry] of changed) published.set(id, entry);
    last = key;
    computedFrom = inputs;
  };
  /** The table follows a turn later than the commit that changed it, so the keys
   * and renders already waiting are not made to wait for it. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if (timer !== undefined || lifetime.retired) return;
    timer = setTimeout(() => {
      timer = undefined;
      publish();
    }, 0);
  };

  // Tell the router at once that a new session has begun, so it drops what an
  // earlier one left (a table of nodes that are gone, counters of keys nobody
  // will acknowledge) before it can move focus on them.
  send({ ...header(false), full: true, nodes: {} });

  return {
    stats,
    retire() {
      clearTimeout(timer);
      timer = undefined;
      published.clear();
      memo.destinations.clear();
      memo.writes.clear();
      // The router must not keep moving focus in a tree that is going away. It
      // can already be gone at shutdown, which has nothing left to tell.
      try {
        send({ ...header(false), gen: input.startRouteGeneration(), full: true, nodes: {} });
      } catch {
        // Nothing to unlearn.
      }
    },
    nodesRemoved() {
      resetCache = true;
    },
    commit(repairPaint = true) {
      commits++;
      report(!repairPaint);
      schedule();
    },
    settled(phase) {
      if (phase === "routed") {
        const state = input.routeState;
        if (
          timer !== undefined &&
          reported &&
          !resetCache &&
          state.quiescent &&
          state.sequence > reported.seq &&
          state.generation === reported.gen &&
          state.forwarded === reported.ack &&
          reported.focus === input.focusedID
        ) {
          // Only a router move caught up with its own committed focus can
          // join the batch. Keep the scheduled pass for later registrations.
          publish();
        }
        return;
      }
      report(true);
      schedule();
    },
    topologyChanged() {
      version++;
      schedule();
    },
    invalidate() {
      if (lifetime.retired) return;
      // Nothing was ever prepared: there is nothing for the router to unlearn,
      // and a router that never had a table keeps sending keys on as plain keys.
      if (!published.size && revision === 0) {
        input.startRouteGeneration();
        return;
      }
      const generation = input.startRouteGeneration();
      published.clear();
      memo.destinations.clear();
      memo.writes.clear();
      last = "";
      computedFrom = "";
      send({ ...header(false), gen: generation, full: true, nodes: {} });
    },
  };
}
