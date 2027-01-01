import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { FontResources } from "./FontResources";
import type { LayoutStyle } from "./flexLayout";
import { ParagraphLayoutCache } from "./paragraphCache";
import type { PreparedTextMetrics } from "./preparedTextMetrics";
import { layoutText, type EllipsizeMode, type TextMetrics } from "./textLayout";

const title =
  "Selected Card 2 · " +
  "A feature-length selection with an extended catalog description. ".repeat(3).trim();

/** Widths per character, counting every call the layout makes to the font. */
function counted(cache = new ParagraphLayoutCache(), lineHeight = 40) {
  const calls: string[] = [];
  const metrics: PreparedTextMetrics = {
    lineHeight,
    paragraphs: cache,
    width(text) {
      calls.push(text);
      return [...text].reduce((sum, char) => sum + 7 + ((char.charCodeAt(0) * 7) % 11), 0);
    },
  };
  return { metrics, calls, cache };
}

const oneLine = "A title that is longer than a short line but still fits on one";

describe("paragraph layout cache", () => {
  it("serves a repeated layout without touching the font and equals a fresh layout", () => {
    const { metrics, calls, cache } = counted();
    const first = layoutText(title, {}, metrics, 1050);
    expect(first.lines).toHaveLength(3);
    const reads = calls.length;
    expect(reads).toBeGreaterThan(0);
    const second = layoutText(title, {}, metrics, 1050);
    expect(second).toBe(first);
    expect(calls).toHaveLength(reads);
    expect(cache.size).toBe(1);
    const uncached = layoutText(title, {}, { ...metrics, paragraphs: undefined }, 1050);
    expect(second).toEqual(uncached);
    expect(Object.isFrozen(second.lines)).toBe(true);
  });

  it.each([
    ["a text that wraps", title],
    ["a text on one line stored on its second layout", oneLine],
  ])("misses when any input that can change the layout changes: %s", (_name, baseText) => {
    const base = {
      text: baseText,
      style: {} as LayoutStyle,
      width: 1050 as number,
      lines: 0,
      mode: "tail" as EllipsizeMode,
      lineHeight: 40,
    };
    const variants: [string, Partial<typeof base>][] = [
      ["text", { text: baseText + "!" }],
      ["text case", { text: baseText.toLowerCase() }],
      ["width", { width: 1049 }],
      ["width by one float step", { width: 1050.0000000000002 }],
      ["numberOfLines", { lines: 2 }],
      ["ellipsizeMode", { lines: 2, mode: "clip" }],
      ["letterSpacing", { style: { letterSpacing: 1 } }],
      ["textTransform", { style: { textTransform: "uppercase" } }],
      ["capitalize", { style: { textTransform: "capitalize" } }],
      ["style lineHeight", { style: { lineHeight: 33 } }],
      ["font line height", { lineHeight: 41 }],
    ];
    for (const [name, change] of variants) {
      const cache = new ParagraphLayoutCache();
      const run = (values: typeof base) => {
        const { metrics, calls } = counted(cache, values.lineHeight);
        const layout = layoutText(
          values.text,
          values.style,
          metrics,
          values.width,
          values.lines,
          values.mode,
        );
        return { layout, reads: calls.length };
      };
      run(base);
      const first = run(base);
      expect(run(base).reads, "same inputs hit: " + name).toBe(0);
      const sizeBefore = cache.size;
      const other = run({ ...base, ...change });
      expect(other.reads, "miss: " + name).toBeGreaterThan(0);
      // A changed text is new, so it is stored when laid out the second time.
      if (change.text !== undefined) run({ ...base, ...change });
      expect(cache.size, "stored: " + name).toBe(sizeBefore + 1);
      expect(other.layout, "result: " + name).not.toBe(first.layout);
    }
  });

  it("keeps lines, width and height of an unbounded width apart from a bounded one", () => {
    const { metrics, cache } = counted();
    const bounded = layoutText(title, {}, metrics, 1050);
    const unbounded = layoutText(title, {}, metrics);
    expect(unbounded.lines).toHaveLength(1);
    expect(bounded.lines).toHaveLength(3);
    expect(cache.size).toBe(2);
  });

  it("distinguishes -0 from 0 because the layout width keeps its sign", () => {
    const { metrics } = counted();
    const lay = (width: number) => {
      layoutText("abc", {}, metrics, width);
      return layoutText("abc", {}, metrics, width);
    };
    const positive = lay(0);
    const negative = lay(-0);
    expect(Object.is(positive.width, 0)).toBe(true);
    expect(Object.is(negative.width, -0)).toBe(true);
    expect(layoutText("abc", {}, metrics, 0)).toBe(positive);
    expect(layoutText("abc", {}, metrics, -0)).toBe(negative);
  });

  it("notes a text on one line the first time and stores it the second, but stores a text that had to be broken at once", () => {
    const { metrics, calls, cache } = counted();
    layoutText(oneLine, {}, metrics, 1050);
    expect(cache.size).toBe(0);
    const second = layoutText(oneLine, {}, metrics, 1050);
    expect(cache.size).toBe(1);
    const reads = calls.length;
    expect(layoutText(oneLine, {}, metrics, 1050)).toBe(second);
    expect(calls).toHaveLength(reads);
    // Another width of a stored text is stored on its first layout.
    layoutText(oneLine, {}, metrics, 40);
    expect(cache.size).toBe(2);
    // Breaking a long title takes many width reads, so it is stored at once.
    layoutText(title, {}, metrics, 1050);
    expect(cache.size).toBe(3);
  });

  it("lays out a short line that fits with one width read and stores nothing", () => {
    const { metrics, calls, cache } = counted();
    for (let time = 1; time <= 3; time++) {
      const layout = layoutText("Row title", { lineHeight: 33 }, metrics, 1050, 1, "middle");
      expect(layout).toEqual({
        text: "Row title",
        lines: ["Row title"],
        width: metrics.width("Row title"),
        height: 33,
      });
    }
    expect(calls).toHaveLength(6);
    expect(cache.size).toBe(0);
    // A short text that does not fit, or has its own line breaks, is laid out in full.
    expect(layoutText("Row title", {}, metrics, 60).lines.length).toBeGreaterThan(1);
    expect(layoutText("Row\ntitle", {}, metrics, 1050).lines).toEqual(["Row", "title"]);
    expect(layoutText("Row\ntitle", {}, metrics, 1050, 1).lines).toEqual(["Row…"]);
  });

  it("stores nothing for texts that are each laid out once", () => {
    const { metrics, cache } = counted();
    for (let row = 0; row < 48; row++)
      layoutText(`Row ${row} title of an image catalog card`, {}, metrics, 600);
    expect(cache.size).toBe(0);
  });

  it("keeps at most the stored capacity, drops texts not used lately and keeps the ones in use", () => {
    const { metrics, cache } = counted(new ParagraphLayoutCache(4));
    const wrapped = (name: string) => `${name} ${name} ${name} ${name} ${name}`;
    const hot = layoutText(wrapped("hot"), {}, metrics, 60);
    const cold = layoutText(wrapped("cold"), {}, metrics, 60);
    for (let index = 0; index < 20; index++) {
      layoutText(wrapped(`new${index}`), {}, metrics, 60);
      expect(cache.size).toBeLessThanOrEqual(4);
      expect(layoutText(wrapped("hot"), {}, metrics, 60)).toBe(hot);
    }
    expect(layoutText(wrapped("cold"), {}, metrics, 60)).not.toBe(cold);
  });

  it("keeps a bounded number of widths for one text", () => {
    const { metrics, cache } = counted();
    for (let width = 100; width < 140; width++) layoutText(title, {}, metrics, width);
    expect(cache.size).toBe(8);
  });

  it("does not hold very long text", () => {
    const { metrics, cache } = counted();
    layoutText("word ".repeat(1000), {}, metrics, 200);
    expect(cache.size).toBe(0);
  });

  it("does not store a layout that was started before the cache was emptied or retired", () => {
    const cache = new ParagraphLayoutCache();
    const { metrics } = counted(cache);
    const clearing: TextMetrics = {
      ...metrics,
      width: (text) => {
        cache.clear();
        return metrics.width(text);
      },
    };
    layoutText(title, {}, clearing, 1050);
    expect(cache.size).toBe(0);
    layoutText(title, {}, metrics, 1050);
    expect(cache.size).toBe(1);
    cache.retire();
    expect(cache.size).toBe(0);
    layoutText(title, {}, metrics, 1050);
    expect(cache.size).toBe(0);
  });

  it("reads each substring once within one layout", () => {
    const { metrics, calls } = counted();
    layoutText(title, { letterSpacing: 0.5 }, { ...metrics, paragraphs: undefined }, 1050);
    expect(new Set(calls).size).toBe(calls.length);
    const fitting = counted();
    layoutText("A short title", {}, fitting.metrics, 1050);
    expect(fitting.calls).toEqual(["A short title"]);
  });
});

describe("font-owned paragraph caches", () => {
  const assets = { Regular: "regular.ttf", Bold: "bold.ttf", Italic: "italic.ttf", Other: "o.ttf" };
  const options = {
    defaultFamily: "Body",
    assets,
    families: {
      Body: { normal: { 400: "Regular", 700: "Bold" }, italic: { 400: "Italic" } },
    },
  };
  function setup(
    engineMetrics = vi.fn(() => ({ lineHeight: 20, width: (text: string) => text.length * 8 })),
  ) {
    const scene = new RecordingSceneGraph();
    const fonts = new FontResources(
      scene,
      { ready: async () => undefined, metrics: engineMetrics },
      options,
    );
    return { fonts, engineMetrics };
  }

  it("gives each font its own cache, so size, weight, style and family never share layouts", async () => {
    const { fonts } = setup();
    try {
      const styles: LayoutStyle[] = [
        { fontSize: 20 },
        { fontSize: 21 },
        { fontSize: 20, fontWeight: "bold" },
        { fontSize: 20, fontStyle: "italic" },
        { fontSize: 20, fontFamily: "Other" },
      ];
      const caches = [];
      for (const style of styles) {
        await fonts.prepare(style);
        caches.push(fonts.metrics(style).paragraphs);
      }
      expect(new Set(caches).size).toBe(styles.length);
      // The same font always reaches the same cache.
      expect(fonts.metrics({ fontSize: 20 }).paragraphs).toBe(caches[0]);
      const lines = layoutText("a b c d e f", {}, fonts.metrics(styles[0]), 40);
      expect(layoutText("a b c d e f", {}, fonts.metrics(styles[0]), 40)).toBe(lines);
      expect(layoutText("a b c d e f", {}, fonts.metrics(styles[1]), 40)).not.toBe(lines);
    } finally {
      fonts.dispose();
    }
  });

  it("still asks the engine on every metrics request so a lost font is noticed", async () => {
    const lost = new Error("Font is not yet loaded");
    const engineMetrics = vi.fn(() => ({
      lineHeight: 20,
      width: (text: string) => text.length * 8,
    }));
    const { fonts } = setup(engineMetrics);
    try {
      await fonts.prepare({ fontSize: 20 });
      const metrics = fonts.metrics({ fontSize: 20 });
      const first = layoutText("a b c d e f", {}, metrics, 40);
      const asked = engineMetrics.mock.calls.length;
      engineMetrics.mockImplementationOnce(() => {
        throw lost;
      });
      expect(() => fonts.metrics({ fontSize: 20 })).toThrow(lost);
      expect(engineMetrics.mock.calls.length).toBe(asked + 1);
      expect(layoutText("a b c d e f", {}, fonts.metrics({ fontSize: 20 }), 40)).toBe(first);
    } finally {
      fonts.dispose();
    }
  });

  it("empties a font's layouts when fonts are invalidated and never reuses them for the replacement", async () => {
    const { fonts } = setup();
    const style = { fontSize: 20 };
    try {
      await fonts.prepare(style);
      const old = fonts.metrics(style);
      const before = layoutText("a b c d e f", {}, old, 40);
      expect(old.paragraphs!.size).toBe(1);
      fonts.invalidatePreparedFonts();
      expect(old.paragraphs!.size).toBe(0);
      expect(() => fonts.metrics(style)).toThrow(/readiness/);
      // Metrics kept from before the loss cannot store layouts after it either.
      await fonts.prepare(style);
      const replacement = fonts.metrics(style);
      expect(replacement.paragraphs).not.toBe(old.paragraphs);
      expect(old.paragraphs!.size).toBe(0);
      const after = layoutText("a b c d e f", {}, replacement, 40);
      expect(after).not.toBe(before);
      expect(after).toEqual(before);
      layoutText("x y z", {}, old, 40);
      expect(old.paragraphs!.size).toBe(0);
    } finally {
      fonts.dispose();
    }
  });

  it("serves new widths after a replaced font measures differently", async () => {
    let scale = 8;
    const { fonts } = setup(
      vi.fn(() => ({ lineHeight: 20, width: (text: string) => text.length * scale })),
    );
    const style = { fontSize: 20 };
    try {
      await fonts.prepare(style);
      expect(layoutText("aaaa bbbb", {}, fonts.metrics(style), 50).lines).toEqual(["aaaa", "bbbb"]);
      scale = 4;
      fonts.invalidatePreparedFonts();
      await fonts.prepare(style);
      expect(layoutText("aaaa bbbb", {}, fonts.metrics(style), 50).lines).toEqual(["aaaa bbbb"]);
    } finally {
      fonts.dispose();
    }
  });

  it("retires a font's cache when the font resources are disposed", async () => {
    const { fonts } = setup();
    await fonts.prepare({ fontSize: 20 });
    const metrics = fonts.metrics({ fontSize: 20 });
    layoutText("a b c d e f", {}, metrics, 40);
    expect(metrics.paragraphs!.size).toBe(1);
    fonts.dispose();
    expect(metrics.paragraphs!.size).toBe(0);
    layoutText("a b c d e f", {}, metrics, 40);
    expect(metrics.paragraphs!.size).toBe(0);
  });
});

it("uses a cached short wrapped title without remeasuring its whole width", () => {
  const { metrics, calls } = counted();
  const text = "A narrow card title";
  const first = layoutText(text, {}, metrics, 60);
  expect(first.lines.length).toBeGreaterThan(1);
  calls.length = 0;
  expect(layoutText(text, {}, metrics, 60)).toBe(first);
  expect(calls).toHaveLength(0);
  const wide = layoutText(text, {}, metrics, 600);
  expect(wide.lines).toEqual([text]);
  expect(calls.length).toBeGreaterThan(0);
});

it("shares a short presented title with the following commit, within its font and constraints", () => {
  const { metrics, calls, cache } = counted();
  const first = layoutText("Watch", {}, metrics, 240, 1, "tail", true);
  expect(layoutText("Watch", {}, metrics, 240, 1)).toBe(first);
  expect(calls).toEqual(["Watch"]);
  expect(cache.size).toBe(0);
  expect(layoutText("Watch", { lineHeight: 18 }, metrics, 240, 1).height).toBe(18);
  expect(layoutText("Watch", { textTransform: "uppercase" }, metrics, 240, 1).text).toBe("WATCH");
  expect(layoutText("Watch", {}, metrics, 40, 1)).not.toBe(first);
  cache.clear();
  expect(layoutText("Watch", {}, metrics, 240, 1)).not.toBe(first);
});

it("does not retain a short presentation when a font retires during measurement", () => {
  const { metrics, cache } = counted();
  const width = vi.fn(() => {
    cache.retire();
    return 32;
  });
  const retired = { ...metrics, width };
  layoutText("Go", {}, retired, 100, 1, "tail", true);
  layoutText("Go", {}, retired, 100, 1, "tail", true);
  expect(cache.presentedLine).toBeUndefined();
  expect(width).toHaveBeenCalledTimes(2);
});
