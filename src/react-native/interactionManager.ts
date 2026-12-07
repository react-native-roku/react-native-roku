import { EventEmitter } from "./nativeModules";
import { warnOnce } from "../host/degrade";
const warnObserver = () =>
  warnOnce(
    "interaction-observer",
    "RNR_INTERACTION_LISTENER",
    "An InteractionManager observer failed. Handles and later queued work remain active.",
  );

const events = new EventEmitter();
const clock = () => performance.now();
let deadline = 0;
type Task = (() => unknown) | { gen(): Promise<unknown> };
/** Let the device handle queued input between successive collection commits. */
export const yieldAfterInteractionTask = {};
let sequence = 0,
  timer: ReturnType<typeof setTimeout> | undefined,
  flushing = false;
const interactions = new Set<number>();
const queue: Array<{
  task?: Task;
  resolve(): void;
  reject(error: unknown): void;
  cancelled: boolean;
}> = [];
function schedule() {
  if (timer != null || flushing || interactions.size || !queue.length) return;
  timer = setTimeout(() => {
    timer = undefined;
    void flush();
  }, 0);
}
function reportTaskFailure() {
  warnOnce(
    "interaction-task",
    "RNR_INTERACTION_TASK",
    "An InteractionManager task failed; the remaining queued tasks can still run.",
  );
}
async function flush() {
  if (interactions.size) return;
  flushing = true;
  const start = deadline > 0 ? clock() : 0;
  try {
    while (!interactions.size && queue.length) {
      const next = queue.shift()!;
      if (next.cancelled) continue;
      try {
        if (typeof next.task === "function") {
          const result = next.task();
          if (typeof (result as PromiseLike<unknown> | null | undefined)?.then === "function")
            await result;
          RNR_DIRECT: if (result === yieldAfterInteractionTask) {
            next.resolve();
            break;
          }
        } else if (next.task) await next.task.gen();
        next.resolve();
      } catch (error) {
        next.reject(error);
        reportTaskFailure();
      }
      if (deadline > 0 && clock() - start >= deadline) break;
    }
  } finally {
    flushing = false;
    schedule();
  }
}
/** Real deferred JS work with explicit interaction leases and cancellation. */
export const InteractionManager = Object.freeze({
  Events: Object.freeze({
    interactionStart: "interactionStart",
    interactionComplete: "interactionComplete",
  } as const),
  addListener(type: string, listener: (...args: unknown[]) => unknown, context?: unknown) {
    return events.addListener(type, (...values: unknown[]) => {
      try {
        void Promise.resolve(listener.apply(context, values)).catch(warnObserver);
      } catch {
        warnObserver();
      }
    });
  },
  setDeadline(value: number) {
    deadline = value;
  },
  createInteractionHandle(): number {
    const handle = ++sequence;
    interactions.add(handle);
    if (interactions.size === 1) events.emit("interactionStart");
    return handle;
  },
  clearInteractionHandle(handle: number): void {
    const last = interactions.delete(handle) && interactions.size === 0;
    schedule();
    if (last) events.emit("interactionComplete");
  },
  runAfterInteractions(task?: Task) {
    let entry: (typeof queue)[number];
    const promise = new Promise<void>((resolve, reject) => {
      entry = { task, resolve, reject, cancelled: false };
      queue.push(entry);
      schedule();
    });
    // This queue also accepts fire-and-forget work. Keep its original failure
    // available to callers of `then` without leaving ignored tasks unhandled.
    void promise.catch(() => undefined);
    return {
      then: promise.then.bind(promise),
      done: (resolve?: () => void, reject?: (error: unknown) => void) => {
        void promise.then(resolve, reject).catch(reportTaskFailure);
      },
      cancel() {
        if (!entry.cancelled) {
          entry.cancelled = true;
          const index = queue.indexOf(entry);
          if (index >= 0) queue.splice(index, 1);
          entry.resolve();
        }
        if (!queue.length && timer != null) {
          clearTimeout(timer);
          timer = undefined;
        }
      },
    };
  },
});
