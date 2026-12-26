import { describe, expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { layoutText, usableTextDimensions, type TextMetrics } from "./textLayout";

const warnings = developmentWarnings();
const metrics: TextMetrics = {
  lineHeight: 20,
  width: (text) =>
    Array.from(text).reduce((sum, char) => sum + (char === "i" ? 2 : char === " " ? 4 : 8), 0),
};

describe("P02 text layout consumes supplied font metrics", () => {
  it("measures the widest line even after more breaks than fit in a function call", () => {
    const breaks = 150_000;
    const text = "i\n".repeat(breaks) + "end";
    const layout = layoutText(text, {}, metrics);
    expect(layout.width).toBe(metrics.width("end"));
    expect(layout.height).toBe((breaks + 1) * metrics.lineHeight);
    expect(layout.text).toBe(text);
    expect(warnings.all()).toEqual([]);
  });

  it.each([
    { lineHeight: -4, height: 0 },
    { lineHeight: NaN, height: 40 },
    { lineHeight: Infinity, height: 40 },
    { lineHeight: Number.MAX_VALUE, height: 40 },
  ])("uses a safe line height for $lineHeight", ({ lineHeight, height }) => {
    for (let pass = 0; pass < 2; pass++)
      expect(layoutText("a\nb", { lineHeight }, metrics).height).toBe(height);
    expect(warnings.count("C04_TEXT_METRICS")).toBe(1);
    expect(() => layoutText("x", {}, { ...metrics, lineHeight: -1 })).toThrow("C04_TEXT_METRICS");
  });

  it("gives zero-size text zero height while keeping explicit line height", () => {
    expect(layoutText("a", { fontSize: 0 }, metrics).height).toBe(0);
    expect(layoutText("a", { fontSize: -1, lineHeight: 18 }, metrics).height).toBe(18);
    expect(warnings.count("C04_FONT_SIZE")).toBe(1);
  });

  it("normalizes numeric text styles before selecting a label or raster", () => {
    const style = Object.freeze({ fontSize: "0", letterSpacing: "0" });
    expect(usableTextDimensions(style)).toEqual({ fontSize: 1, lineHeight: 0, letterSpacing: 0 });
    expect(layoutText("ab", style, metrics).height).toBe(0);
    expect(layoutText("ab", { ...style, lineHeight: "18" }, metrics).height).toBe(18);
    expect(layoutText("ab", { ...style, lineHeight: NaN }, metrics).height).toBe(0);
    expect(warnings.count("C04_FONT_SIZE")).toBe(1);
    expect(warnings.count("C04_LETTER_SPACING")).toBe(1);
    expect(usableTextDimensions({ letterSpacing: "1.5" })).toEqual({ letterSpacing: 1.5 });
    expect(usableTextDimensions({ letterSpacing: Number.MAX_VALUE })).toEqual({ letterSpacing: 0 });
  });

  it("keeps a measured word on one line after Yoga rounds its own natural width to float32", () => {
    const measured: TextMetrics = {
      lineHeight: 21,
      width: (text) => text.length * 8.469189453125,
    };
    const naturalWidth = measured.width("Advanced") + 0.7;
    const frameWidth = Math.fround(naturalWidth);
    expect(frameWidth).toBeLessThan(naturalWidth);
    expect(layoutText("Advanced", { letterSpacing: 0.1 }, measured, frameWidth)).toMatchObject({
      lines: ["Advanced"],
      height: 21,
    });
    expect(layoutText("Advanced", { letterSpacing: 0.1 }, measured, frameWidth, 1).text).toBe(
      "Advanced",
    );
    expect(
      layoutText("Advanced", { letterSpacing: 0.1 }, measured, frameWidth - 1).lines.length,
    ).toBeGreaterThan(1);
  });
  it("measures tracked text with emoji, CJK and Arabic without refusing it", () => {
    for (const text of ["Behind the 🎬 scenes", "映画の予告編", "مرحبا بالعالم", "👨‍👩‍👧 Home"]) {
      const layout = layoutText(text, { letterSpacing: 2 }, metrics, 400);
      expect(layout.lines.join(" ").length).toBeGreaterThan(0);
      expect(layout.width).toBeGreaterThan(0);
      expect(() => layoutText(text, { letterSpacing: 2 }, metrics, 60, 1)).not.toThrow();
    }
  });
  it("uses authored tracking for wrapping and ellipsis", () => {
    expect(layoutText("abc", { letterSpacing: 2 }, metrics).width).toBe(28);
    expect(layoutText("abcd", { letterSpacing: 2 }, metrics, 30, 1).text).toBe("ab…");
  });
  it("wraps at word boundaries using unequal glyph widths", () => {
    const value = layoutText("wide iii next", {}, metrics, 48);
    expect(value.lines).toEqual(["wide iii", "next"]);
    expect(metrics.width(value.lines[0])).toBe(36);
  });
  it("keeps a complete fitting word when the next character is a breakable space", () => {
    const edge = metrics.width("one two");
    const phrase = "one two three";
    expect(layoutText(phrase, {}, metrics, edge - 0.25)).toMatchObject({
      lines: ["one", "two", "three"],
      height: 60,
    });
    for (const width of [edge, edge + 0.25]) {
      const calls: string[] = [];
      const value = layoutText(
        phrase,
        {},
        {
          lineHeight: metrics.lineHeight,
          width(text) {
            calls.push(text);
            return metrics.width(text);
          },
        },
        width,
      );
      expect(value).toMatchObject({ lines: ["one two", "three"], width: edge, height: 40 });
      expect(calls.length).toBeLessThanOrEqual(10);
    }
  });
  it("preserves explicit breaks, line limits and nonbreakable word continuations at the edge", () => {
    const edge = metrics.width("one two");
    expect(layoutText("one two three", {}, metrics, edge, 1).lines).toEqual(["one tw…"]);
    expect(layoutText("one two three", {}, metrics, edge, 2).lines).toEqual(["one two", "three"]);
    // The last line holds the rest of the text, cut to fit before the ellipsis.
    expect(layoutText("one two three four", {}, metrics, edge, 2).lines).toEqual([
      "one two",
      "three…",
    ]);
    expect(layoutText("one two\r\n\nthree", {}, metrics, edge)).toMatchObject({
      lines: ["one two", "", "three"],
      height: 60,
    });
    expect(layoutText("one twofold", {}, metrics, edge).lines).toEqual(["one", "twofol", "d"]);
    // A no-break space binds "two three" into one word, which is wider than
    // the line and so breaks between graphemes.
    expect(layoutText("one two\u00A0three", {}, metrics, edge).lines).toEqual([
      "one",
      "two\u00A0th",
      "ree",
    ]);
    expect(layoutText("one two\tthree", {}, metrics, edge).lines).toEqual(["one two", "three"]);
  });
  it("preserves newlines and uses an explicitly authored line height", () => {
    expect(layoutText("first\n\nlast", { lineHeight: 24 }, metrics)).toMatchObject({
      lines: ["first", "", "last"],
      height: 72,
    });
  });
  it("ellipsizes one-line text at a code-point boundary", () => {
    const value = layoutText("abcd😀", {}, metrics, 32, 1);
    expect(value.text).toBe("abc…");
    expect(value.width).toBeLessThanOrEqual(32);
  });
  it("keeps surrogate pairs intact across a word break and a narrow wrap", () => {
    expect(layoutText("🏔️ na😀 😀é", {}, metrics, 28).lines).toEqual(["🏔️", "na😀", "😀é"]);
    expect(layoutText("😀😀😀", {}, metrics, 8).lines).toEqual(["😀", "😀", "😀"]);
  });
  it("bounds line count and exposes an omitted continuation", () => {
    const value = layoutText("one two three four five", {}, metrics, 40, 2);
    expect(value.lines).toHaveLength(2);
    expect(value.lines[1]).toContain("…");
    expect(value.width).toBeLessThanOrEqual(40);
  });
  it("places one overflowing grapheme per line in a viewport narrower than one glyph", () => {
    expect(layoutText("wide", {}, metrics, 1)).toMatchObject({
      lines: ["w", "i", "d", "e"],
      width: 1,
      height: 80,
    });
    expect(layoutText("wide\n", {}, metrics, 0)).toMatchObject({ lines: ["", ""], width: 0 });
  });
});

// One unit per code point, so a grapheme made of several code points is wider.
const units: TextMetrics = { lineHeight: 10, width: (text) => Array.from(text).length };
const counting = (base: TextMetrics) => {
  const record = { calls: 0, characters: 0 };
  const metrics: TextMetrics = {
    lineHeight: base.lineHeight,
    width(text) {
      record.calls++;
      record.characters += text.length;
      return base.width(text);
    },
  };
  return { metrics, record };
};

describe("text layout follows React Native line breaking and truncation", () => {
  it("never breaks at no-break spaces or word joiners", () => {
    for (const glue of ["\u00A0", "\u2007", "\u202F", "\u2060", "\uFEFF"])
      expect(layoutText(`aaaa 10${glue}km`, {}, units, 9).lines).toEqual(["aaaa", `10${glue}km`]);
    expect(layoutText("aaaa 10 km", {}, units, 9).lines).toEqual(["aaaa 10", "km"]);
  });

  it("keeps grapheme clusters whole when wrapping and truncating", () => {
    expect(layoutText("ab👨‍👩‍👧c", {}, units, 5, 1).text).toBe("ab…");
    expect(layoutText("ab🇺🇸c", {}, units, 4, 1).text).toBe("ab…");
    expect(layoutText("xe\u0301", {}, units, 2).lines).toEqual(["x", "e\u0301"]);
    expect(layoutText("👍🏽👍🏽", {}, units, 3).lines).toEqual(["👍🏽", "👍🏽"]);
    expect(layoutText("cafe\u0301 au lait", {}, units, 5, 1).text).toBe("caf…");
    expect(layoutText("cafe\u0301 au lait", {}, units, 6, 1).text).toBe("cafe\u0301…");
  });

  it("puts at least one grapheme on each line and continues", () => {
    const wide: TextMetrics = {
      lineHeight: 10,
      width: (text) => Array.from(text).reduce((sum, char) => sum + (char === "W" ? 4 : 1), 0),
    };
    expect(layoutText("Wii", {}, wide, 3)).toMatchObject({ lines: ["W", "ii"], width: 3 });
    expect(layoutText("Wii", {}, wide, 4).lines).toEqual(["W", "ii"]);
    expect(layoutText("Wii", {}, wide, 5).lines).toEqual(["Wi", "i"]);
    expect(layoutText("Wii", {}, wide, 6).lines).toEqual(["Wii"]);
    expect(layoutText("Wii", {}, wide, 3, 1).text).toBe("…");
  });

  it("fills the last visible line with the remaining text before the ellipsis", () => {
    expect(layoutText("one two three four", {}, units, 9, 2).lines).toEqual([
      "one two",
      "three fo…",
    ]);
    expect(layoutText("one two\nthree", {}, units, 20, 1).lines).toEqual(["one two…"]);
    expect(layoutText("one two\n\nthree", {}, units, 20, 2).lines).toEqual(["one two", "…"]);
  });

  it("truncates flags at their boundary just below, at and above the exact width", () => {
    expect(layoutText("🇨🇦XY", {}, units, 2, 1).text).toBe("…");
    expect(layoutText("🇨🇦XY", {}, units, 2.9, 1).text).toBe("…");
    expect(layoutText("🇨🇦XY", {}, units, 3, 1).text).toBe("🇨🇦…");
    expect(layoutText("🇨🇦XY", {}, units, 4, 1).text).toBe("🇨🇦XY");
  });

  it("warns about a multiline mode fallback only when the text is cut", () => {
    for (const mode of ["head", "middle"] as const) {
      expect(layoutText("abc", {}, units, 3, 2, mode).text).toBe("abc");
      expect(layoutText("abcde", {}, units, 3, 1, mode).text).toContain("…");
    }
    expect(warnings.all()).toEqual([]);
    for (const mode of ["head", "middle"] as const)
      expect(layoutText("abcdefgh", {}, units, 3, 2, mode).text).toBe("abc\nde…");
    expect(warnings.count("C04_TEXT_ELLIPSIS")).toBe(1);
  });

  it("supports head, middle and clip truncation for single-line text", () => {
    const text = "one two three four";
    expect(layoutText(text, {}, units, 9, 1, "tail").text).toBe("one two…");
    expect(layoutText(text, {}, units, 9, 1, "head").text).toBe("…ree four");
    expect(layoutText(text, {}, units, 9, 1, "middle").text).toBe("one…four");
    expect(layoutText(text, {}, units, 9, 1, "clip").text).toBe("one two t");
    expect(layoutText("ab👨‍👩‍👧", {}, units, 6, 1, "head").text).toBe("…👨‍👩‍👧");
    expect(layoutText("ab👨‍👩‍👧", {}, units, 5, 1, "head").text).toBe("…");
    expect(layoutText("one\ntwo", {}, units, 5, 1, "head").text).toBe("…two");
    expect(layoutText("short", {}, units, 9, 1, "middle").text).toBe("short");
    // Multi-line head and middle truncation falls back to tail, like React Native on Android.
    for (const mode of ["head", "middle"] as const)
      expect(layoutText(text, {}, units, 9, 2, mode).lines).toEqual(["one two", "three fo…"]);
    expect(layoutText(text, {}, units, 9, 2, "clip").lines).toEqual(["one two", "three fou"]);
    // An unknown mode cuts the text with "tail".
    expect(layoutText(text, {}, units, 9, 1, "start" as unknown as "tail").lines).toEqual(
      layoutText(text, {}, units, 9, 1, "tail").lines,
    );
  });

  it("shares hyphen and ideograph break opportunities with nested text", () => {
    expect(layoutText("ab-cdef", {}, units, 4).lines).toEqual(["ab-", "cdef"]);
    expect(layoutText("well-known", {}, units, 7).lines).toEqual(["well-", "known"]);
    expect(layoutText("a -bc", {}, units, 3).lines).toEqual(["a", "-bc"]);
    expect(layoutText("10-20", {}, units, 4).lines).toEqual(["10-2", "0"]);
    expect(layoutText("ab 日本語", {}, units, 4).lines).toEqual(["ab 日", "本語"]);
  });

  it("measures text proportional to line length for a long paragraph", () => {
    const words = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor ";
    const paragraph = words.repeat(Math.ceil(2400 / words.length)).slice(0, 2400);
    const { metrics, record } = counting(units);
    const value = layoutText(paragraph, {}, metrics, 40);
    expect(value.lines.length).toBeGreaterThan(60);
    expect(value.lines.every((line) => line.length <= 40)).toBe(true);
    // One full-paragraph probe plus a few probes of about one line each.
    expect(record.calls).toBeLessThan(value.lines.length * 4);
    expect(record.characters).toBeLessThan(paragraph.length * 5);

    const word = "x".repeat(2400);
    const long = counting(units);
    expect(layoutText(word, {}, long.metrics, 40).lines).toHaveLength(60);
    expect(long.record.calls).toBeLessThan(60 * 4);
    expect(long.record.characters).toBeLessThan(word.length * 5);

    const truncated = counting(units);
    expect(layoutText(paragraph, {}, truncated.metrics, 40, 2).lines[1]).toMatch(/…$/u);
    expect(truncated.record.characters).toBeLessThan(paragraph.length * 2);
  });
});

it("measures text with an explicit zero line height", () => {
  expect(layoutText("first\nsecond", { lineHeight: 0 }, metrics, 200)).toMatchObject({
    lines: ["first", "second"],
    height: 0,
  });
});
