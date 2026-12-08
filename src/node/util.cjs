"use strict";
const deepEqual = require("./equal.cjs");
/**
 * Node's `util` for libraries that reach it: the parts that do not need Node.
 * `inspect` is a plain-text approximation, not Node's exact output.
 */
function inspect(value, options) {
  const depth = typeof options?.depth === "number" ? options.depth : 2;
  const seen = [];
  const show = (item, level) => {
    if (typeof item === "string") return level ? JSON.stringify(item) : item;
    if (typeof item === "function") return `[Function${item.name ? ": " + item.name : ""}]`;
    if (typeof item === "bigint") return item + "n";
    if (typeof item === "symbol") return String(item);
    if (item === null || typeof item !== "object") return String(item);
    if (item instanceof Error) return item.stack || String(item);
    if (seen.includes(item)) return "[Circular]";
    if (level > depth) return Array.isArray(item) ? "[Array]" : "[Object]";
    seen.push(item);
    const text = Array.isArray(item)
      ? "[" + item.map((entry) => show(entry, level + 1)).join(", ") + "]"
      : "{" +
        Object.keys(item)
          .map((key) => key + ": " + show(item[key], level + 1))
          .join(", ") +
        "}";
    seen.pop();
    return text;
  };
  return show(value, 0);
}
function format(first, ...rest) {
  if (typeof first !== "string") return [first, ...rest].map((item) => inspect(item)).join(" ");
  let index = 0;
  const text = first.replace(/%[sdifjoO%]/g, (token) => {
    if (token === "%%") return "%";
    if (index >= rest.length) return token;
    const value = rest[index++];
    if (token === "%s") return typeof value === "string" ? value : inspect(value);
    if (token === "%d" || token === "%i" || token === "%f")
      return String(
        token === "%d" ? Number(value) : token === "%i" ? parseInt(value) : parseFloat(value),
      );
    if (token === "%j") return JSON.stringify(value);
    return inspect(value);
  });
  return [text, ...rest.slice(index).map((item) => inspect(item))].join(" ");
}
function inherits(constructor, superConstructor) {
  Object.defineProperty(constructor, "super_", {
    value: superConstructor,
    writable: true,
    configurable: true,
  });
  Object.setPrototypeOf(constructor.prototype, superConstructor.prototype);
}
const custom = Symbol.for("nodejs.util.promisify.custom");
function promisify(original) {
  if (original[custom]) return original[custom];
  return function promisified(...args) {
    return new Promise((resolve, reject) =>
      original.call(this, ...args, (error, value) => (error ? reject(error) : resolve(value))),
    );
  };
}
promisify.custom = custom;
function callbackify(original) {
  return function callbackified(...args) {
    const callback = args.pop();
    original.apply(this, args).then(
      (value) => callback(null, value),
      (error) => callback(error),
    );
  };
}
const kind = (name) => (value) => Object.prototype.toString.call(value) === `[object ${name}]`;
module.exports = {
  format,
  inspect,
  inherits,
  promisify,
  callbackify,
  deprecate: (fn) => fn,
  debuglog: () => Object.assign(() => {}, { enabled: false }),
  isDeepStrictEqual: (a, b, options) =>
    deepEqual(a, b, true, options === true || options?.skipPrototype === true),
  isArray: Array.isArray,
  isBoolean: (value) => typeof value === "boolean",
  isFunction: (value) => typeof value === "function",
  isNull: (value) => value === null,
  isNumber: (value) => typeof value === "number",
  isObject: (value) => value !== null && typeof value === "object",
  isString: (value) => typeof value === "string",
  isUndefined: (value) => value === undefined,
  types: {
    isDate: kind("Date"),
    isRegExp: kind("RegExp"),
    isPromise: kind("Promise"),
    isMap: kind("Map"),
    isSet: kind("Set"),
  },
  TextEncoder: globalThis.TextEncoder,
  TextDecoder: globalThis.TextDecoder,
};
