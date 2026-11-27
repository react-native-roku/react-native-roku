import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { FontResources } from "./FontResources";
import type { LayoutStyle } from "./flexLayout";
import { ParagraphLayoutCache } from "./paragraphCache";
import { layoutText, type EllipsizeMode, type TextMetrics } from "./textLayout";

const title =
  "Selected Card 2 · " +
  "A feature-length selection with an extended catalog description. ".repeat(3).trim();

/** Widths per character, counting every call the layout makes to the font. */
function counted(cache = new ParagraphLayoutCache(), lineHeight = 40) {
  const calls: string[] = [];
  const metrics: TextMetrics = {
    lineHeight,
    paragraphs: cache,
    width(text) {
      calls.push(text);
      return [...text].reduce((sum, char) => sum + 7 + ((char.charCodeAt(0) * 7) % 11), 0);
    },
  };
  return { metrics, calls, cache };
}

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

  it("misses when any input that can change the layout changes", () => {
    const base = {
      text: title,
      style: {} as LayoutStyle,
      width: 1050 as number,
      lines: 0,
      mode: "tail" as EllipsizeMode,
      lineHeight: 40,
    };
    const variants: [string, Partial<typeof base>][] = [
      ["text", { text: title + "!" }],
      ["text case", { text: title.toLowerCase() }],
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
      const first = run(base);
      expect(run(base).reads, "same inputs hit: " + name).toBe(0);
      const sizeBefore = cache.size;
      const other = run({ ...base, ...change });
      expect(other.reads, "miss: " + name).toBeGreaterThan(0);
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
    const positive = layoutText("abc", {}, metrics, 0);
    const negative = layoutText("abc", {}, metrics, -0);
    expect(Object.is(positive.width, 0)).toBe(true);
    expect(Object.is(negative.width, -0)).toBe(true);
    expect(layoutText("abc", {}, metrics, 0)).toBe(positive);
  });

  it("never stores a layout that failed validation", () => {
    const { metrics, cache } = counted();
    const invalid: [LayoutStyle, number, EllipsizeMode][] = [
      [{ letterSpacing: NaN }, 0, "tail"],
      [{ textTransform: "wobble" as never }, 0, "tail"],
      [{}, 1.5, "tail"],
      [{}, 0, "wobble" as never],
    ];
    for (const [style, lines, mode] of invalid) {
      expect(() => layoutText("abc", style, metrics, 100, lines, mode)).toThrow();
      expect(() => layoutText("abc", style, metrics, 100, lines, mode)).toThrow();
    }
    expect(() => layoutText(5 as never, {}, metrics, 100)).toThrow();
    layoutText("5", {}, metrics, 100);
    expect(() => layoutText(5 as never, {}, metrics, 100)).toThrow();
    expect(cache.size).toBe(1);
  });

  it("drops the least recently used layout when full and refreshes a hit", () => {
    const { metrics, cache } = counted(new ParagraphLayoutCache(3));
    const [a, b, c] = ["a a", "b b", "c c"].map((text) => layoutText(text, {}, metrics, 5));
    expect(layoutText("a a", {}, metrics, 5)).toBe(a);
    layoutText("d d", {}, metrics, 5);
    expect(cache.size).toBe(3);
    expect(layoutText("a a", {}, metrics, 5)).toBe(a);
    expect(layoutText("c c", {}, metrics, 5)).toBe(c);
    expect(layoutText("b b", {}, metrics, 5)).not.toBe(b);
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
