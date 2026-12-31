import { describe, expect, it } from "vitest";
import {
  breakParagraph,
  graphemeBoundaries,
  largestFitting,
  lineBreakBefore,
  splitGraphemes,
} from "./textSegmentation";

// Node's ICU segmenter is a test oracle only; the Roku runtime has no Intl.Segmenter.
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
const icuGraphemes = (text: string) => Array.from(segmenter.segment(text), (part) => part.segment);

describe("grapheme clusters", () => {
  it.each([
    ["plain ASCII", "abc def"],
    ["CR LF", "a\r\nb\rc\nd"],
    ["combining marks", "cafe\u0301 n\u0303o\u0308"],
    ["ZWJ family", "ab👨‍👩‍👧c"],
    ["flags", "🇺🇸🇨🇦🇫"],
    ["skin tones", "👍🏽👋🏿x"],
    ["variation selectors", "❤️☺︎1️⃣"],
    ["tag sequence flag", "a🏴󠁧󠁢󠁳󠁣󠁴󠁿b"],
    ["mark after a line feed", "a\n\u0301"],
    ["marks after controls and joiners", "\t\u{1F3FD}a\u2060\u0301\uFEFFb"],
    ["space carrying a mark", "a \u{1F3FD}"],
    ["CJK and no-break spaces", "日本\u00A0語 10\u202Fkm"],
    ["spacing marks", "क्षि हिन्दी"],
  ])("matches ICU for %s", (_name, text) => {
    expect(splitGraphemes(text)).toEqual(icuGraphemes(text));
  });

  it("uses UTF-16 offsets and a fast path for text without combining candidates", () => {
    expect(graphemeBoundaries("")).toEqual([0]);
    expect(graphemeBoundaries("ab")).toEqual([0, 1, 2]);
    expect(graphemeBoundaries("a😀")).toEqual([0, 1, 3]);
    expect(graphemeBoundaries("\r\n")).toEqual([0, 2]);
  });
});

describe("line break opportunities", () => {
  const breaks = (text: string) => {
    const boundaries = graphemeBoundaries(text);
    return boundaries
      .slice(1, -1)
      .map((offset, index) => (lineBreakBefore(text, boundaries, index + 1) ? offset : -1))
      .filter((offset) => offset >= 0);
  };

  it("breaks after breakable spaces but never at no-break characters", () => {
    expect(breaks("one two  three")).toEqual([4, 9]);
    expect(breaks("a\tb")).toEqual([2]);
    for (const glue of ["\u00A0", "\u2007", "\u202F", "\u2060", "\uFEFF"])
      expect(breaks(`10${glue}km`)).toEqual([]);
    expect(breaks("a \u2060b")).toEqual([]);
  });

  it("breaks after a hyphen inside a word", () => {
    expect(breaks("well-known")).toEqual([5]);
    expect(breaks("a\u2010b")).toEqual([2]);
    expect(breaks("-5 a -b 1-2 a--b")).toEqual([3, 5, 8, 12, 15]);
  });

  it("breaks between ideographs but not before closing punctuation", () => {
    expect(breaks("日本語。")).toEqual([1, 2]);
    expect(breaks("abc日本")).toEqual([4]);
  });
});

describe("bounded search", () => {
  it("finds the largest fitting count from a guess in few probes", () => {
    for (const answer of [0, 1, 7, 8, 9, 50])
      for (const guess of [1, 8, 20]) {
        const probes: number[] = [];
        const found = largestFitting(50, guess, (k) => {
          probes.push(k);
          return k <= answer;
        });
        expect(found).toBe(answer);
        expect(probes.every((k) => k >= 1 && k <= 50)).toBe(true);
      }
    const probes: number[] = [];
    largestFitting(1000, 40, (k) => (probes.push(k), k <= 40));
    expect(probes).toEqual([40, 41]);
    expect(largestFitting(0, 5, () => true)).toBe(0);
  });

  it.each([" ", "\u3000"])(
    "includes breaks with spaces hanging across the search window (%j)",
    (space) => {
      const text = "a".repeat(31) + space.repeat(9) + "b".repeat(40);
      const measure = (start: number, end: number) => end - start;
      expect(breakParagraph(text, measure, (width) => width <= 31, { maxLines: 2 })).toEqual({
        lines: [
          { start: 0, end: 31 },
          { start: 40, end: 71 },
        ],
        more: true,
      });
      expect(breakParagraph(text, measure, (width) => width <= 80)).toEqual({
        lines: [{ start: 0, end: 80 }],
        more: false,
      });
    },
  );

  it("breaks a paragraph into visible ranges and reports remaining text", () => {
    const text = "one two three four";
    const measure = (start: number, end: number) => end - start;
    expect(breakParagraph(text, measure, (width) => width <= 9).lines).toEqual([
      { start: 0, end: 7 },
      { start: 8, end: 13 },
      { start: 14, end: 18 },
    ]);
    expect(breakParagraph(text, measure, (width) => width <= 9, { maxLines: 2 })).toEqual({
      lines: [
        { start: 0, end: 7 },
        { start: 8, end: 13 },
      ],
      more: true,
    });
    // Leading spaces stay on the first line; a word that cannot follow them moves down.
    expect(breakParagraph("  abcdef", measure, (width) => width <= 4).lines).toEqual([
      { start: 0, end: 0 },
      { start: 2, end: 6 },
      { start: 6, end: 8 },
    ]);
  });
});
