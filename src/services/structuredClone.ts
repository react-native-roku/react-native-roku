import {
  PortableAbortController,
  PortableAbortSignal,
  PortableDOMException,
  PortableHeaders,
  PortableRequest,
  PortableResponse,
} from "./webRuntime";

function cannotClone(kind: string): never {
  throw new PortableDOMException(`Cannot clone ${kind}`, "DataCloneError");
}

// RegExp.prototype.flags reads public properties, including subclass overrides.
// Structured serialization reads the flags held by the engine instead.
const regexpFlags = [
  ["hasIndices", "d"],
  ["global", "g"],
  ["ignoreCase", "i"],
  ["multiline", "m"],
  ["dotAll", "s"],
  ["unicode", "u"],
  ["unicodeSets", "v"],
  ["sticky", "y"],
] as const;

function internalValue<T>(prototype: object, property: string, value: object): T {
  const get = Object.getOwnPropertyDescriptor(prototype, property)?.get;
  if (!get) cannotClone(property);
  try {
    return get.call(value) as T;
  } catch {
    cannotClone(property);
  }
}

/** Hermes has no native structured clone or buffer transfer. Preserve object identity
 * across the entire graph, including Map keys, error causes and typed-array buffers. */
export function portableStructuredClone<T>(value: T, options?: StructuredSerializeOptions): T {
  if (!arguments.length) throw new TypeError("structuredClone requires a value");
  if (options?.transfer && Array.from(options.transfer).length) cannotClone("transferable objects");
  const seen = new Map<object, unknown>();
  function clone(input: unknown): unknown {
    if (typeof input === "symbol" || typeof input === "function") cannotClone(typeof input);
    if (input === null || typeof input !== "object") return input;
    if (seen.has(input)) return seen.get(input);
    // Hermes implements Promise in JS and may report [object Object]. Its
    // internal state must never become ordinary enumerable application data.
    if (typeof Promise === "function" && input instanceof Promise) cannotClone("Promise");

    const proto = Object.getPrototypeOf(input);
    const ordinaryRecord = proto === null || proto === Object.prototype;
    let copy: unknown;
    if (input instanceof Map) {
      const map = new Map();
      seen.set(input, map);
      for (const [key, item] of Array.from(Map.prototype.entries.call(input)))
        map.set(clone(key), clone(item));
      return map;
    }
    if (input instanceof Set) {
      const set = new Set();
      seen.set(input, set);
      for (const item of Array.from(Set.prototype.values.call(input))) set.add(clone(item));
      return set;
    }
    if (input instanceof PortableDOMException) {
      copy = new PortableDOMException(input.message, input.name);
    } else if (input instanceof Error) {
      const constructors = [
        EvalError,
        RangeError,
        ReferenceError,
        SyntaxError,
        TypeError,
        URIError,
      ];
      const Ctor = constructors.find((type) => type.name === input.name) ?? Error;
      const error = new Ctor();
      seen.set(input, error);
      if (Object.hasOwn(input, "message"))
        Object.defineProperty(error, "message", {
          value: String(input.message),
          configurable: true,
          writable: true,
        });
      const cause = Object.getOwnPropertyDescriptor(input, "cause");
      if (cause && "value" in cause)
        Object.defineProperty(error, "cause", {
          value: clone(cause.value),
          configurable: true,
          writable: true,
        });
      if (typeof input.stack === "string") error.stack = input.stack;
      return error;
    } else if (input instanceof Date) {
      copy = new Date(Date.prototype.getTime.call(input));
    } else if (input instanceof RegExp) {
      const source = internalValue<string>(RegExp.prototype, "source", input);
      const flags = regexpFlags
        .filter(([property]) =>
          Object.getOwnPropertyDescriptor(RegExp.prototype, property)?.get?.call(input),
        )
        .map(([, flag]) => flag)
        .join("");
      copy = new RegExp(source, flags);
    } else if (input instanceof ArrayBuffer) {
      try {
        const bytes = new Uint8Array(input);
        const buffer = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(buffer).set(bytes);
        copy = buffer;
      } catch {
        cannotClone("detached or inaccessible ArrayBuffer");
      }
    } else if (ArrayBuffer.isView(input)) {
      const dataView = input instanceof DataView;
      const prototype = dataView ? DataView.prototype : Object.getPrototypeOf(Uint8Array.prototype);
      const buffer = clone(internalValue<ArrayBuffer>(prototype, "buffer", input)) as ArrayBuffer;
      const offset = internalValue<number>(prototype, "byteOffset", input);
      if (dataView) {
        copy = new DataView(buffer, offset, internalValue<number>(prototype, "byteLength", input));
      } else {
        // Recreate the intrinsic view, even when the app subclasses it.
        const tag =
          Object.getOwnPropertyDescriptor(
            Object.getPrototypeOf(Uint8Array.prototype),
            Symbol.toStringTag,
          )?.get?.call(input) ?? Object.prototype.toString.call(input).slice(8, -1);
        const Ctor = (globalThis as unknown as Record<string, typeof Uint8Array>)[tag];
        if (!Ctor?.BYTES_PER_ELEMENT) cannotClone(tag);
        copy = new Ctor(buffer, offset, internalValue<number>(prototype, "length", input));
      }
    } else if (input instanceof Boolean) {
      copy = Object(Boolean.prototype.valueOf.call(input));
    } else if (input instanceof Number) {
      copy = Object(Number.prototype.valueOf.call(input));
    } else if (input instanceof String) {
      copy = Object(String.prototype.valueOf.call(input));
    } else if (typeof BigInt === "function" && proto === BigInt.prototype) {
      copy = Object(BigInt.prototype.valueOf.call(input));
    } else {
      // Arguments inherits directly from Object.prototype but carries its own
      // engine brand. A plain record's user-defined display tag is not a field
      // to serialize, and reading it could invoke an application getter.
      const tag =
        Array.isArray(input) || (ordinaryRecord && Symbol.toStringTag in input)
          ? "Object"
          : Object.prototype.toString.call(input).slice(8, -1);
      if (
        tag !== "Object" ||
        input instanceof PortableAbortController ||
        input instanceof PortableAbortSignal ||
        input instanceof PortableHeaders ||
        input instanceof PortableRequest ||
        input instanceof PortableResponse
      )
        cannotClone(tag);
      const object = Array.isArray(input) ? new Array(input.length) : {};
      seen.set(input, object);
      for (const key of Object.keys(input)) {
        if (Object.hasOwn(input, key)) {
          Object.defineProperty(object, key, {
            value: clone((input as Record<string, unknown>)[key]),
            writable: true,
            configurable: true,
            enumerable: true,
          });
        }
      }
      return object;
    }
    seen.set(input, copy);
    return copy;
  }
  return clone(value) as T;
}
