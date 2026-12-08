import type { InlineTextRun } from "./inlineText";
import { degraded } from "../host/degrade";
import { layoutText, usableNumberOfLines, type TextMetricProvider } from "./textLayout";
import {
  breakParagraph,
  graphemeBoundaries,
  largestFitting,
  trimBreakableEnd,
} from "./textSegmentation";
import { RokuHostError } from "../scene/sceneGraph.types";

export interface InlineTextLine {
  readonly runs: readonly InlineTextRun[];
  readonly width: number;
  readonly height: number;
  readonly paintHeight: number;
  readonly y: number;
}

/** Attributed line breaks use whole-run font measurements, retaining kerning
 * inside each styled run. Native styled labels own shaping within each line. */
export function layoutInlineParagraph(
  source: readonly InlineTextRun[],
  provider: TextMetricProvider,
  maximumWidth = Infinity,
  numberOfLines = 0,
) {
  if (source.length > 64)
    throw new RokuHostError("C04_INLINE_RUNS", "Mixed text supports at most 64 runs");
  if (maximumWidth < 0 || Number.isNaN(maximumWidth))
    throw new RokuHostError("C04_TEXT_METRICS", "Mixed text requires a valid width");
  numberOfLines = usableNumberOfLines(numberOfLines);
  if (!source.length) return { lines: [], width: 0, height: 0, truncated: false };
  const runs = source.map((run) => {
    if (
      Number(run.style.letterSpacing ?? 0) ||
      run.style.textShadowColor != null ||
      run.style.textShadowRadius != null
    )
      degraded(
        "C04_INLINE_RASTER",
        "Tracked or shadowed mixed text needs the multi-run raster adapter, which is not installed; its runs are drawn without letter spacing or shadow.",
      );
    const metrics = provider.metrics(run.style);
    return { ...run, text: layoutText(run.text, run.style, metrics).text };
  });
  const metrics = new Map(runs.map((run) => [run.style, provider.metrics(run.style)]));
  const text = runs.map((run) => run.text).join("");
  const surrogatePairs = text.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0;
  if (text.length - surrogatePairs > 32768)
    throw new RokuHostError("C04_INLINE_SIZE", "A mixed paragraph exceeds 32768 code points");
  const fits = (width: number) => Math.fround(width) <= Math.fround(maximumWidth);
  const widthOf = (fragments: readonly InlineTextRun[]) =>
    fragments.reduce((sum, run) => {
      const width = metrics.get(run.style)!.width(run.text);
      if (!Number.isFinite(width) || width < 0)
        throw new RokuHostError("C04_FONT_METRICS", "Mixed text received an invalid font width");
      return sum + width;
    }, 0);
  type Fragment = { text: string; style: InlineTextRun["style"] };
  // Styled pieces of text.slice(start, end); neighbors with one style merge.
  const fragments = (start: number, end: number): Fragment[] => {
    const result: Fragment[] = [];
    let runStart = 0;
    for (const run of runs) {
      const runEnd = runStart + run.text.length;
      const from = Math.max(start, runStart),
        to = Math.min(end, runEnd);
      if (from < to) {
        const piece = run.text.slice(from - runStart, to - runStart);
        const previous = result.at(-1);
        if (previous?.style === run.style) previous.text += piece;
        else result.push({ text: piece, style: run.style });
      }
      if (runEnd >= end) break;
      runStart = runEnd;
    }
    return result;
  };
  const styleAt = (offset: number) => {
    let runStart = 0;
    for (const run of runs) {
      runStart += run.text.length;
      if (offset < runStart) return run.style;
    }
    return runs.at(-1)!.style;
  };
  const raw: Fragment[][] = [];
  const add = (start: number, end: number) => {
    if (raw.length >= 512)
      throw new RokuHostError("C04_INLINE_LINES", "A mixed paragraph exceeds 512 native lines");
    raw.push(fragments(start, end));
  };
  let truncated = false;
  if (maximumWidth === 0) raw.push([]);
  else {
    const finite = Number.isFinite(maximumWidth);
    let last = { start: 0, end: 0, length: 0 };
    for (let start = 0; ;) {
      const newline = text.indexOf("\n", start);
      const end = newline < 0 ? text.length : newline;
      if (numberOfLines && raw.length === numberOfLines) {
        truncated = true;
        break;
      }
      const width = finite ? widthOf(fragments(start, end)) : 0;
      if (fits(width)) {
        add(start, end);
        last = { start, end, length: end - start };
      } else {
        const paragraph = text.slice(start, end);
        // Lines past the 512 limit fail in add; stop measuring one line after it.
        const broken = breakParagraph(
          paragraph,
          (from, to) => widthOf(fragments(start + from, start + to)),
          fits,
          {
            maxLines: (numberOfLines || 513) - raw.length,
            estimate: maximumWidth / width,
          },
        );
        for (const line of broken.lines) add(start + line.start, start + line.end);
        const final = broken.lines.at(-1)!;
        last = { start: start + final.start, end, length: final.end - final.start };
        if (broken.more) {
          truncated = true;
          break;
        }
      }
      if (newline < 0) break;
      start = newline + 1;
    }
    if (truncated) {
      // The last visible line holds the rest of its paragraph, cut at a
      // grapheme boundary before an ellipsis in the last retained style.
      const rest = text.slice(last.start, last.end);
      const boundaries = graphemeBoundaries(rest);
      const visible = (count: number) => {
        const kept = fragments(
          last.start,
          last.start + trimBreakableEnd(rest.slice(0, boundaries[count])).length,
        );
        return [...kept, { text: "…", style: kept.at(-1)?.style ?? styleAt(last.start) }];
      };
      const kept = largestFitting(boundaries.length - 1, last.length, (count) =>
        fits(widthOf(visible(count))),
      );
      raw[raw.length - 1] = visible(kept);
    }
  }
  let y = 0;
  const lines: InlineTextLine[] = raw.map((fragments) => {
    const styles = fragments.length ? fragments.map((run) => run.style) : [runs[0].style];
    const height = Math.max(
      ...styles.map((style) => Number(style.lineHeight ?? metrics.get(style)!.lineHeight)),
    );
    const paintHeight = Math.max(height, ...styles.map((style) => metrics.get(style)!.lineHeight));
    const line = { runs: fragments, width: widthOf(fragments), height, paintHeight, y };
    y += height;
    return line;
  });
  return {
    lines,
    width: Math.min(maximumWidth, Math.max(0, ...lines.map((line) => line.width))),
    height: y,
    truncated,
  };
}
