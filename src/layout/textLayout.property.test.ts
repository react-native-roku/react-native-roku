import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { layoutInlineParagraph } from "./inlineParagraph";
import { layoutText, type TextMetrics } from "./textLayout";
import { isBreakableSpace, splitGraphemes } from "./textSegmentation";

// Node's ICU segmenter is a test oracle only; the Roku runtime has no Intl.Segmenter.
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
const icuBoundaries = (text: string) =>
  new Set([...Array.from(segmenter.segment(text), (part) => part.index), text.length]);

const cp = (...points: number[]) => String.fromCodePoint(...points);
// Whole graphemes plus loose marks, joiners and indicators that combine with
// their neighbors once concatenated.
const tokens = [
  "a",
  "b",
  "W",
  "i",
  "1",
  " ",
  " ",
  "\t",
  "\n",
  cp(0xa0),
  cp(0x202f),
  cp(0x2060),
  "-",
  cp(0x2010),
  "e" + cp(0x301),
  cp(0x301),
  cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467),
  cp(0x1f1fa, 0x1f1f8),
  cp(0x1f1e8, 0x1f1e6),
  cp(0x1f1eb),
  cp(0x1f44d, 0x1f3fd),
  cp(0x1f3fd),
  cp(0x2764, 0xfe0f),
  cp(0x65e5),
  cp(0x672c),
  cp(0x8a9e),
  cp(0x3002),
];
const textArbitrary = fc
  .array(fc.constantFrom(...tokens), { maxLength: 40 })
  .map((parts) => parts.join(""));
// Additive synthetic advances by code point, including zero-width ones.
const metricsArbitrary = fc
  .array(fc.integer({ min: 0, max: 12 }), { minLength: 16, maxLength: 16 })
  .map((table): TextMetrics => ({
    lineHeight: 10,
    width: (text) =>
      Array.from(text).reduce((sum, char) => sum + table[char.codePointAt(0)! % 16], 0),
  }));
const widthArbitrary = fc.integer({ min: 1, max: 80 });
const runs = { numRuns: 300 };

const isSpace = (char: string) => char.length === 1 && isBreakableSpace(char.charCodeAt(0));
const graphemeCount = (text: string) => splitGraphemes(text).length;

/** Offsets of each line inside one paragraph, or undefined when the lines do
 * not reproduce it up to breakable spaces at line edges. */
function lineOffsets(paragraph: string, lines: readonly string[]) {
  const offsets: [number, number][] = [];
  const boundaries = icuBoundaries(paragraph);
  // A space carrying a combining mark is a visible cluster, not a break.
  const spaceAt = (position: number) =>
    isSpace(paragraph[position]) && boundaries.has(position + 1);
  let position = 0;
  for (const [index, line] of lines.entries()) {
    if (index) while (position < paragraph.length && spaceAt(position)) position++;
    if (!paragraph.startsWith(line, position)) return undefined;
    offsets.push([position, position + line.length]);
    position += line.length;
  }
  while (position < paragraph.length && spaceAt(position)) position++;
  return position === paragraph.length ? offsets : undefined;
}

describe("text layout properties", () => {
  it("segments graphemes like ICU for the tested alphabet", () => {
    fc.assert(
      fc.property(textArbitrary, (text) => {
        const ours = splitGraphemes(text);
        expect(ours.join("")).toBe(text);
        expect(ours).toEqual(Array.from(segmenter.segment(text), (part) => part.segment));
      }),
      runs,
    );
  });

  it("fits every line, keeps graphemes whole and reproduces the input", () => {
    fc.assert(
      fc.property(textArbitrary, metricsArbitrary, widthArbitrary, (text, metrics, width) => {
        const layout = layoutText(text, {}, metrics, width);
        for (const line of layout.lines)
          expect(metrics.width(line) <= width || graphemeCount(line) === 1).toBe(true);
        // Paragraphs lay out independently.
        const paragraphs = text.split("\n");
        const perParagraph = paragraphs.map((paragraph) =>
          layoutText(paragraph, {}, metrics, width),
        );
        expect(layout.lines).toEqual(perParagraph.flatMap((value) => value.lines));
        for (const [index, paragraph] of paragraphs.entries()) {
          const lines = perParagraph[index].lines;
          const offsets = lineOffsets(paragraph, lines);
          expect(offsets).toBeDefined();
          const boundaries = icuBoundaries(paragraph);
          for (const [start, end] of offsets!) {
            expect(boundaries.has(start) && boundaries.has(end)).toBe(true);
          }
          // Only a paragraph that fits whole keeps spaces at its end.
          if (lines.length > 1)
            for (const line of lines) expect(isSpace(line.at(-1) ?? "x")).toBe(false);
        }
      }),
      runs,
    );
  });

  it("limits lines and ends with an ellipsis exactly when text was cut", () => {
    fc.assert(
      fc.property(
        textArbitrary,
        metricsArbitrary,
        widthArbitrary,
        fc.integer({ min: 1, max: 4 }),
        (text, metrics, width, numberOfLines) => {
          const full = layoutText(text, {}, metrics, width).lines;
          const limited = layoutText(text, {}, metrics, width, numberOfLines).lines;
          const cut = full.length > numberOfLines;
          expect(limited.length).toBe(Math.min(full.length, numberOfLines));
          expect(limited.slice(0, -1)).toEqual(full.slice(0, limited.length - 1));
          expect(limited.at(-1)!.endsWith("…")).toBe(cut);
          if (!cut) expect(limited).toEqual(full);
          for (const line of limited)
            expect(metrics.width(line) <= width || graphemeCount(line) === 1).toBe(true);
          const clipped = layoutText(text, {}, metrics, width, numberOfLines, "clip").lines;
          expect(clipped.slice(0, -1)).toEqual(limited.slice(0, -1));
          expect(clipped.some((line) => line.includes("…"))).toBe(false);
        },
      ),
      runs,
    );
  });

  it("cuts single-line head and middle truncation at grapheme boundaries", () => {
    fc.assert(
      fc.property(
        textArbitrary,
        metricsArbitrary,
        widthArbitrary,
        fc.constantFrom("head" as const, "middle" as const),
        (text, metrics, width, mode) => {
          const whole = text.replaceAll("\n", " ");
          const [line] = layoutText(text, {}, metrics, width, 1, mode).lines;
          if (metrics.width(whole) <= width) {
            expect(line).toBe(whole);
            return;
          }
          expect(metrics.width(line) <= width || line === "…").toBe(true);
          const marker = line.indexOf("…");
          expect(marker).toBeGreaterThanOrEqual(0);
          if (mode === "head") expect(marker).toBe(0);
          const before = line.slice(0, marker),
            after = line.slice(marker + 1);
          expect(whole.startsWith(before) && whole.endsWith(after)).toBe(true);
          const boundaries = icuBoundaries(whole);
          expect(boundaries.has(before.length)).toBe(true);
          expect(boundaries.has(whole.length - after.length)).toBe(true);
        },
      ),
      runs,
    );
  });

  it("wraps nested runs exactly like plain text and is deterministic", () => {
    fc.assert(
      fc.property(
        textArbitrary,
        metricsArbitrary,
        widthArbitrary,
        fc.integer({ min: 0, max: 3 }),
        fc.nat(),
        (text, metrics, width, numberOfLines, split) => {
          // Styled runs split between code points, possibly inside a grapheme.
          const points = Array.from(text);
          const at = points.slice(0, split % (points.length + 1)).join("").length;
          const provider = { prepare() {}, metrics: () => metrics };
          const nested = layoutInlineParagraph(
            [
              { text: text.slice(0, at), style: {} },
              { text: text.slice(at), style: { color: "red" } },
            ],
            provider,
            width,
            numberOfLines,
          );
          const plain = layoutText(text, {}, metrics, width, numberOfLines);
          expect(nested.lines.map((line) => line.runs.map((run) => run.text).join(""))).toEqual(
            plain.lines,
          );
          expect(layoutText(text, {}, metrics, width, numberOfLines)).toEqual(plain);
        },
      ),
      runs,
    );
  });
});
