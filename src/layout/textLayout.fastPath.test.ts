import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import type { LayoutStyle } from "./flexLayout";
import { ParagraphLayoutCache } from "./paragraphCache";
import { layoutText, type EllipsizeMode, type TextMetrics } from "./textLayout";
import {
  breakParagraph,
  graphemeBoundaries,
  isLatin1Text,
  latin1Opportunities,
  lineBreakBefore,
  segmentationControl,
  segmentationStats,
} from "./textSegmentation";

afterEach(() => {
  segmentationControl.latin1 = true;
});

const cp = (...points: number[]) => String.fromCodePoint(...points);
// ASCII, Latin-1 (accents, no-break space, soft hyphen, the middle dot, CR)
// and text that must take the full Unicode path.
const asciiTokens = [
  "a",
  "b",
  "W",
  "i",
  "m",
  "1",
  "7",
  " ",
  " ",
  "\t",
  "\n",
  "\r",
  "-",
  "--",
  ".",
  "/",
];
const latin1Tokens = ["é", "ñ", "·", cp(0xa0), cp(0xad), cp(0xff), "\r\n", cp(0x85), cp(0x7f)];
const otherTokens = [
  cp(0x2010),
  cp(0x202f),
  cp(0x2060),
  "e" + cp(0x301),
  cp(0x301),
  cp(0x1f468, 0x200d, 0x1f469),
  cp(0x1f1fa, 0x1f1f8),
  cp(0x65e5),
  cp(0x672c),
  "…",
  cp(0xd83d),
];
const textOf = (tokens: string[]) =>
  fc.array(fc.constantFrom(...tokens), { maxLength: 48 }).map((parts) => parts.join(""));
const asciiText = textOf(asciiTokens);
const latin1Text = textOf([...asciiTokens, ...latin1Tokens]);
const mixedText = textOf([...asciiTokens, ...latin1Tokens, ...otherTokens]);
const anyText = fc.oneof(asciiText, latin1Text, mixedText);
const latin1Units = fc
  .array(fc.integer({ min: 0, max: 255 }), { maxLength: 60 })
  .map((codes) => String.fromCharCode(...codes));

const metricsArbitrary = fc
  .array(fc.integer({ min: 0, max: 12 }), { minLength: 16, maxLength: 16 })
  .map((table): TextMetrics => ({
    lineHeight: 10,
    width: (text) =>
      Array.from(text).reduce((sum, char) => sum + table[char.codePointAt(0)! % 16], 0),
  }));
const modes: EllipsizeMode[] = ["tail", "head", "middle", "clip"];
const runs = { numRuns: 400 };

/** Exact equality, with Object.is on numbers so -0 and NaN are not blurred. */
function expectSame(actual: unknown, expected: unknown, path = "layout") {
  if (typeof expected === "number") {
    expect(Object.is(actual, expected), `${path}: ${String(actual)} vs ${String(expected)}`).toBe(
      true,
    );
  } else if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true);
    expect((actual as unknown[]).length, path).toBe(expected.length);
    expected.forEach((value, index) =>
      expectSame((actual as unknown[])[index], value, path + "[]"),
    );
  } else if (expected && typeof expected === "object") {
    expect(Object.keys(actual as object), path).toEqual(Object.keys(expected));
    for (const [key, value] of Object.entries(expected))
      expectSame((actual as Record<string, unknown>)[key], value, `${path}.${key}`);
  } else expect(actual, path).toBe(expected);
}

function bothWays<T>(compute: () => T): { fast: T; full: T } {
  segmentationControl.latin1 = true;
  const fast = compute();
  segmentationControl.latin1 = false;
  const full = compute();
  segmentationControl.latin1 = true;
  return { fast, full };
}

/** Available widths at, just under and just over the width of some prefix, so
 * lines break exactly at a boundary. */
const nearBoundary = (text: string, metrics: TextMetrics, pick: number, delta: number) => {
  const widths = [...text.matchAll(/[^]/gu)].map((match) =>
    metrics.width(text.slice(0, match.index! + match[0].length)),
  );
  const base = widths.length ? widths[pick % widths.length] : 0;
  return Math.max(0, base + [-1, -1e-7, 0, 1e-7, 1][delta % 5]);
};

describe("Latin-1 break opportunities", () => {
  it("match lineBreakBefore for every Latin-1 text", () => {
    fc.assert(
      fc.property(fc.oneof(latin1Units, latin1Text), (text) => {
        fc.pre(isLatin1Text(text));
        const boundaries = graphemeBoundaries(text);
        // Every code unit is a grapheme here, so offsets are the identity.
        expect(boundaries).toEqual(Array.from({ length: text.length + 1 }, (_, index) => index));
        const expected: number[] = [];
        for (let index = 1; index < text.length; index++)
          if (lineBreakBefore(text, boundaries, index)) expected.push(index);
        expected.push(text.length);
        expect(latin1Opportunities(text)).toEqual(expected);
      }),
      { numRuns: 2000 },
    );
  });

  it("takes the fast path only for Latin-1 text without CR LF", () => {
    expect(isLatin1Text("Selected Card 2 · A feature-length")).toBe(true);
    expect(isLatin1Text("café ñ")).toBe(true);
    expect(isLatin1Text("a\r\nb")).toBe(false);
    expect(isLatin1Text("a\rb\nc")).toBe(true);
    expect(isLatin1Text("日本")).toBe(false);
    expect(isLatin1Text("é")).toBe(false);
    expect(isLatin1Text("…")).toBe(false);
    expect(isLatin1Text("a".repeat(20000))).toBe(false);
  });

  it("is chosen per paragraph and counted", () => {
    const metrics: TextMetrics = { lineHeight: 10, width: (text) => text.length * 10 };
    const before = { ...segmentationStats };
    layoutText("alpha beta gamma delta", {}, metrics, 60);
    expect(segmentationStats.latin1Scans - before.latin1Scans).toBe(1);
    expect(segmentationStats.unicodeScans - before.unicodeScans).toBe(0);
    layoutText("alpha beta gamma 日本語 delta", {}, metrics, 60);
    expect(segmentationStats.unicodeScans - before.unicodeScans).toBe(1);
    segmentationControl.latin1 = false;
    layoutText("alpha beta gamma delta", {}, metrics, 60);
    expect(segmentationStats.unicodeScans - before.unicodeScans).toBe(2);
  });
});

describe("Latin-1 fast path layout", () => {
  it("lays out paragraphs exactly like the full Unicode path", () => {
    fc.assert(
      fc.property(
        anyText,
        metricsArbitrary,
        fc.nat(),
        fc.nat(),
        fc.integer({ min: 0, max: 4 }),
        fc.constantFrom(...modes),
        fc.constantFrom<LayoutStyle>(
          {},
          { letterSpacing: 1.5 },
          { letterSpacing: -0.5, textTransform: "uppercase" },
          { textTransform: "capitalize" },
          { lineHeight: 24 },
        ),
        (text, metrics, pick, delta, numberOfLines, mode, style) => {
          const width = nearBoundary(text, metrics, pick, delta);
          const { fast, full } = bothWays(() =>
            layoutText(text, style, metrics, width, numberOfLines, mode),
          );
          expectSame(fast, full);
          expect(fast).toEqual(full);
        },
      ),
      runs,
    );
  });

  it("returns the same layout from the cache as from a fresh computation, on every visit", () => {
    fc.assert(
      fc.property(
        anyText,
        metricsArbitrary,
        fc.nat(),
        fc.nat(),
        fc.integer({ min: 0, max: 4 }),
        fc.constantFrom(...modes),
        (text, metrics, pick, delta, numberOfLines, mode) => {
          const width = nearBoundary(text, metrics, pick, delta);
          const cached = { ...metrics, paragraphs: new ParagraphLayoutCache() };
          const fresh = layoutText(text, {}, metrics, width, numberOfLines, mode);
          for (let visit = 0; visit < 3; visit++)
            expectSame(layoutText(text, {}, cached, width, numberOfLines, mode), fresh);
        },
      ),
      runs,
    );
  });

  it("agrees for unbounded, zero and ordinary widths", () => {
    fc.assert(
      fc.property(
        anyText,
        metricsArbitrary,
        fc.constantFrom(Infinity, 0, 1, 7, 24, 80),
        fc.integer({ min: 0, max: 3 }),
        fc.constantFrom(...modes),
        (text, metrics, width, numberOfLines, mode) => {
          const { fast, full } = bothWays(() =>
            layoutText(text, {}, metrics, width, numberOfLines, mode),
          );
          expectSame(fast, full);
        },
      ),
      runs,
    );
  });

  it("returns identical paragraph line ranges, including words wider than a line", () => {
    fc.assert(
      fc.property(
        fc.oneof(asciiText, latin1Text, mixedText).map((text) => text.replaceAll(/[\r\n]/g, " ")),
        metricsArbitrary,
        fc.nat(),
        fc.nat(),
        fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined }),
        (text, metrics, pick, delta, maxLines) => {
          const width = nearBoundary(text, metrics, pick, delta);
          const measure = (start: number, end: number) => metrics.width(text.slice(start, end));
          const fits = (value: number) => Math.fround(value) <= Math.fround(width);
          const { fast, full } = bothWays(() =>
            breakParagraph(text, measure, fits, {
              maxLines,
              estimate: width / Math.max(1, metrics.width(text)),
            }),
          );
          expectSame(fast, full);
        },
      ),
      runs,
    );
  });

  it("matches on the benchmark title at the width where it wraps to three lines", () => {
    const text =
      "Selected Card 2 · " +
      "A feature-length selection with an extended catalog description. ".repeat(3).trim();
    const metrics: TextMetrics = {
      lineHeight: 40,
      width: (value) =>
        [...value].reduce((sum, char) => sum + 7 + ((char.charCodeAt(0) * 7) % 11), 0),
    };
    for (const width of [300, 1049.9, 1050, 1050.0000001, 1051])
      for (const lines of [0, 1, 2, 3])
        for (const mode of modes) {
          const { fast, full } = bothWays(() => layoutText(text, {}, metrics, width, lines, mode));
          expectSame(fast, full);
        }
  });
});
