import { warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import { traceFocus } from "../scene/performanceTrace";

declare const __RNR_PERF_TRACE__: boolean;
export type NativeRemoteKey =
  | "up"
  | "down"
  | "left"
  | "right"
  | "select"
  | "back"
  | "playPause"
  | "rewind"
  | "fastForward"
  | "instantReplay"
  | "options";
export type NativeFocusRequestOrigin = "imperative" | "directional" | "preferred";
type NativeDirection = Extract<NativeRemoteKey, "up" | "down" | "left" | "right">;
const directions: readonly NativeRemoteKey[] = ["up", "right", "down", "left"];
const MAX_QUEUED_DIRECTIONS = 8;
const FOCUS_OBSERVATION_TIMEOUT_MS = 250;
/** The observations of a router move arrive within a few turns of its key. */
const ECHO_TIMEOUT_MS = 1000;
type QueuedSelect = {
  key: "select";
  phase: "down" | "up";
  gesture: object;
  selectTiming?: NativeSelectTiming;
  body?: TVRemoteEventBody;
};

const warnRemoteObserver = () =>
  warnOnce(
    "remote-observer",
    "C07_REMOTE_OBSERVER",
    "A remote event callback failed. The remaining handlers can still process the key.",
  );

function notifyRemoteObserver<Args extends unknown[]>(
  observer: (...args: Args) => unknown,
  ...args: Args
): boolean {
  try {
    const result = observer(...args);
    if (result != null && (typeof result === "object" || typeof result === "function"))
      void Promise.resolve(result).catch(warnRemoteObserver);
    return result === true;
  } catch {
    warnRemoteObserver();
    return false;
  }
}

/**
 * How the renderer runs observation handlers so that their React render, and
 * the `after` callback, happen in the next task. See `InternalSceneRoot`.
 * @internal
 */
export interface DeferredRenderer {
  /** A prepared native move and its React effects have both finished. */
  inputSettled?(phase: "routed"): void;
  run(work: () => void, after: () => void): void;
  settle(): void;
  placementId?(tag: number): string | undefined;
  placementTag?(id: string): number | undefined;
  registeredTargets?(
    targets: ReadonlyMap<string | symbol, Pick<NativeInputTarget, "tag" | "enabled">>,
  ): void;
}

/**
 * What the render-thread router did with a key before JavaScript saw it. A
 * router that has a prepared table of directional targets moves focus itself
 * and still delivers the key, so JavaScript can follow without resolving the
 * move again. See `src/react-native/root/focusEngine.ts` for the protocol.
 */
export interface NativeKeyRoute {
  /** The JavaScript session whose table the router used. The router keeps its
   * table and counters while the host does; a reloaded app is a new session,
   * and a key routed for an earlier one is only a key. */
  readonly session?: string;
  /** Generation of the table the router used. A key from an older generation
   * was routed before a newer request of JavaScript's reached the router. */
  readonly generation: number;
  /** The router moved focus for this key. */
  readonly moved?: boolean;
  /** Where physical focus is after the router handled the key. `sequence`
   * counts the router's own moves, so a late report never replaces a newer one.
   * `from` is the node the router's own move left. */
  readonly focus?: {
    readonly id: string;
    readonly sequence: number;
    readonly from?: string;
  };
  /** Counts the arrow presses the router sent here instead of moving. */
  readonly forwarded?: number;
}

/** Physical Select duration measured by the focus router. A confirmation answers only while the same key is still held. */
export interface NativeSelectTiming {
  readonly elapsedMs: number;
  readonly confirm?: (report: (elapsedMs: number) => void) => void;
}

export interface NativeRemoteEvent {
  readonly selectTiming?: NativeSelectTiming;
  readonly body?: TVRemoteEventBody;
  readonly key: NativeRemoteKey;
  readonly phase: "down" | "repeat" | "up";
  readonly route?: NativeKeyRoute;
}
/** react-native-tvos's long-press event names, sent once when a held key starts repeating. */
export type NativeLongPressEvent = `long${Capitalize<NativeRemoteKey>}`;
interface TVRemoteEventBody {
  readonly state: string;
  readonly x?: number;
  readonly y?: number;
  readonly velocityX?: number;
  readonly velocityY?: number;
}
export interface TVEvent {
  readonly tag?: number;
  readonly target?: number;
  readonly body?: TVRemoteEventBody;
  readonly eventType: NativeRemoteKey | NativeLongPressEvent | "cancel";
  readonly reason?: "focus-request" | "inactive" | "text-entry";
  readonly eventKeyAction: 0 | 1;
  readonly repeat: boolean;
}
export interface NativeInputTarget {
  readonly tag?: number;
  enabled(): boolean;
  focus(focused: boolean): void;
  pressed(pressed: boolean): void;
  activate(): void;
  longPress?(): void;
  readonly longPressDelay?: number;
}

/** Focus is observed from the host. A gainFocus request never changes this owner. */
export class NativeInput {
  private readonly targets = new Map<string | symbol, NativeInputTarget>();
  private readonly tagged = new Map<number, NativeInputTarget>();
  private readonly observers = new Set<(event: TVEvent) => unknown>();
  private readonly backHandlers = new Map<() => boolean, object>();
  private focused: string | null = null;
  private held: {
    id: string;
    target: NativeInputTarget;
    long: boolean;
    timer?: ReturnType<typeof setTimeout>;
  } | null = null;
  private retired = false;
  private active = true;
  private gestureRevision = 0;
  private focusRevision = 0;
  private requestedFocus: {
    id: string;
    origin: NativeFocusRequestOrigin;
    from: string | null;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  // A request may have moved real focus even if its observation went missing.
  private recovery: { from: string | null } | null = null;
  private readonly queuedDirections: ({ key: NativeDirection; repeat: boolean } | QueuedSelect)[] =
    [];
  /**
   * Directions that waited for a request whose observation deadline passed. A
   * busy JavaScript thread can run the deadline before an observation that is
   * already queued; if the next observed focus is the requested control, they
   * are replayed from it, and any other observation or request drops them.
   */
  private expired: {
    id: string;
    directions: { key: NativeDirection; repeat: boolean }[];
  } | null = null;
  private queuedSelect: object | null = null;
  /** Focus requests the renderer has not sent yet. */
  private directionHolds = 0;
  private preferredHolds = 0;
  /** Select is between its down and up edges. Only input dispatch owns it. @internal */
  selectDown = false;
  private blockedSelect = false;
  private renderer: ((work: () => void) => void) | undefined;
  private deferredRenderer: DeferredRenderer | undefined;
  private readonly activityListeners = new Set<(kind: "key" | "focus" | "settled") => void>();
  /** Generation of the router's table that JavaScript last published. */
  private routeGeneration = 0;
  /** Identity of this input's table session; routes of other sessions are ignored. */
  private routeSession: string | undefined;
  /** The highest router move sequence JavaScript has applied. */
  private physicalSequence = 0;
  /** The highest forwarded arrow press JavaScript has received. */
  private forwardedSeen = 0;
  private settleQueued = false;
  /**
   * Device observations that repeat a move already applied from the router's
   * report. The router's key and the focus observations of the same move reach
   * JavaScript in either order, and the observations carry no sequence, so each
   * applied report leaves one expected focus and one expected blur; the
   * matching observation is dropped instead of moving focus back to an older
   * control. They are forgotten when JavaScript asks for focus itself, starts a
   * new generation, or one has waited longer than the observations can take.
   */
  private echoes = new Map<string, { focus: number; blur: number; until: number }>();
  private navigation: ((direction: NativeDirection) => boolean) | undefined;
  private targetAt(id: string): NativeInputTarget | undefined {
    const renderer = this.deferredRenderer;
    const tag = renderer?.placementTag?.(id);
    if (tag != null && this.tagged.has(tag)) return this.tagged.get(tag);
    // Layout effects may register a new control during native handover.
    const provisional = this.targets.get(id);
    if (provisional?.tag == null) return provisional;
    const placed = renderer?.placementId?.(provisional.tag);
    return placed === undefined || placed === id ? provisional : undefined;
  }
  /** A surviving native node can regain its authored ID when its first sibling
   * leaves. Keep its observed focus and held gesture with that physical node. */
  placementsRenamed(ids: ReadonlyMap<string, string>): void {
    if (this.focused) this.focused = ids.get(this.focused) ?? this.focused;
    if (this.lastFocused) this.lastFocused = ids.get(this.lastFocused) ?? this.lastFocused;
    if (this.held) this.held.id = ids.get(this.held.id) ?? this.held.id;
    if (this.recovery?.from) this.recovery.from = ids.get(this.recovery.from) ?? this.recovery.from;
    if (
      this.requestedFocus &&
      (ids.has(this.requestedFocus.id) ||
        (this.requestedFocus.from && ids.has(this.requestedFocus.from)))
    )
      this.retireFocusRequest();
    if (this.expired && ids.has(this.expired.id)) this.expired = null;
    this.echoes.clear();
  }
  isTargetEnabled(id: string): boolean {
    return this.targetAt(id)?.enabled() === true;
  }
  /** A refused/retired native request must not leave remote input fenced. */
  cancelFocusRequest(id: string): void {
    if (this.requestedFocus?.id === id) this.retireFocusRequest();
  }
  /** Visibility/modal/disabled changes can retire a held press without a
   * native focus change. Revealing the same target cannot revive that press. */
  reconcileTargets(): void {
    if (this.retired) return;
    if (this.requestedFocus !== null && !this.isTargetEnabled(this.requestedFocus.id))
      this.retireFocusRequest();
    if (!this.held || this.held.target.enabled()) return;
    this.batch(() => {
      this.blockedSelect ||= this.selectDown;
      this.cancelHeld(true);
    });
  }
  requestFocus(
    id: string,
    origin: NativeFocusRequestOrigin = "imperative",
    sample?: (from: string | null, confirm: (observedID: string) => void) => void,
    /** The newest queued directions to keep: the keys pressed while this request waited to be sent. */
    keepQueued = 0,
  ): void {
    if (
      this.retired ||
      !this.targetAt(id) ||
      (id === this.focused && this.requestedFocus === null && this.recovery === null)
    )
      return;
    if (origin !== "directional") this.clearQueuedInput(keepQueued);
    this.echoes.clear();
    this.expired = null;
    this.clearFocusRequest();
    const from = this.navigationFocusID;
    let deadline = Infinity;
    const expire = () => {
      if (this.requestedFocus?.timer !== timer) return;
      // A native timer scheduled during a delayed SDK turn can fire before
      // this request has had its full observation interval.
      const remaining = deadline - performance.now();
      if (remaining > 0) {
        timer = setTimeout(expire, Math.ceil(remaining));
        this.requestedFocus.timer = timer;
        return;
      }
      const directions = this.queuedDirections.filter(
        (entry): entry is { key: NativeDirection; repeat: boolean } => entry.key !== "select",
      );
      this.abandonFocusRequest();
      this.expired = directions.length ? { id, directions } : null;
      const recovery = this.recovery;
      sample?.(from, (observedID) => {
        if (this.recovery === recovery && this.active && !this.requestedFocus)
          this.observeFocus(observedID, true);
      });
    };
    // The renderer sends the native focus command when it publishes this
    // turn's commit, and on a Roku that commit can take longer than the whole
    // observation interval. Start the interval once this turn ends, so a slow
    // commit cannot expire the request, and discard queued keys, before
    // native focus could be observed.
    let timer = setTimeout(() => {
      if (this.requestedFocus?.timer !== timer) return;
      deadline = performance.now() + FOCUS_OBSERVATION_TIMEOUT_MS;
      timer = setTimeout(expire, FOCUS_OBSERVATION_TIMEOUT_MS);
      this.requestedFocus.timer = timer;
    }, 0);
    this.requestedFocus = { id, origin, from, timer };
    this.blockedSelect ||= this.selectDown;
    this.cancelHeld(true);
    for (const observer of [...this.observers])
      observer({
        eventType: "cancel",
        reason: "focus-request",
        eventKeyAction: 1,
        repeat: false,
      });
  }
  bindNavigation(navigate: NonNullable<NativeInput["navigation"]>): () => void {
    this.assertActive();
    if (this.navigation)
      throw new RokuHostError("C07_INPUT_ROOT", "An input port already has a focus executor");
    this.navigation = navigate;
    return () => {
      if (this.navigation === navigate) this.navigation = undefined;
    };
  }
  get focusedID(): string | null {
    return this.focused;
  }
  private lastFocused: string | null = null;
  /** The target the device last reported focused, kept after it loses focus. @internal */
  get lastFocusedID(): string | null {
    return this.lastFocused;
  }
  /**
   * The registered targets that can take focus now, for noticing that a commit
   * enabled or disabled one. @internal
   */
  enabledTargetsKey(enabledTags?: Set<number>): string {
    let key = "";
    for (const [registration, target] of this.targets) {
      if (!target.enabled()) continue;
      if (target.tag != null) enabledTags?.add(target.tag);
      const id = target.tag != null ? this.deferredRenderer?.placementId?.(target.tag) : undefined;
      if (id !== undefined || typeof registration === "string")
        key += (id ?? String(registration)) + "\n";
    }
    return key;
  }
  /** Whether any focusable target is registered. @internal */
  get hasTargets(): boolean {
    return this.targets.size > 0;
  }
  /**
   * True while a focus request waits for the device to report native focus.
   * @internal
   */
  get focusRequestPending(): boolean {
    return this.requestedFocus !== null;
  }
  /**
   * True while a key, press or focus request is unfinished: a request waiting
   * for the device, a recovery, queued keys or a held or pressed Select.
   * @internal
   */
  get inputPending(): boolean {
    return (
      this.requestedFocus !== null ||
      this.recovery !== null ||
      this.queuedDirections.length > 0 ||
      this.queuedSelect !== null ||
      this.held !== null ||
      this.selectDown ||
      this.blockedSelect
    );
  }
  /**
   * Tells `listener` when a remote key arrives ("key", before it is handled) and
   * after the observed focus changes ("focus"). The renderer uses it to do idle
   * work only while the user is not pressing keys.
   * @internal
   */
  subscribeActivity(listener: (kind: "key" | "focus" | "settled") => void): () => void {
    this.assertActive();
    this.activityListeners.add(listener);
    return () => this.activityListeners.delete(listener);
  }
  private notifyActivity(kind: "key" | "focus" | "settled"): void {
    for (const listener of [...this.activityListeners]) notifyRemoteObserver(listener, kind);
  }
  /** Tells listeners, once per turn, that input may have stopped waiting: a
   * key was handled or a request ended. The router's table is published then. */
  private notifySettled(): void {
    if (this.settleQueued || this.retired || !this.activityListeners.size) return;
    this.settleQueued = true;
    void Promise.resolve().then(() => {
      this.settleQueued = false;
      if (!this.retired) this.notifyActivity("settled");
    });
  }
  /**
   * What the render-thread router needs to know about JavaScript's input: the
   * table generation it is on, the router sequence it has applied and the
   * forwarded presses it has received. @internal
   */
  get routeState(): {
    readonly session: string | undefined;
    readonly generation: number;
    readonly sequence: number;
    readonly forwarded: number;
    /** No directional move is waiting for a request, a replay or the renderer. */
    readonly quiescent: boolean;
  } {
    return {
      session: this.routeSession,
      generation: this.routeGeneration,
      sequence: this.physicalSequence,
      forwarded: this.forwardedSeen,
      quiescent:
        this.requestedFocus === null &&
        this.recovery === null &&
        this.queuedDirections.length === 0 &&
        this.queuedSelect === null &&
        this.directionHolds === 0,
    };
  }
  /** How many directions are queued behind a request or hold. @internal */
  get queuedDirectionCount(): number {
    return this.queuedDirections.length;
  }
  /** Names this input's session with the router. @internal */
  beginRouteSession(session: string): void {
    this.routeSession = session;
  }
  /** The route of a key, when the router routed it for this session. */
  private routeOfEvent(event: NativeRemoteEvent): NativeKeyRoute | undefined {
    const route = event.route;
    return route !== undefined && route.session === this.routeSession ? route : undefined;
  }
  /** Starts a new table generation: keys the router moved on an older one are
   * stale. Returns the new generation. @internal */
  startRouteGeneration(): number {
    this.echoes.clear();
    return ++this.routeGeneration;
  }
  private expectEcho(id: string, kind: "focus" | "blur"): void {
    const echo = this.echoes.get(id) ?? { focus: 0, blur: 0, until: 0 };
    echo[kind]++;
    echo.until = performance.now() + ECHO_TIMEOUT_MS;
    this.echoes.set(id, echo);
  }
  private consumeEcho(id: string, focused: boolean): boolean {
    const echo = this.echoes.get(id);
    if (!echo) return false;
    if (echo.until < performance.now()) {
      this.echoes.delete(id);
      return false;
    }
    const kind = focused ? "focus" : "blur";
    if (!echo[kind]) return false;
    echo[kind]--;
    if (!echo.focus && !echo.blur) this.echoes.delete(id);
    return true;
  }
  /**
   * Follows the router to where it left physical focus. The router numbers its
   * moves, and an older number than the last applied is a late report that must
   * not move focus back. Observations from the device carry no number, so the
   * report is applied before the key that carries it is handled.
   */
  private followRouter(focus: NonNullable<NativeKeyRoute["focus"]>): void {
    if (focus.sequence <= this.physicalSequence) return;
    this.physicalSequence = focus.sequence;
    if (this.focused === focus.id || !this.targetAt(focus.id)) return;
    // The device reports this move too; those observations repeat what is
    // applied here.
    this.expectEcho(focus.id, "focus");
    if (focus.from !== undefined) this.expectEcho(focus.from, "blur");
    this.observeFocus(focus.id, true, true);
  }
  get navigationFocusID(): string | null {
    return this.focused ?? this.recovery?.from ?? null;
  }
  get targetCount(): number {
    return this.targets.size;
  }
  get observerCount(): number {
    return this.observers.size + this.backHandlers.size;
  }
  bindRenderer(batch: (work: () => void) => void): () => void;
  /** `deferred` runs observation handlers so that their React render, and
   * `after`, happen in the next task; see InternalSceneRoot.runDeferred.
   * @internal */
  bindRenderer(batch: (work: () => void) => void, deferred: DeferredRenderer): () => void;
  bindRenderer(batch: (work: () => void) => void, deferred?: DeferredRenderer): () => void {
    this.assertActive();
    if (this.renderer)
      throw new RokuHostError("C07_INPUT_ROOT", "An input port already belongs to a mounted root");
    this.renderer = batch;
    this.deferredRenderer = deferred;
    deferred?.registeredTargets?.(this.targets);
    return () => {
      if (this.renderer === batch) {
        this.renderer = undefined;
        this.deferredRenderer = undefined;
      }
    };
  }
  register(id: string, target: NativeInputTarget): () => void {
    this.assertActive();
    // The placement walk assigns the public SceneGraph suffix. Child layout
    // effects can register before their parents, so registration order cannot.
    const duplicate = this.targets.has(id);
    if (
      (duplicate && (!this.deferredRenderer?.placementTag || target.tag == null)) ||
      (target.tag != null && this.tagged.has(target.tag))
    )
      throw new RokuHostError("C07_INPUT_ID", `Duplicate input identity ${id}`);
    const registration = duplicate ? Symbol(id) : id;
    if (
      target.longPressDelay != null &&
      (!(target.longPressDelay >= 0) || !Number.isFinite(target.longPressDelay))
    )
      throw new RokuHostError("C07_INPUT_DELAY", "Long-press delay must be nonnegative and finite");
    this.targets.set(registration, target);
    if (target.tag != null) this.tagged.set(target.tag, target);
    return () => {
      if (this.targets.get(registration) !== target) return;
      const placed =
        target.tag == null ? id : (this.deferredRenderer?.placementId?.(target.tag) ?? id);
      const ownsFocusId = this.targetAt(placed) === target;
      if (this.held?.target === target) this.cancelHeld(false);
      this.targets.delete(registration);
      if (target.tag != null) this.tagged.delete(target.tag);
      if (!ownsFocusId) return;
      if (this.requestedFocus?.id === placed) this.retireFocusRequest();
      if (this.focused === placed) this.focused = null;
      if (this.recovery?.from === placed) this.recovery.from = null;
    };
  }
  observeFocus(id: string, focused: boolean, followed = false): void {
    if (this.retired) return;
    if (!followed && this.consumeEcho(id, focused)) return;
    const observedRevision = this.focusRevision;
    let acknowledgedRevision: number | undefined;
    const work = () => {
      const target = this.targetAt(id);
      if (!target) return;
      const current = (revision: number) =>
        !this.retired && this.focusRevision === revision && this.targetAt(id) === target;
      if (focused) {
        const expired = this.expired;
        this.expired = null;
        const isDirectional = this.requestedFocus?.origin === "directional";
        const acknowledgesRequest = this.requestedFocus?.id === id;
        const landedExpired = expired?.id === id && this.requestedFocus === null;
        if (this.focused === id && this.requestedFocus && !acknowledgesRequest) return;
        RNR_PERF: if (
          typeof __RNR_PERF_TRACE__ !== "undefined" &&
          __RNR_PERF_TRACE__ &&
          !followed &&
          (this.focused !== id || acknowledgesRequest)
        )
          traceFocus("acknowledged", id, "observation");
        if (acknowledgesRequest) this.clearFocusRequest();
        if (this.recovery && this.requestedFocus) {
          // An observation for another target can arrive while a recovery retry
          // is in flight. It cannot release the retry's activation fence.
          this.clearQueuedInput();
        } else {
          if (isDirectional && !acknowledgesRequest) this.retireFocusRequest();
          this.recovery = null;
        }
        if (this.focused === id) return;
        const revision = ++this.focusRevision;
        const oldID = this.focused,
          old = oldID && this.targetAt(oldID);
        this.cancelHeld(true);
        if (!current(revision)) return;
        this.focused = id;
        this.lastFocused = id;
        if (old && this.targetAt(oldID!) === old) old.focus(false);
        // Cancellation and blur can synchronously replace a route/target or
        // publish a newer observation. Their retired continuation owns neither.
        if (!current(revision) || this.focused !== id) return;
        target.focus(true);
        // Keys that waited for this request move on from the control it focused,
        // also when the request's deadline passed before this observation.
        if (acknowledgesRequest && current(revision)) acknowledgedRevision = revision;
        else if (landedExpired && expired && current(revision)) {
          this.queuedDirections.push(...expired.directions);
          acknowledgedRevision = revision;
        }
      } else if (this.focused === id) {
        const revision = ++this.focusRevision;
        this.cancelHeld(true);
        if (!current(revision) || this.focused !== id) return;
        this.focused = null;
        target.focus(false);
      }
    };
    const finish = () => {
      if (this.focusRevision !== observedRevision && !this.retired) this.notifyActivity("focus");
      // Let the observed React state submit before replaying the next native
      // presentation. Its writes must not supersede the next prepared target.
      if (acknowledgedRevision === this.focusRevision && !this.retired)
        this.replayQueuedDirections();
      this.notifySettled();
    };
    if (!this.retired && this.deferredRenderer) this.deferredRenderer.run(work, finish);
    else {
      this.batch(work);
      finish();
    }
  }
  subscribe(observer: (event: TVEvent) => unknown): () => void {
    this.assertActive();
    this.observers.add(observer);
    return () => this.observers.delete(observer);
  }
  addBackHandler(handler: () => boolean): () => void {
    this.assertActive();
    // Match callback deduplication without letting a stale removal own a later
    // registration of that callback.
    const registration = this.backHandlers.get(handler) ?? {};
    this.backHandlers.set(handler, registration);
    return () => {
      if (this.backHandlers.get(handler) === registration) this.backHandlers.delete(handler);
    };
  }
  dispatch(event: NativeRemoteEvent): boolean {
    this.assertActive();
    // An observation's React render may still be waiting for the next task.
    // Input sees its result, as it did when the render was immediate.
    this.deferredRenderer?.settle();
    this.notifyActivity("key");
    // Counted even when the key is dropped: the router waits for this count.
    const forwarded = this.routeOfEvent(event)?.forwarded;
    if (forwarded !== undefined) this.forwardedSeen = Math.max(this.forwardedSeen, forwarded);
    if (!this.active) return false;
    if (directions.includes(event.key)) return this.dispatchDirection(event);
    if (event.key === "select" && this.queueSelect(event)) return true;
    return this.dispatchNow(event);
  }
  private queueSelect(event: NativeRemoteEvent): boolean {
    if (this.queuedSelect) {
      if (event.phase === "up") {
        this.queuedDirections.push({
          key: "select",
          phase: "up",
          gesture: this.queuedSelect,
          selectTiming: event.selectTiming,
          body: event.body,
        });
        this.queuedSelect = null;
      }
      return true;
    }
    // Preserve ordering behind accepted directions. Imperative requests still
    // fence Select, and the normal dispatch path validates the observed owner.
    if (
      event.phase !== "down" ||
      this.requestedFocus?.origin !== "directional" ||
      this.recovery ||
      this.selectDown ||
      this.blockedSelect ||
      this.queuedDirections.length >= MAX_QUEUED_DIRECTIONS + 2
    )
      return false;
    this.queuedSelect = {};
    this.queuedDirections.push({
      key: "select",
      phase: "down",
      gesture: this.queuedSelect,
      selectTiming: event.selectTiming,
      body: event.body,
    });
    return true;
  }
  private currentGesture(revision: number): boolean {
    return !this.retired && this.active && revision === this.gestureRevision;
  }
  /** Keys held long enough to repeat whose long-press event has been sent. */
  private readonly longPresses = new Set<NativeRemoteKey>();
  private notifyObservers(event: NativeRemoteEvent, revision: number): boolean {
    if (event.phase !== "repeat") this.longPresses.delete(event.key);
    if (!this.observers.size) return false;
    const tag = this.focused ? this.targetAt(this.focused)?.tag : undefined;
    const events: TVEvent[] = [
      {
        tag,
        target: tag,
        body: event.body,
        eventType: event.key,
        eventKeyAction: event.phase === "up" ? 1 : 0,
        repeat: event.phase === "repeat",
      },
    ];
    // As react-native-tvos does on Android TV, a key that starts repeating
    // because it is held also reports its long press once.
    if (event.phase === "repeat" && !this.longPresses.has(event.key)) {
      this.longPresses.add(event.key);
      events.push({
        tag,
        target: tag,
        eventType: `long${event.key[0].toUpperCase()}${event.key.slice(1)}` as NativeLongPressEvent,
        eventKeyAction: 0,
        repeat: false,
      });
    }
    let handled = false;
    notify: for (const tvEvent of events)
      for (const observer of [...this.observers]) {
        if (!this.currentGesture(revision)) break notify;
        handled = notifyRemoteObserver(observer, tvEvent) || handled;
      }
    return handled;
  }
  private dispatchDirection(event: NativeRemoteEvent): boolean {
    const key = event.key as NativeDirection;
    if (event.phase === "up" && !this.observers.size && !this.queuedDirections.length) {
      // A release with no observer or queued repeat changes no focus state.
      // There is no handler to batch and no router decision to publish.
      this.longPresses.delete(key);
      return false;
    }
    let handled = false;
    const revision = this.gestureRevision;
    this.batch(() => {
      handled = this.notifyObservers(event, revision);
      if (!this.currentGesture(revision)) {
        handled = true;
        return;
      }
      if (event.phase === "up") {
        const queuedRepeat = this.queuedDirections.findIndex(
          (direction) => direction.key !== "select" && direction.repeat && direction.key === key,
        );
        if (queuedRepeat >= 0) this.queuedDirections.splice(queuedRepeat, 1);
      } else if (!handled) {
        const route = this.routeOfEvent(event);
        // A key routed on an older generation was moved, if at all, before a
        // newer request of JavaScript's reached the router; that request wins,
        // and the device's own observations report whatever the router did.
        const current = route !== undefined && route.generation === this.routeGeneration;
        if (current && route.focus) this.followRouter(route.focus);
        handled = route?.moved === true ? true : this.navigate(key, event.phase === "repeat");
      }
    });
    this.notifySettled();
    const route = this.routeOfEvent(event);
    if (
      route?.moved &&
      route.generation === this.routeGeneration &&
      route.focus?.sequence === this.physicalSequence &&
      route.focus.id === this.focused
    )
      this.deferredRenderer?.inputSettled?.("routed");
    return handled;
  }
  /** A press and its release travel from SceneGraph to JavaScript separately.
   * A timer expiring while the release is in transit cannot prove a hold. */
  private fireLongPress(held: NonNullable<NativeInput["held"]>): void {
    if (this.held !== held || held.long || !held.target.enabled() || this.focused !== held.id)
      return;
    held.long = true;
    held.target.longPress?.();
  }

  private armLongPress(held: NonNullable<NativeInput["held"]>, timing?: NativeSelectTiming): void {
    const threshold = held.target.longPressDelay ?? 500;
    const check = (remaining: number) => {
      held.timer = setTimeout(
        () => {
          if (this.held !== held) return;
          if (!timing?.confirm) {
            this.batch(() => this.fireLongPress(held));
            return;
          }
          timing.confirm((elapsedMs) => {
            if (this.held !== held) return;
            if (elapsedMs < threshold) check(threshold - elapsedMs);
            else this.batch(() => this.fireLongPress(held));
          });
        },
        Math.max(0, remaining),
      );
    };
    check(threshold - (timing?.elapsedMs ?? 0));
  }

  private dispatchNow(event: NativeRemoteEvent): boolean {
    if (event.key === "back" && event.phase === "down") this.abandonFocusRequest();
    if (event.key === "select") {
      if (event.phase === "down") this.selectDown = true;
      else if (event.phase === "up") this.selectDown = false;
      if (this.requestedFocus || this.recovery || this.blockedSelect) {
        if (event.phase !== "up") this.blockedSelect = true;
        else this.blockedSelect = false;
        return false;
      }
    }
    let handled = false;
    const revision = this.gestureRevision;
    this.batch(() => {
      handled = this.notifyObservers(event, revision);
      if (!this.currentGesture(revision)) {
        handled = true;
        return;
      }
      if (event.key === "select" && this.blockedSelect) return;
      if (event.key === "back" && event.phase === "down" && !handled) {
        for (const [handler, registration] of [...this.backHandlers].reverse()) {
          if (this.backHandlers.get(handler) !== registration) continue;
          if (notifyRemoteObserver(handler) || !this.currentGesture(revision)) {
            handled = true;
            break;
          }
        }
      }
      if (event.key !== "select") return;
      if (event.phase === "up") {
        const held = this.held;
        if (!held) return;
        if (
          held.target.longPress &&
          event.selectTiming &&
          event.selectTiming.elapsedMs >= (held.target.longPressDelay ?? 500)
        ) {
          this.fireLongPress(held);
          if (this.held !== held) return;
        }
        this.held = null;
        clearTimeout(held.timer);
        if (this.targetAt(held.id) !== held.target) return;
        const focusRevision = this.focusRevision;
        held.target.pressed(false);
        if (
          this.active &&
          !this.retired &&
          revision === this.gestureRevision &&
          focusRevision === this.focusRevision &&
          !this.requestedFocus &&
          this.targetAt(held.id) === held.target &&
          held.id === this.focused &&
          held.target.enabled() &&
          !held.long
        )
          held.target.activate();
        handled = true;
      } else if (event.phase === "down" && !this.held && this.focused) {
        const id = this.focused,
          target = this.targetAt(id);
        if (!target?.enabled()) return;
        const held = (this.held = { id, target, long: false } as NonNullable<NativeInput["held"]>);
        target.pressed(true);
        if (this.held !== held || this.retired) return;
        if (target.longPress) this.armLongPress(held, event.selectTiming);
        handled = true;
      } else handled = this.held !== null;
    });
    return handled;
  }
  dispose(): void {
    if (this.retired) return;
    this.cancelHeld(false);
    this.retired = true;
    this.targets.clear();
    this.tagged.clear();
    this.observers.clear();
    this.backHandlers.clear();
    this.activityListeners.clear();
    this.focused = null;
    this.retireFocusRequest();
    this.recovery = null;
    this.selectDown = false;
    this.blockedSelect = false;
    this.renderer = undefined;
    this.navigation = undefined;
  }
  setActive(active: boolean): void {
    if (this.retired || this.active === active) return;
    this.active = active;
    if (!active) this.cancelInteraction("inactive");
  }
  /** An admitted external editor owns the gesture even before native focus-loss
   * or key-up arrives. This cancels work; it does not acknowledge native focus. */
  cancelPendingInput(): void {
    this.cancelInteraction("text-entry");
  }
  private cancelInteraction(reason: "inactive" | "text-entry"): void {
    if (this.retired) return;
    const revision = ++this.gestureRevision;
    this.batch(() => {
      this.retireFocusRequest();
      this.recovery = null;
      this.selectDown = false;
      this.blockedSelect = false;
      this.cancelHeld(true);
      for (const observer of [...this.observers]) {
        if (this.retired || revision !== this.gestureRevision) break;
        observer({ eventType: "cancel", reason, eventKeyAction: 1, repeat: false });
      }
    });
  }
  /**
   * Apply the same directional ordering before a request is sent as after it.
   * Both explicit focus changes and previous remote moves retain their ordering.
   * A mounting preferred card only holds keys when no usable control has focus.
   */
  holdDirections(origin: NativeFocusRequestOrigin = "imperative"): () => void {
    this.directionHolds++;
    if (origin === "preferred") this.preferredHolds++;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.directionHolds--;
      if (origin === "preferred") this.preferredHolds--;
      // A held move that was never sent leaves focus where it is: resume from it.
      if (!this.retired) this.replayQueuedDirections();
      this.notifySettled();
    };
  }
  private directionMustWait(): boolean {
    // A direction waits for a pending directional move, and for any pending
    // request when no usable control has focus to move from (a screen that has
    // just mounted and asked for its first focus): it is replayed once the
    // device reports the requested focus, instead of being dropped.
    if (this.directionHolds > this.preferredHolds || this.requestedFocus?.origin === "directional")
      return true;
    if (!this.directionHolds && !this.requestedFocus) return false;
    const origin = this.navigationFocusID;
    return origin === null || !this.isTargetEnabled(origin);
  }
  private navigate(key: NativeDirection, repeat: boolean): boolean {
    if (!this.directionMustWait()) return this.navigation?.(key) ?? false;
    if (
      this.queuedDirections.filter((entry) => entry.key !== "select").length <
        MAX_QUEUED_DIRECTIONS &&
      (!repeat ||
        !this.queuedDirections.some(
          (direction) => direction.key !== "select" && direction.repeat && direction.key === key,
        ))
    )
      this.queuedDirections.push({ key, repeat });
    return true;
  }
  private replayQueuedDirections(): void {
    // Resolve each step from the observed native card. Several accepted key
    // downs can arrive before gainFocus produces its committed observation.
    while (
      this.active &&
      !this.retired &&
      this.requestedFocus === null &&
      !this.directionMustWait()
    ) {
      const next = this.queuedDirections.shift();
      if (!next) return;
      if (next.key === "select") {
        if (next.phase === "down" && this.queuedSelect === next.gesture) this.queuedSelect = null;
        this.dispatchNow(next);
      } else {
        this.navigation?.(next.key);
      }
    }
  }
  private abandonFocusRequest(): void {
    if (this.requestedFocus) {
      const from = this.requestedFocus.from;
      this.recovery = { from: from && this.targetAt(from) ? from : null };
    }
    this.retireFocusRequest();
  }
  private clearFocusRequest(): void {
    if (!this.requestedFocus) return;
    clearTimeout(this.requestedFocus.timer);
    this.requestedFocus = null;
  }
  private retireFocusRequest(): void {
    this.clearFocusRequest();
    this.clearQueuedInput();
    this.notifySettled();
  }
  private clearQueuedInput(keepNewest = 0): void {
    // Keys pressed while a request waited to be sent were meant for the screen it
    // lands on: they stay queued and replay from the control it focuses.
    const kept = Math.min(keepNewest, this.queuedDirections.length);
    this.queuedDirections.splice(0, this.queuedDirections.length - kept);
    this.expired = null;
    this.blockedSelect ||= this.queuedSelect !== null;
    this.queuedSelect = null;
  }
  private batch(work: () => void) {
    if (!this.retired) {
      if (this.renderer) this.renderer(work);
      else work();
    }
  }
  private assertActive() {
    if (this.retired) throw new RokuHostError("C07_INPUT_DISPOSED", "The input port was disposed");
  }
  private cancelHeld(notify: boolean) {
    const held = this.held;
    this.held = null;
    if (held) {
      clearTimeout(held.timer);
      if (notify && this.targetAt(held.id) === held.target) held.target.pressed(false);
    }
  }
}
