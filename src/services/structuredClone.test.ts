import { expect, it } from "vitest";
import { installWebRuntime } from "./installWebRuntime";
import { portableStructuredClone as clone } from "./structuredClone";
import { PortableDOMException, PortableRequest } from "./webRuntime";

it("leases the fallback before app code runs and preserves the host implementation", () => {
  const target: Record<string, unknown> = {};
  const first = installWebRuntime(undefined, target);
  const second = installWebRuntime(undefined, target);
  first();
  expect(target.structuredClone).toBe(clone);
  second();
  expect("structuredClone" in target).toBe(false);

  Object.defineProperty(target, "structuredClone", { value: structuredClone });
  const release = installWebRuntime(undefined, target);
  expect(target.structuredClone).toBe(structuredClone);
  release();
});

it("copies cycles and shared references across records, arrays, maps and sets", () => {
  class Model {
    constructor(readonly value = 1) {}
  }
  const model = new Model();
  const map = new Map<unknown, unknown>();
  const set = new Set([map, model]);
  map.set(model, set);
  map.set(map, map);
  const original = { model, map, set, items: [model, , undefined], number: -0, big: 9n, nan: NaN };
  const result = clone(original);
  expect(result.model).not.toBe(model);
  expect(Object.getPrototypeOf(result.model)).toBe(Object.prototype);
  expect(result.items[0]).toBe(result.model);
  expect(1 in result.items).toBe(false);
  expect(2 in result.items).toBe(true);
  expect(result.map.get(result.model)).toBe(result.set);
  expect(result.map.get(result.map)).toBe(result.map);
  expect(result.set.has(result.map)).toBe(true);
  expect(result.set.has(result.model)).toBe(true);
  expect(result.number).toBe(-0);
  expect(result.big).toBe(9n);
  expect(result.nan).toBeNaN();
});

it("reads enumerable own string keys once and creates data properties", () => {
  const record = Object.create(null);
  let reads = 0;
  Object.defineProperty(record, "__proto__", { enumerable: true, get: () => ++reads });
  Object.defineProperty(record, "hidden", { value: () => {} });
  record[Symbol()] = () => {};
  Object.defineProperty(record, Symbol.toStringTag, {
    get() {
      throw Error("symbol keys are ignored");
    },
  });
  const result = clone(record);
  expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
  expect(Object.keys(result)).toEqual(["__proto__"]);
  expect(Object.getOwnPropertyDescriptor(result, "__proto__")).toEqual({
    value: 1,
    configurable: true,
    writable: true,
    enumerable: true,
  });
  expect(reads).toBe(1);
});

it("copies the backing buffer once for slices and differently typed views", () => {
  const buffer = new ArrayBuffer(16);
  class Samples extends Int16Array {}
  const samples = new Samples(buffer, 2, 3);
  samples.set([2, 21, 210]);
  const result = clone({ samples, buffer, view: new DataView(buffer, 4, 2) });
  expect(Object.getPrototypeOf(result.samples)).toBe(Int16Array.prototype);
  expect(result.samples.buffer).toBe(result.buffer);
  expect(result.view.buffer).toBe(result.buffer);
  expect(result.view.byteOffset).toBe(4);
  expect(result.view.byteLength).toBe(2);
  expect(result.samples.byteOffset).toBe(2);
  expect([...result.samples]).toEqual([2, 21, 210]);
  result.samples[1] = 73;
  expect(samples[1]).toBe(21);
});

it("preserves standard values and clones an error's cyclic cause", () => {
  const error = new RangeError("out of bounds");
  error.cause = error;
  const pattern = /word/gi;
  pattern.lastIndex = 3;
  const result = clone([
    error,
    new Date(NaN),
    pattern,
    Object(false),
    Object(0),
    Object(""),
    Object(9n),
  ]);
  expect(result[0]).toBeInstanceOf(RangeError);
  expect(result[0].message).toBe("out of bounds");
  expect(result[0].cause).toBe(result[0]);
  expect(result[1].getTime()).toBeNaN();
  expect(result[2].flags).toBe("gi");
  expect(result[2].lastIndex).toBe(0);
  expect(result.slice(3).map((item) => item.valueOf())).toEqual([false, 0, "", 9n]);
});

it("reports DataCloneError without dropping unsupported data or pretending to transfer it", () => {
  const buffer = new ArrayBuffer(8);
  for (const value of [
    () => {},
    Symbol(),
    new WeakMap(),
    Promise.resolve(),
    new PortableRequest("https://example.test"),
  ]) {
    expect(() => clone({ nested: [value] })).toThrow(
      expect.objectContaining({ name: "DataCloneError" }),
    );
  }
  expect(() => clone(buffer, { transfer: [buffer] })).toThrow(PortableDOMException);
  expect(buffer.byteLength).toBe(8);
  structuredClone(buffer, { transfer: [buffer] });
  expect(() => clone(buffer)).toThrow(expect.objectContaining({ name: "DataCloneError" }));
  const throws = {
    get value() {
      throw new RangeError("app getter");
    },
  };
  expect(() => clone(throws)).toThrow(RangeError);
});

it("copies RegExp internals even when a subclass overrides its public accessors", () => {
  class Pattern extends RegExp {
    override get source(): string {
      throw new Error("called user source");
    }
    override get global(): boolean {
      throw new Error("called user flag");
    }
  }
  const input = new Pattern("r.n", "gi");
  const original = structuredClone(input);
  const output = clone(input);
  expect([output.source, output.flags, output.lastIndex]).toEqual([
    original.source,
    original.flags,
    original.lastIndex,
  ]);
  expect(Object.getPrototypeOf(output)).toBe(RegExp.prototype);
});

it("reads typed-array and DataView slots without invoking shadow getters", () => {
  const buffer = new ArrayBuffer(20);
  const array = new Uint16Array(buffer, 4, 2);
  array.set([0xcafe, 0xabcd]);
  const data = new DataView(buffer, 6, 2);
  for (const view of [array, data])
    for (const key of ["buffer", "byteOffset", "byteLength", "length"])
      Object.defineProperty(view, key, {
        get() {
          throw new Error("called user " + key);
        },
      });
  const expected = structuredClone({ buffer, array, data });
  const result = clone({ buffer, array, data });
  expect(result.array).toEqual(expected.array);
  expect(result.array.buffer).toBe(result.buffer);
  expect(result.array.byteOffset).toBe(4);
  expect(result.data.buffer).toBe(result.buffer);
  expect(result.data.byteOffset).toBe(6);
  expect(result.data.byteLength).toBe(2);
});

it("rejects Arguments before reading its entries and preserves ordinary array-like records", () => {
  const args = (function (_id: string, _value: number) {
    return arguments;
  })("id", 7);
  Object.defineProperty(args, "0", {
    get() {
      throw new Error("read an Arguments entry");
    },
  });
  for (const serialize of [structuredClone, clone])
    expect(() => serialize({ args })).toThrow(expect.objectContaining({ name: "DataCloneError" }));

  const record = { 0: "id", 1: 7, callee: "field", length: 2 };
  expect(clone(record)).toEqual(structuredClone(record));
  expect(clone(Math)).toEqual(structuredClone(Math));
});

it("rejects a Promise even when the engine reports an ordinary object tag", () => {
  const input = Promise.resolve(7);
  Object.defineProperty(input, Symbol.toStringTag, { value: "Object" });
  expect(Object.prototype.toString.call(input)).toBe("[object Object]");
  expect(() => structuredClone(input)).toThrow(expect.objectContaining({ name: "DataCloneError" }));
  expect(() => clone({ pending: input })).toThrow(
    expect.objectContaining({ name: "DataCloneError" }),
  );
});

it("serializes an Error's own data cause without executing a cause accessor", () => {
  const input = new Error("offline");
  Object.defineProperty(input, "cause", {
    get() {
      throw new RangeError("user cause accessed");
    },
  });
  const expected = structuredClone(input);
  const output = clone(input);
  expect(output.message).toBe(expected.message);
  expect(Object.hasOwn(output, "cause")).toBe(Object.hasOwn(expected, "cause"));
});
