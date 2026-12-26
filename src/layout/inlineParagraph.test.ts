import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { layoutInlineParagraph } from "./inlineParagraph";
import type { LayoutStyle } from "./flexLayout";
import { layoutText } from "./textLayout";

const warnings = developmentWarnings();
const provider = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (text: string) => Array.from(text).length * 10 }),
};
const values = (layout: ReturnType<typeof layoutInlineParagraph>) =>
  layout.lines.map((line) => line.runs.map((run) => run.text).join(""));

it("breaks words across style boundaries and handles newlines, long words and hyphens", () => {
  const normal = {},
    red = { color: "red" };
  expect(
    values(
      layoutInlineParagraph(
        [
          { text: "one tw", style: normal },
          { text: "o three", style: red },
        ],
        provider,
        50,
      ),
    ),
  ).toEqual(["one", "two", "three"]);
  expect(
    values(layoutInlineParagraph([{ text: "ab-cdef\n\nxyz", style: normal }], provider, 40)),
  ).toEqual(["ab-", "cdef", "", "xyz"]);
  expect(values(layoutInlineParagraph([{ text: "A😀BC", style: normal }], provider, 20))).toEqual([
    "A😀",
    "BC",
  ]);
  expect(values(layoutInlineParagraph([{ text: "X", style: normal }], provider, 1))).toEqual(["X"]);
  expect(values(layoutInlineParagraph([{ text: "X", style: normal }], provider, 0))).toEqual([""]);
  expect(layoutInlineParagraph([], provider, 100)).toMatchObject({
    lines: [],
    width: 0,
    height: 0,
  });
});

it("measures mixed lines with the same safe font and line heights as plain text", () => {
  const result = layoutInlineParagraph(
    [
      { text: "a\n", style: { lineHeight: -2 } },
      { text: "b", style: { fontSize: 0 } },
    ],
    provider,
  );
  expect(result.lines.map((line) => line.height)).toEqual([0, 0]);
  expect(result.lines[1].runs[0].style.fontSize).toBe(1);
  expect(warnings.count("C04_FONT_SIZE")).toBe(1);
  expect(warnings.count("C04_TEXT_METRICS")).toBe(1);
});

it("uses the newline style for blank lines and the trailing line", () => {
  const result = layoutInlineParagraph(
    [
      { text: "a\n", style: { lineHeight: 12 } },
      { text: "\n", style: { lineHeight: 32 } },
      { text: "b\n", style: { lineHeight: 18 } },
      { text: "", style: { lineHeight: 100 } },
    ],
    provider,
  );
  expect(values(result)).toEqual(["a", "", "b", ""]);
  expect(result.lines.map((line) => line.height)).toEqual([12, 32, 18, 18]);
  expect(result.lines.map((line) => line.paintHeight)).toEqual([20, 32, 20, 20]);
  expect(result.lines.map((line) => line.y)).toEqual([0, 12, 44, 62]);
  expect(result.height).toBe(80);
});

it("retains whole-run kerning and accepts its own float32 natural width", () => {
  const font = {
    prepare() {},
    metrics: () => ({
      lineHeight: 20,
      width: (text: string) => (text === "AV" ? 17.0000001 : text.length * 10),
    }),
  };
  const result = layoutInlineParagraph([{ text: "AV", style: {} }], font, Math.fround(17.0000001));
  expect(values(result)).toEqual(["AV"]);
  expect(result.height).toBe(20);
});

it("transforms each styled run and keeps the ellipsis in the final retained style", () => {
  const style = { textTransform: "uppercase", color: "red" } satisfies LayoutStyle;
  const result = layoutInlineParagraph([{ text: "aa bb cc", style }], provider, 25, 2);
  expect(values(result)).toEqual(["AA", "B…"]);
  expect(result.lines[1].runs.at(-1)?.style).toBe(style);
  expect(result).toMatchObject({ truncated: true, height: 40 });
  expect(values(layoutInlineParagraph([{ text: "abcdef", style }], provider, 25, 1))).toEqual([
    "A…",
  ]);
});

it("refuses invalid width but handles fractional line counts and tracking", () => {
  expect(() => layoutInlineParagraph([{ text: "x", style: {} }], provider, -1)).toThrow(
    "C04_TEXT_METRICS",
  );
  // A fractional line count rounds down, and tracking is drawn without spacing.
  expect(() => layoutInlineParagraph([{ text: "x", style: {} }], provider, 10, 1.5)).not.toThrow();
  expect(() =>
    layoutInlineParagraph([{ text: "x", style: { letterSpacing: 1 } }], provider, 10),
  ).not.toThrow();
});

it("removes nonfinite spacing before selecting the mixed text renderer", () => {
  const style = Object.freeze({ letterSpacing: Infinity });
  const result = layoutInlineParagraph([{ text: "abc", style }], provider);
  expect(result.width).toBe(30);
  expect(result.lines[0].runs[0].style.letterSpacing).toBe(0);
  expect(warnings.count("C04_LETTER_SPACING")).toBe(1);
  expect(warnings.count("C04_INLINE_RASTER")).toBe(0);
});

it("keeps all the text in the last available style without changing the input", () => {
  const runs = Array.from({ length: 70 }, (_, index) => ({
    text: String(index),
    style: { color: index },
  }));
  const exact = layoutInlineParagraph(runs.slice(0, 64), provider);
  expect(exact.lines[0].runs).toHaveLength(64);
  expect(warnings.all()).toEqual([]);
  for (let pass = 0; pass < 2; pass++) {
    const result = layoutInlineParagraph(runs, provider);
    expect(result.lines[0].runs).toHaveLength(64);
    expect(result.lines[0].runs[63]).toEqual({ style: runs[63].style, text: "63646566676869" });
    expect(result.truncated).toBe(false);
  }
  expect(runs[63].text).toBe("63");
  expect(warnings.count("C04_INLINE_RUNS")).toBe(1);
});

it.each([
  { kind: "explicit", text: "x\n".repeat(513) },
  { kind: "wrapped", text: "x".repeat(513) },
])("bounds $kind lines", ({ text }) => {
  const source = [{ text, style: {} }];
  const explicit = layoutInlineParagraph(source, provider, 10, 2);
  expect(explicit.lines).toHaveLength(2);
  expect(warnings.count("C04_INLINE_LINES")).toBe(0);
  for (const count of [0, 1024]) {
    const result = layoutInlineParagraph(source, provider, 10, count);
    expect(result.lines).toHaveLength(512);
    expect(result).toMatchObject({ truncated: true, height: 10240 });
    expect(values(result).at(-1)).toBe("x");
  }
  expect(warnings.count("C04_INLINE_LINES")).toBe(1);
});

it("trims at a whole grapheme within 32,768 code points, including across styled runs", () => {
  const prefix = "x".repeat(32767);
  const source = [{ text: prefix, style: {} }];
  const render = (text: string) =>
    layoutInlineParagraph([...source, { text, style: {} }], provider);
  expect(render("😀").truncated).toBe(false);
  expect(warnings.all()).toEqual([]);
  expect(values(render("😀a"))).toEqual([prefix + "😀"]);
  expect(values(render("e\u0301"))).toEqual([prefix]);
  expect(render("yz").truncated).toBe(true);
  expect(warnings.count("C04_INLINE_SIZE")).toBe(1);
});

it("folds a CRLF split across styles before measuring how many lines fit", () => {
  const source = [
    { text: "ab\r", style: {} },
    { text: "", style: {} },
    { text: "\ncd", style: { color: "red" } },
  ];
  const result = layoutInlineParagraph(source, provider, 20, 2);
  expect(values(result)).toEqual(["ab", "cd"]);
  expect(result.truncated).toBe(false);
  expect(result.lines[1].runs[0].style).toBe(source[2].style);
  expect(source[0].text).toBe("ab\r");
  expect(warnings.all()).toEqual([]);
});

it("checks the size budget again after uppercase expands the preceding run", () => {
  const result = layoutInlineParagraph(
    [
      { text: "ß".repeat(16383) + "a", style: { textTransform: "uppercase" } },
      { text: "e\u0301", style: {} },
    ],
    provider,
  );
  expect(values(result)).toEqual(["SS".repeat(16383) + "A"]);
  expect(result.truncated).toBe(true);
  expect(warnings.count("C04_INLINE_SIZE")).toBe(1);
});

it("keeps the native line and size budgets together on a long wrapped paragraph", () => {
  const result = layoutInlineParagraph([{ text: "x".repeat(32769), style: {} }], provider, 100);
  expect(result.lines).toHaveLength(512);
  expect(result.truncated).toBe(true);
  expect(warnings.count("C04_INLINE_LINES")).toBe(1);
  expect(warnings.count("C04_INLINE_SIZE")).toBe(1);
});

it("wraps exactly like plain text once a nested run is added", () => {
  const plain = { lineHeight: 20, width: (text: string) => Array.from(text).length * 10 };
  const red = { color: "red" };
  for (const [text, width, lines] of [
    ["aaaa 10\u00A0km", 90, 0],
    ["well-known words", 70, 0],
    ["one two three four", 90, 2],
    ["xe\u0301 y", 20, 0],
    ["ab 日本語", 40, 0],
    ["Wii", 5, 0],
  ] as const) {
    const split = Math.floor(text.length / 2);
    const nested = layoutInlineParagraph(
      [
        { text: text.slice(0, split), style: {} },
        { text: text.slice(split), style: red },
      ],
      provider,
      width,
      lines,
    );
    expect(values(nested)).toEqual(layoutText(text, {}, plain, width, lines).lines);
  }
});

it("keeps graphemes whole in a truncated nested line and bounds measured text", () => {
  const style = { color: "red" };
  expect(values(layoutInlineParagraph([{ text: "ab👨‍👩‍👧c", style }], provider, 50, 1))).toEqual([
    "ab…",
  ]);
  expect(
    values(layoutInlineParagraph([{ text: "cafe\u0301 au lait", style }], provider, 50, 1)),
  ).toEqual(["caf…"]);
  let characters = 0;
  const counting = {
    prepare() {},
    metrics: () => ({
      lineHeight: 20,
      width(text: string) {
        characters += text.length;
        return text.length * 10;
      },
    }),
  };
  const words = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor ";
  const paragraph = words.repeat(Math.ceil(2400 / words.length)).slice(0, 2400);
  const result = layoutInlineParagraph(
    [
      { text: paragraph.slice(0, 1200), style: {} },
      { text: paragraph.slice(1200), style },
    ],
    counting,
    400,
  );
  expect(result.lines.length).toBeGreaterThan(60);
  expect(characters).toBeLessThan(paragraph.length * 6);
});
