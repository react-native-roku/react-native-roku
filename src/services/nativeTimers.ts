import { warnOnce } from "../host/degrade";

/** JS turn scheduling only; these callbacks never acknowledge native presentation. */
const normalizedTimers = new WeakSet<Function>();
// The SDK can deliver several expired timers in one Hermes call. A new
// screen's first response should get a microtask checkpoint before the
// next wave of data. Only the timers installed during that synchronous
// commit share this token. Never retain a root through a long-lived timer.
export interface ForegroundTimers {
  active: boolean;
  firstDelay?: number;
  deferred?: boolean;
  parent?: ForegroundTimers;
}
export const commitTimers: { current?: ForegroundTimers } = {};
const waiting = new Map<unknown, object>();
const intervals = new Map<number, { timer?: ReturnType<typeof setTimeout> }>();
let intervalSequence = 0;

function retireFallbackInterval(handle: unknown): boolean {
  // Keep retired fallback IDs in the same negative range without retaining timer entries.
  if (
    typeof handle !== "number" ||
    !Number.isSafeInteger(handle) ||
    handle >= 0 ||
    handle < intervalSequence
  )
    return false;
  const entry = intervals.get(handle);
  if (entry) {
    intervals.delete(handle);
    clearTimeout(entry.timer);
  }
  return true;
}

function installPerformanceClock(): void {
  let clock = globalThis.performance;
  if (!clock) globalThis.performance = clock = {} as Performance;
  if (typeof clock.now !== "function") {
    const origin = typeof clock.timeOrigin === "number" ? clock.timeOrigin : Date.now();
    let last = 0;
    // This is a JavaScript scheduling clock; it cannot observe device presentation.
    if (typeof clock.timeOrigin !== "number")
      Object.defineProperty(clock, "timeOrigin", { value: origin, configurable: true });
    clock.now = () => (last = Math.max(last, Date.now() - origin));
  }
  if (typeof clock.mark !== "function")
    clock.mark = (name, options) => {
      const startTime = options?.startTime ?? clock.now();
      if (!Number.isFinite(startTime) || startTime < 0)
        throw new TypeError("A performance mark requires a finite nonnegative startTime");
      warnOnce(
        "performance-mark",
        "RNR_PERFORMANCE_MARK",
        "Roku returns a JavaScript timestamp for performance.mark without retaining timeline entries.",
      );
      const data = {
        name: String(name),
        entryType: "mark",
        startTime,
        duration: 0,
        detail: options?.detail ?? null,
      };
      return { ...data, toJSON: () => ({ ...data }) };
    };
}

function invokeFallbackTimerCallback(callback: () => void, code: string, name: string): void {
  const report = () =>
    warnOnce(code, code, `A scheduled ${name} callback failed; the channel can continue.`);
  try {
    const result: unknown = callback();
    if ((typeof result === "object" && result !== null) || typeof result === "function")
      void Promise.resolve(result).catch(report);
  } catch {
    report();
  }
}

export function installNativeAnimationFrames(): void {
  installPerformanceClock();
  const nativeTimeout = globalThis.setTimeout;
  if (typeof nativeTimeout === "function" && !normalizedTimers.has(nativeTimeout)) {
    // The SDK binding requires a delay argument even for a next-turn callback.
    const schedule = (callback: (...args: unknown[]) => void, delay = 0, ...args: unknown[]) => {
      const group = commitTimers.current;
      if (!group || typeof callback !== "function" || typeof delay !== "number" || !(delay > 0))
        return nativeTimeout(callback, delay, ...args);
      const handle = nativeTimeout(
        function (this: unknown, ...values: unknown[]) {
          if (!group.active) return callback.apply(this, values);
          if (group.firstDelay === undefined) {
            group.firstDelay = delay;
            queueMicrotask(() => {
              group.active = false;
            });
          }
          if (!group.deferred && delay <= group.firstDelay) return callback.apply(this, values);
          group.deferred = true;
          // The native timer is already delivered. Keep it cancellable until
          // the checkpoint and preserve its arguments and receiver.
          const ticket = {};
          waiting.set(handle, ticket);
          queueMicrotask(() => {
            if (waiting.get(handle) !== ticket) return;
            waiting.delete(handle);
            callback.apply(this, values);
          });
        },
        delay,
        ...args,
      );
      return handle;
    };
    normalizedTimers.add(schedule);
    globalThis.setTimeout = schedule as typeof setTimeout;
  }
  if (typeof Promise.allSettled !== "function")
    Object.defineProperty(Promise, "allSettled", {
      configurable: true,
      writable: true,
      value: async (values: Iterable<unknown>) =>
        Promise.all(
          Array.from(values, (value) =>
            Promise.resolve(value).then(
              (value) => ({ status: "fulfilled", value }),
              (reason) => ({ status: "rejected", reason }),
            ),
          ),
        ),
    });
  if (typeof globalThis.queueMicrotask !== "function")
    globalThis.queueMicrotask = (callback) => {
      if (typeof callback !== "function") throw new TypeError("A microtask requires a callback");
      void Promise.resolve()
        .then(callback)
        .catch(() =>
          warnOnce(
            "microtask-callback",
            "RNR_MICROTASK_CALLBACK",
            "A queued microtask failed; the Roku channel can keep running.",
          ),
        );
    };
  if (typeof globalThis.setInterval !== "function") {
    const nativeClearInterval = globalThis.clearInterval;
    globalThis.setInterval = ((
      callback: (...args: unknown[]) => void,
      milliseconds = 0,
      ...args: unknown[]
    ) => {
      if (typeof callback !== "function") throw new TypeError("Intervals require a callback");
      const delay = Math.max(1, Math.min(2_147_483_647, Number(milliseconds) || 0));
      const id = --intervalSequence,
        entry: { timer?: ReturnType<typeof setTimeout> } = {};
      function arm() {
        try {
          entry.timer = setTimeout(tick, delay);
        } catch (error) {
          intervals.delete(id);
          throw error;
        }
      }
      const tick = () => {
        if (intervals.get(id) !== entry) return;
        invokeFallbackTimerCallback(() => callback(...args), "RNR_INTERVAL_CALLBACK", "interval");
        if (intervals.get(id) !== entry) return;
        try {
          arm();
        } catch {
          warnOnce(
            "fallback-interval-scheduler",
            "RNR_INTERVAL_SCHEDULER",
            "The Roku timer could not schedule another interval turn. The interval has stopped.",
          );
        }
      };
      intervals.set(id, entry);
      arm();
      return id;
    }) as typeof setInterval;
    globalThis.clearInterval = ((handle) => {
      if (retireFallbackInterval(handle) || handle == null) return;
      if (typeof nativeClearInterval === "function")
        (nativeClearInterval as (value: unknown) => void)(handle);
      else (clearTimeout as (value: unknown) => void)(handle);
    }) as typeof clearInterval;
  }
  // React Native defines these two; apps and libraries call them as bare globals.
  if (typeof globalThis.setImmediate !== "function") {
    globalThis.setImmediate = ((callback: (...args: unknown[]) => void, ...args: unknown[]) => {
      if (typeof callback !== "function") throw new TypeError("setImmediate requires a callback");
      return setTimeout(
        () =>
          invokeFallbackTimerCallback(
            () => callback(...args),
            "RNR_IMMEDIATE_CALLBACK",
            "immediate",
          ),
        0,
      );
    }) as unknown as typeof setImmediate;
    globalThis.clearImmediate = ((handle) => {
      if (handle != null) clearTimeout(handle as never);
    }) as typeof clearImmediate;
  }
  for (const name of ["clearTimeout", "clearInterval"] as const) {
    const native = globalThis[name];
    if (typeof native !== "function" || normalizedTimers.has(native)) continue;
    // Browser/RN callers routinely clear an optional timer. Bare Hermes and
    // firmware bindings accept a numeric handle and may throw for undefined.
    const dispose = (handle: Parameters<typeof clearTimeout>[0]) => {
      if (!retireFallbackInterval(handle) && handle != null && !waiting.delete(handle))
        native(handle);
    };
    normalizedTimers.add(dispose);
    globalThis[name] = dispose as typeof native;
  }
  if (typeof globalThis.requestAnimationFrame !== "function") {
    globalThis.requestAnimationFrame = (callback) => {
      if (typeof callback !== "function")
        throw new TypeError("An animation frame requires a callback");
      return setTimeout(
        () =>
          invokeFallbackTimerCallback(
            () => callback(typeof performance === "undefined" ? Date.now() : performance.now()),
            "RNR_FRAME_CALLBACK",
            "animation frame",
          ),
        16,
      ) as unknown as number;
    };
    globalThis.cancelAnimationFrame = (handle) => clearTimeout(handle);
  }
  if (typeof globalThis.requestIdleCallback !== "function") {
    globalThis.requestIdleCallback = (callback, options) => {
      if (typeof callback !== "function")
        throw new TypeError("An idle callback requires a function");
      warnOnce(
        "idle-callback",
        "RNR_IDLE_CALLBACK",
        "Roku runs idle callbacks on a timer with a short JavaScript budget.",
      );
      const requestedAt = performance.now();
      const timeout = options?.timeout;
      return setTimeout(() => {
        const startedAt = performance.now();
        const didTimeout = timeout !== undefined && startedAt - requestedAt >= timeout;
        invokeFallbackTimerCallback(
          () =>
            callback({
              didTimeout,
              timeRemaining: () =>
                didTimeout ? 0 : Math.max(0, 4 - (performance.now() - startedAt)),
            }),
          "RNR_IDLE_CALLBACK_FAILURE",
          "idle",
        );
      }, 0) as unknown as number;
    };
    globalThis.cancelIdleCallback = (handle) => {
      if (handle != null) clearTimeout(handle);
    };
  }
}
