import { describe, expect, it } from "vitest";
import { layoutText, type TextMetrics } from "./textLayout";

const metrics: TextMetrics = {
  lineHeight: 20,
  width: (text) =>
    Array.from(text).reduce((sum, char) => sum + (char === "i" ? 2 : char === " " ? 4 : 8), 0),
};

describe("P02 text layout consumes supplied font metrics", () => {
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
    expect(layoutText("one two three four", {}, metrics, edge, 2).lines).toEqual([
      "one two",
      "three …",
    ]);
    expect(layoutText("one two\r\n\nthree", {}, metrics, edge)).toMatchObject({
      lines: ["one two", "", "three"],
      height: 60,
    });
    expect(layoutText("one twofold", {}, metrics, edge).lines).toEqual(["one", "twofol", "d"]);
    expect(layoutText("one two\u00A0three", {}, metrics, edge).lines).toEqual([
      "one",
      "two",
      "three",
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
  it("terminates for a viewport narrower than one glyph", () => {
    expect(layoutText("wide", {}, metrics, 1)).toMatchObject({
      width: 0,
      height: 20,
    });
  });
});
