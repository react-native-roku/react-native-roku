import type { SceneGraphPort } from "../../scene/sceneGraph.types";
import type { NativeInput } from "../NativeInput";
import { focusTableAround, type FocusTableEntry, type FocusTableSource } from "./focusTable";
declare const __RNR_EXPERIMENT_DIRECT_COMMIT__: boolean;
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
 *   nodes  placement ID -> { dirs: [up, down, left, right], gain, lose }.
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
  /** Focus or input changed without a commit. */
  settled(): void;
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
  /** What the router holds, as each entry's JSON, so only changes are sent. */
  let published = new Map<string, string>();
  let revision = 0;
  let last = "";
  /** What the last table was computed from: the same inputs give the same table. */
  let computedFrom = "";
  /** Answers are valid until the screen changes; one publication asks a node's
   * four directions once however many neighbours reach it. */
  let version = 0;
  /** What a card writes follows its committed props, which a commit can change
   * without moving anything, so it is asked again after every commit. */
  let commits = 0;
  const memo = {
    version: -1,
    commits: -1,
    destinations: new Map<string, ReturnType<FocusTableSource["destination"]>>(),
    writes: new Map<string, ReturnType<NonNullable<FocusTableSource["writes"]>>>(),
  };
  const source: FocusTableSource = {
    destination(from, direction) {
      if (memo.commits !== commits || memo.version !== version) reset();
      const key = `${from}\n${direction}`;
      let answer = memo.destinations.get(key);
      if (!answer)
        memo.destinations.set(key, (answer = context.source.destination(from, direction)));
      return answer;
    },
    usable: (id) => context.source.usable(id),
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

  let reported: Pick<ReturnType<typeof header>, "gen" | "seq" | "ack" | "focus"> | undefined;
  const send = (
    message: ReturnType<typeof header> & {
      nodes: object;
      full?: boolean;
      drop?: readonly string[];
      prepared?: boolean;
    },
  ) => {
    RNR_DIRECT: reported = {
      gen: message.gen,
      seq: message.seq,
      ack: message.ack,
      focus: message.focus,
    };
    const text = JSON.stringify(message);
    stats.publications++;
    stats.bytes += text.length;
    publishTable(text);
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
    // A native write may overwrite a newer native focus's paint, so report it
    // even when its header repeats. With no writes to repair, reuse the last
    // acknowledgement until input actually advances it.
    RNR_DIRECT: if (
      typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
      __RNR_EXPERIMENT_DIRECT_COMMIT__
    ) {
      const focus = input.focusedID ?? "";
      if (
        preservesPaint &&
        reported?.gen === state.generation &&
        reported.seq === state.sequence &&
        reported.ack === (quiescent ? state.forwarded : acknowledged) &&
        reported.focus === focus
      )
        return;
      send({ ...header(quiescent, state, focus), nodes: {} });
      return;
    }
    send({ ...header(quiescent), nodes: {} });
  };

  const publish = () => {
    const started = performance.now();
    try {
      prepare();
    } finally {
      stats.milliseconds += performance.now() - started;
    }
  };
  const prepare = () => {
    if (lifetime.retired || !context.ready()) return;
    const state = input.routeState;
    // A request in flight, queued keys or a held move: JavaScript is about to
    // change focus, and the table would describe the screen it leaves.
    if (!state.quiescent) return;
    const origin = input.focusedID;
    if (!origin) return;
    // Input settling or a native raster publication can ask again with every
    // input of the last table unchanged: the focused node, the router's state,
    // the screen's version and the commits seen. Nothing it would compute is new.
    const inputs = `${origin}|${state.generation}/${state.sequence}/${state.forwarded}|${version}|${commits}`;
    if (inputs === computedFrom) return;
    stats.computations++;
    RNR_DIRECT: if (
      typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
      __RNR_EXPERIMENT_DIRECT_COMMIT__
    ) {
      const eligibility = new Map<string, boolean>();
      source.usable = (id) => {
        const prior = eligibility.get(id);
        if (prior !== undefined) return prior;
        const value = context.source.usable(id);
        eligibility.set(id, value);
        return value;
      };
    }
    const entries = focusTableAround(source, origin);
    stats.lastEntries = entries.size;
    const next = new Map<string, string>();
    const nodes: Record<string, FocusTableEntry> = {};
    const full = published.size === 0;
    for (const [id, entry] of entries) {
      const json = JSON.stringify(entry);
      next.set(id, json);
      if (published.get(id) !== json) nodes[id] = entry;
    }
    const drop = [...published.keys()].filter((id) => !next.has(id));
    const key = `${state.generation}/${state.sequence}/${state.forwarded}/${origin}`;
    computedFrom = inputs;
    if (!Object.keys(nodes).length && !drop.length && key === last) return;
    last = key;
    published = next;
    send({
      ...header(true),
      // Entries now include the committed origins of prepared scroll ranges.
      prepared: true,
      ...(full ? { full: true } : {}),
      nodes,
      ...(drop.length ? { drop } : {}),
    });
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

  let stamp: string | undefined;
  return {
    stats,
    retire() {
      // The router must not keep moving focus in a tree that is going away. It
      // can already be gone at shutdown, which has nothing left to tell.
      try {
        send({ ...header(false), gen: input.startRouteGeneration(), full: true, nodes: {} });
      } catch {
        // Nothing to unlearn.
      }
    },
    commit(repairPaint = true) {
      // A commit that moved no control and enabled or disabled none (a focus
      // style, a title) leaves every answer as it was.
      const next = context.source.stamp?.();
      if (next === undefined || next !== stamp) version++;
      stamp = next;
      commits++;
      report(!repairPaint);
      schedule();
    },
    settled() {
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
      published = new Map();
      last = "";
      computedFrom = "";
      send({ ...header(false), gen: generation, full: true, nodes: {} });
    },
  };
}
