import { describe, expect, it } from "vitest";
import { deriveKeys, resolveKeys, resolveLayout, type LayoutInputs } from "./flatListFrames";

const window = { first: 10, last: 15 };

describe("FlatList key derivation", () => {
  it("keeps reported keys and gives later repeats unused generated keys", () => {
    const data = ["a", "b", "a", "c", "a~1", "a"];
    const derived = deriveKeys(data, (item) => item);
    expect(derived.keys).toEqual(data);
    expect(derived.cellKeys).toEqual(["a", "b", "a~2", "c", "a~1", "a~3"]);
    expect(new Set(derived.cellKeys).size).toBe(data.length);
    expect(derived.duplicates).toEqual(["a"]);
    expect(deriveKeys(data, (item) => item).cellKeys).toEqual(derived.cellKeys);
    const unique = deriveKeys(["x", "y"], (item) => item);
    expect(unique.cellKeys).toBe(unique.keys);
    expect(unique.duplicates).toEqual([]);
  });

  it("leaves sparse slots empty without counting them as repeats", () => {
    const data = ["a", "b", "c", "d"];
    delete data[1];
    delete data[2];
    const derived = deriveKeys(data, (item) => item);
    expect(1 in derived.keys).toBe(false);
    expect(derived.duplicates).toEqual([]);
  });

  it("reuses key arrays for equal output and checks changed callbacks", () => {
    const data = Array.from({ length: 100 }, (_, index) => ({ id: String(index) }));
    let calls = 0;
    const extract = (prefix: string) => (item: { id: string }) => {
      calls++;
      return prefix + item.id;
    };
    const first = resolveKeys(null, data, extract(""), undefined, window);
    expect(calls).toBe(100);
    calls = 0;
    const checked = resolveKeys(first, data, extract(""), undefined, window);
    expect(checked.keys).toBe(first.keys);
    // Both ends plus the window and one neighbour on each side.
    expect(calls).toBe(2 + 7);
    calls = 0;
    const same = resolveKeys(checked, data, checked.extract, undefined, window);
    expect(same).toBe(checked);
    expect(calls).toBe(0);
    const copied = resolveKeys(same, [...data], same.extract, undefined, window);
    expect(copied.keys).toBe(first.keys);
    const changed = resolveKeys(copied, copied.data, extract("b-"), undefined, window);
    expect(changed.keys).not.toBe(first.keys);
    expect(changed.keys[99]).toBe("b-99");
    const extra = resolveKeys(changed, changed.data, changed.extract, 1, window);
    expect(extra.keys).toBe(changed.keys);
  });
});

describe("FlatList frame derivation", () => {
  const data = Array.from({ length: 200 }, (_, index) => index),
    cellKeys = data.map(String);
  const inputs = (
    getItemLayout: LayoutInputs<number>["getItemLayout"],
    extraData?: unknown,
  ): LayoutInputs<number> => ({
    data,
    getItemLayout,
    separated: false,
    cellKeys,
    measurements: new Map(),
    measurementVersion: 0,
    estimate: 20,
    extraData,
  });

  it("rebuilds frames when a changed callback differs at a checked index", () => {
    const uniform = (_data: unknown, index: number) => ({ length: 20, offset: index * 20 });
    const first = resolveLayout(null, inputs(uniform), window);
    expect(first.layout.total).toBe(4000);
    const same = resolveLayout(
      first,
      inputs((_data, index) => ({ length: 20, offset: index * 20 })),
      window,
    );
    expect(same.layout).toBe(first.layout);
    // A taller row outside the window shifts the last frame.
    const taller = resolveLayout(
      same,
      inputs((_data, index) => ({
        length: index === 100 ? 40 : 20,
        offset: index * 20 + (index > 100 ? 20 : 0),
      })),
      window,
    );
    expect(taller.layout).not.toBe(first.layout);
    expect(taller.layout.total).toBe(4020);
    expect(taller.layout.frames[150].offset).toBe(3020);
  });

  it("treats extraData as a reason to check the same callback again", () => {
    let size = 20;
    const variable = (_data: unknown, index: number) => ({ length: size, offset: index * size });
    const first = resolveLayout(null, inputs(variable), window);
    size = 30;
    expect(resolveLayout(first, inputs(variable), window).layout).toBe(first.layout);
    const updated = resolveLayout(first, inputs(variable, 1), window);
    expect(updated.layout.frames[12].offset).toBe(360);
  });

  it("reuses equal rebuilt frames for new data with the same geometry", () => {
    const uniform = (_data: unknown, index: number) => ({ length: 20, offset: index * 20 });
    const first = resolveLayout(null, inputs(uniform), window);
    const copy = resolveLayout(first, { ...inputs(uniform), data: [...data] }, window);
    expect(copy.layout).toBe(first.layout);
  });
});
