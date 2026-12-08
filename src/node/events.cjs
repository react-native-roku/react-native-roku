"use strict";
/**
 * Node's `events` for libraries that reach it. Small, no Node APIs. Used only
 * when the app has no `events` package of its own (see build/nodeBuiltins.mjs).
 */
function EventEmitter() {
  EventEmitter.init.call(this);
}
EventEmitter.EventEmitter = EventEmitter;
EventEmitter.defaultMaxListeners = 10;
EventEmitter.init = function init() {
  if (this._events === undefined || this._events === Object.getPrototypeOf(this)._events)
    this._events = Object.create(null);
  this._maxListeners = this._maxListeners || undefined;
};
const proto = EventEmitter.prototype;
proto._events = undefined;
proto._maxListeners = undefined;
function add(emitter, type, listener, prepend) {
  if (typeof listener !== "function")
    throw new TypeError('The "listener" argument must be of type function');
  if (emitter._events === undefined) emitter._events = Object.create(null);
  if (emitter._events.newListener !== undefined)
    emitter.emit("newListener", type, listener.listener ?? listener);
  const list = (emitter._events[type] ??= []);
  if (prepend) list.unshift(listener);
  else list.push(listener);
  return emitter;
}
function wrapOnce(emitter, type, listener) {
  const wrapper = function (...args) {
    emitter.removeListener(type, wrapper);
    return listener.apply(emitter, args);
  };
  wrapper.listener = listener;
  return wrapper;
}
proto.setMaxListeners = function setMaxListeners(count) {
  this._maxListeners = count;
  return this;
};
proto.getMaxListeners = function getMaxListeners() {
  return this._maxListeners === undefined ? EventEmitter.defaultMaxListeners : this._maxListeners;
};
proto.on = proto.addListener = function on(type, listener) {
  return add(this, type, listener, false);
};
proto.prependListener = function prependListener(type, listener) {
  return add(this, type, listener, true);
};
proto.once = function once(type, listener) {
  return add(this, type, wrapOnce(this, type, listener), false);
};
proto.prependOnceListener = function prependOnceListener(type, listener) {
  return add(this, type, wrapOnce(this, type, listener), true);
};
proto.off = proto.removeListener = function removeListener(type, listener) {
  const list = this._events?.[type];
  if (!list) return this;
  const index = list.findIndex((item) => item === listener || item.listener === listener);
  if (index < 0) return this;
  list.splice(index, 1);
  if (!list.length) delete this._events[type];
  if (this._events.removeListener !== undefined) this.emit("removeListener", type, listener);
  return this;
};
proto.removeAllListeners = function removeAllListeners(type) {
  if (this._events === undefined) return this;
  if (type === undefined) this._events = Object.create(null);
  else delete this._events[type];
  return this;
};
proto.emit = function emit(type, ...args) {
  const list = this._events?.[type];
  if (!list) {
    if (type === "error") {
      const error = args[0];
      if (error instanceof Error) throw error;
      throw new Error("Unhandled error. (" + String(error) + ")");
    }
    return false;
  }
  for (const listener of list.slice()) listener.apply(this, args);
  return true;
};
proto.listeners = function listeners(type) {
  return (this._events?.[type] ?? []).map((item) => item.listener ?? item);
};
proto.rawListeners = function rawListeners(type) {
  return (this._events?.[type] ?? []).slice();
};
proto.listenerCount = function listenerCount(type) {
  return this._events?.[type]?.length ?? 0;
};
proto.eventNames = function eventNames() {
  return this._events ? Reflect.ownKeys(this._events) : [];
};
EventEmitter.listenerCount = (emitter, type) => emitter.listenerCount(type);
EventEmitter.once = (emitter, type) =>
  new Promise((resolve, reject) => {
    const onError = (error) => {
      emitter.removeListener(type, onEvent);
      reject(error);
    };
    const onEvent = (...args) => {
      if (type !== "error") emitter.removeListener("error", onError);
      resolve(args);
    };
    emitter.once(type, onEvent);
    if (type !== "error") emitter.once("error", onError);
  });
module.exports = EventEmitter;
