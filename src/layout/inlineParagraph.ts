import type { InlineTextRun } from "./inlineText";
import { degraded } from "../host/degrade";
import {
  layoutText,
  usableNumberOfLines,
  usableTextDimensions,
  type TextMetricProvider,
} from "./textLayout";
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

const maxRuns = 64;
const maxCodePoints = 32768;
const maxLines = 512;

/** Keep enough context past the last code point to avoid cutting a grapheme in two. */
function paragraphPrefix(text: string): string {
  if (text.length <= maxCodePoints) return text;
  let end = 0;
  for (let i = 0; i < maxCodePoints && end < text.length; i++)
    end += text.codePointAt(end)! > 0xffff ? 2 : 1;
  if (end >= text.length) return text;
  const boundaries = graphemeBoundaries(text.slice(0, end + 4));
  while (boundaries.at(-1)! > end) boundaries.pop();
  degraded("C04_INLINE_SIZE", "Showing up to 32,768 code points of mixed text.");
  return text.slice(0, boundaries.at(-1));
}

/** Bound the text sent to the font provider even when the source is a long article. */
function paragraphRuns(source: readonly InlineTextRun[]) {
  if (
    source.length <= maxRuns &&
    source.reduce((sum, run) => sum + run.text.length, 0) <= maxCodePoints
  )
    return { runs: source, truncated: false };
  if (source.length > maxRuns)
    degraded("C04_INLINE_RUNS", "Using the 64th text style for the remaining runs.");
  const runs: { text: string; style: InlineTextRun["style"] }[] = [];
  let remaining = maxCodePoints * 2 + 4;
  for (const run of source) {
    const text = run.text.slice(0, remaining);
    if (runs.length < maxRuns) runs.push({ text, style: run.style });
    else runs[maxRuns - 1].text += text;
    remaining -= text.length;
    if (!remaining) break;
  }
  const whole = runs.map((run) => run.text).join("");
  const prefix = paragraphPrefix(whole);
  if (prefix.length !== whole.length) {
    let keep = prefix.length;
    for (const run of runs) {
      run.text = run.text.slice(0, keep);
      keep -= run.text.length;
    }
  }
  return { runs, truncated: prefix.length !== whole.length };
}

/** Attributed line breaks use whole-run font measurements, retaining kerning
 * inside each styled run. Native styled labels own shaping within each line. */
export function layoutInlineParagraph(
  source: readonly InlineTextRun[],
  provider: TextMetricProvider,
  maximumWidth = Infinity,
  numberOfLines = 0,
) {
  if (maximumWidth < 0 || Number.isNaN(maximumWidth))
    throw new RokuHostError("C04_TEXT_METRICS", "Mixed text requires a valid width");
  numberOfLines = usableNumberOfLines(numberOfLines);
  if (!source.length) return { lines: [], width: 0, height: 0, truncated: false };
  const bounded = paragraphRuns(source);
  const runs = bounded.runs.map((run, index) => {
    const style = usableTextDimensions(run.style);
    if (
      Number(style.letterSpacing ?? 0) ||
      style.textShadowColor != null ||
      style.textShadowRadius != null
    )
      degraded(
        "C04_INLINE_RASTER",
        "Tracked or shadowed mixed text needs the multi-run raster adapter, which is not installed; its runs are drawn without letter spacing or shadow.",
      );
    const metrics = provider.metrics(style);
    // layoutText folds CRLF within one run. A style change can split the pair.
    let text = run.text;
    if (text.endsWith("\r")) {
      let next = index + 1;
      while (bounded.runs[next]?.text === "") next++;
      if (bounded.runs[next]?.text.startsWith("\n")) text = text.slice(0, -1);
    }
    return { style, text: layoutText(text, style, metrics).text };
  });
  const metrics = new Map(runs.map((run) => [run.style, provider.metrics(run.style)]));
  // A case transformation can expand a character into several code points.
  const transformed = runs.map((run) => run.text).join("");
  const text = paragraphPrefix(transformed);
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
  const raw: { start: number; parts: Fragment[] }[] = [];
  const add = (start: number, end: number) => {
    raw.push({ start, parts: fragments(start, end) });
  };
  const limit = Math.min(numberOfLines || maxLines, maxLines);
  let truncated = false;
  if (maximumWidth === 0) add(0, 0);
  else {
    const finite = Number.isFinite(maximumWidth);
    let last = { start: 0, end: 0, length: 0 };
    for (let start = 0; ;) {
      const newline = text.indexOf("\n", start);
      const end = newline < 0 ? text.length : newline;
      if (raw.length === limit) {
        truncated = true;
        break;
      }
      const width = finite ? widthOf(fragments(start, end)) : 0;
      if (fits(width)) {
        add(start, end);
        last = { start, end, length: end - start };
      } else {
        const paragraph = text.slice(start, end);
        const broken = breakParagraph(
          paragraph,
          (from, to) => widthOf(fragments(start + from, start + to)),
          fits,
          {
            maxLines: limit - raw.length,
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
    if (truncated && (!numberOfLines || numberOfLines > maxLines)) {
      degraded("C04_INLINE_LINES", "Showing the first 512 lines of mixed text.");
    } else if (truncated) {
      // The last visible line holds the rest of its paragraph, cut at a
      // grapheme boundary before an ellipsis in the last retained style.
      const rest = text.slice(last.start, last.end);
      const boundaries = graphemeBoundaries(rest);
      const visible = (count: number) => {
        const kept = fragments(
          last.start,
          last.start + trimBreakableEnd(rest.slice(0, boundaries[count])).length,
        );
        if (kept.length === maxRuns) kept[maxRuns - 1].text += "…";
        else kept.push({ text: "…", style: kept.at(-1)?.style ?? styleAt(last.start) });
        return kept;
      };
      const kept = largestFitting(boundaries.length - 1, last.length, (count) =>
        fits(widthOf(visible(count))),
      );
      raw[raw.length - 1].parts = visible(kept);
    }
  }
  let y = 0;
  const lines: InlineTextLine[] = raw.map(({ start, parts }) => {
    // An empty line takes its newline's style. The final line after a
    // trailing break inherits that break, even with an empty run after it.
    const styles = parts.length
      ? parts.map((run) => run.style)
      : [styleAt(Math.min(start, text.length - 1))];
    const height = Math.max(
      ...styles.map((style) => Number(style.lineHeight ?? metrics.get(style)!.lineHeight)),
    );
    const paintHeight = Math.max(height, ...styles.map((style) => metrics.get(style)!.lineHeight));
    const line = { runs: parts, width: widthOf(parts), height, paintHeight, y };
    y += height;
    return line;
  });
  return {
    lines,
    width: Math.min(maximumWidth, Math.max(0, ...lines.map((line) => line.width))),
    height: y,
    truncated: truncated || bounded.truncated || text.length !== transformed.length,
  };
}
