const p6NativeImmediate = globalThis.setImmediate;
const p6WallClock = Date.now;
const p6NativeDate = Date;
const p6Epoch = 1700000000000;
let p6Clock = 0;
let p6NextTimer = 0;
const p6Timers = new Map();
function p6Timer(callback, delay, args, interval) {
  const token = ++p6NextTimer;
  const timeout = Math.max(1, Number(delay) || 0);
  p6Timers.set(token, {
    callback,
    args,
    due: p6Clock + timeout,
    interval: interval ? timeout : null,
  });
  return token;
}
globalThis.setTimeout = (callback, delay, ...args) => p6Timer(callback, delay, args, false);
globalThis.setInterval = (callback, delay, ...args) => p6Timer(callback, delay, args, true);
globalThis.clearTimeout = globalThis.clearInterval = (token) => {
  p6Timers.delete(token);
};
globalThis.queueMicrotask = (callback) => HermesInternal.enqueueJob(callback);
globalThis.performance = { now: () => p6Clock };
globalThis.console = {
  log: (...args) => print(...args),
  warn: (...args) => print(...args),
  error: (...args) => print(...args),
};
globalThis.Date = function Date(...args) {
  if (!new.target) return new p6NativeDate(p6Epoch + p6Clock).toString();
  return Reflect.construct(p6NativeDate, args.length ? args : [p6Epoch + p6Clock], new.target);
};
Object.setPrototypeOf(Date, p6NativeDate);
Date.prototype = p6NativeDate.prototype;
Object.defineProperty(Date, "now", { value: () => p6Epoch + p6Clock });
function p6TickTimers(delta) {
  const end = p6Clock + delta;
  let count = 0;
  while (true) {
    let next, key;
    for (const [token, timer] of p6Timers) {
      if (timer.due <= end && (!next || timer.due < next.due)) {
        next = timer;
        key = token;
      }
    }
    if (!next) break;
    if (++count > 20000) throw Error("P6 virtual timer runaway");
    p6Clock = next.due;
    if (next.interval === null) p6Timers.delete(key);
    else next.due += next.interval;
    next.callback(...next.args);
  }
  p6Clock = end;
}
const p6Yield = () => new Promise((resolve) => p6NativeImmediate(resolve));
