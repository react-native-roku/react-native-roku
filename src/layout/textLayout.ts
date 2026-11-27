import { RokuHostError } from "../scene/sceneGraph.types";
import type { LayoutStyle } from "./flexLayout";
import {
  breakParagraph,
  graphemeBoundaries,
  largestFitting,
  spaceAt,
  trimBreakableEnd,
} from "./textSegmentation";

export interface TextMetrics {
  readonly lineHeight: number;
  width(text: string): number;
}
export interface TextLayout {
  readonly text: string;
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
}
/** React Native `Text` ellipsizeMode. */
export type EllipsizeMode = "tail" | "head" | "middle" | "clip";
/** Internal capability for providers that keep ready font refs stable until
 * disposal or invalidation. A font that is no longer ready reads as NaN. */
export type RetainedFontMetrics = TextMetricProvider & {
  readRetainedFontLineHeight?(font: import("../scene/sceneGraph.types").SceneNodeRef): number;
};

export interface TextMetricProvider {
  prepare(style: LayoutStyle): void | Promise<void>;
  metrics(style: LayoutStyle): TextMetrics;
  /**
   * Called with a layout error. Return true when the error means a prepared
   * font was lost and the provider has marked it for replacement, so the
   * renderer can prepare the tree again.
   */
  recoverReadiness?(error: unknown): boolean;
  font?(style: LayoutStyle): import("../scene/sceneGraph.types").SceneNodeRef;
  /**
   * Ready native font whose measured glyph widths are stable for its lifetime,
   * or undefined when the font was invalidated and must be prepared again.
   */
  preparedFieldFont?(
    style: LayoutStyle,
  ): import("../scene/sceneGraph.types").SceneNodeRef | undefined;
  fontFamily?(style: LayoutStyle): string;
  fontAsset?(style: LayoutStyle): string;
  dispose?(): void;
}

/** Yoga/SceneGraph frames use float32. A double-precision natural width can
 * exceed its own committed frame by a few millionths and falsely wrap a glyph. */
const fitsMeasuredWidth = (measured: number, available: number) =>
  Math.fround(measured) <= Math.fround(available);

const ellipsizeModes: readonly unknown[] = ["tail", "head", "middle", "clip"];

type Fits = (width: number) => boolean;

/** The remaining text of the last visible line, cut at a grapheme boundary
 * and followed by an ellipsis unless the mode is clip. */
function cutTail(
  rest: string,
  metrics: TextMetrics,
  fits: Fits,
  guess: number,
  clip: boolean,
): string {
  const boundaries = graphemeBoundaries(rest);
  const prefix = (count: number) => trimBreakableEnd(rest.slice(0, boundaries[count]));
  const suffix = clip ? "" : "…";
  const kept = largestFitting(boundaries.length - 1, guess, (count) =>
    fits(metrics.width(prefix(count) + suffix)),
  );
  // A clipped line still shows its first grapheme, like a wrapped line.
  return prefix(clip ? Math.max(1, kept) : kept) + suffix;
}

/** Single-line head or middle truncation of text that does not fit. */
function cutHeadOrMiddle(
  text: string,
  metrics: TextMetrics,
  fits: Fits,
  guess: number,
  middle: boolean,
): string {
  const boundaries = graphemeBoundaries(text);
  const count = boundaries.length - 1;
  const parts = (kept: number) => {
    const before = middle ? Math.ceil(kept / 2) : 0;
    let after = count - (kept - before);
    while (after < count && spaceAt(text, boundaries, after)) after++;
    return [trimBreakableEnd(text.slice(0, boundaries[before])), text.slice(boundaries[after])];
  };
  const kept = largestFitting(count, guess, (value) => fits(metrics.width(parts(value).join("…"))));
  return parts(kept).join("…");
}

/** Uses the renderer's real font widths; it never estimates glyph widths from character count.
 *
 * Lines break after breakable spaces, after hyphens inside words and between
 * ideographs, never next to a no-break space or word joiner, and never inside
 * a grapheme cluster. With `numberOfLines`, the last visible line holds the
 * rest of its paragraph, shortened to fit with an ellipsis. Head and middle
 * truncation apply to single-line text; other line counts use tail. */
export function layoutText(
  text: string,
  style: LayoutStyle,
  metrics: TextMetrics,
  maxWidth = Infinity,
  numberOfLines = 0,
  ellipsizeMode: EllipsizeMode = "tail",
): TextLayout {
  const spacing = Number(style.letterSpacing ?? 0);
  if (!Number.isFinite(spacing))
    throw new RokuHostError("C04_LETTER_SPACING", "Letter spacing must be finite");
  if (spacing) {
    const original = metrics;
    metrics = {
      lineHeight: original.lineHeight,
      width: (value) =>
        Math.max(0, original.width(value) + Math.max(0, Array.from(value).length - 1) * spacing),
    };
  }
  if (style.textTransform === "uppercase") text = text.toUpperCase();
  else if (style.textTransform === "lowercase") text = text.toLowerCase();
  else if (style.textTransform === "capitalize")
    text = text.replace(
      /(^|\s)(\S)/gu,
      (_match, space: string, character: string) => space + character.toUpperCase(),
    );
  else if (style.textTransform != null && style.textTransform !== "none")
    throw new RokuHostError(
      "C04_TEXT_TRANSFORM",
      `Text transform ${String(style.textTransform)} needs conformance`,
    );
  const lineHeight = typeof style.lineHeight === "number" ? style.lineHeight : metrics.lineHeight;
  if (!(lineHeight > 0) || !Number.isFinite(lineHeight) || maxWidth < 0 || Number.isNaN(maxWidth))
    throw new RokuHostError("C04_TEXT_METRICS", "Text requires valid width and line height");
  if (!Number.isInteger(numberOfLines) || numberOfLines < 0)
    throw new RokuHostError("C04_TEXT_LINES", "numberOfLines must be a nonnegative integer");
  if (!ellipsizeModes.includes(ellipsizeMode))
    throw new RokuHostError(
      "C04_TEXT_ELLIPSIS",
      `ellipsizeMode must be tail, head, middle or clip, not ${String(ellipsizeMode)}`,
    );
  const fits: Fits = (width) => fitsMeasuredWidth(width, maxWidth);
  const finite = Number.isFinite(maxWidth);
  const paragraphs = text.replaceAll("\r\n", "\n").split("\n");
  const lines: string[] = [];
  if (numberOfLines === 1 && (ellipsizeMode === "head" || ellipsizeMode === "middle")) {
    // Like a single-line native field, newlines read as spaces.
    const whole = paragraphs.join(" ");
    const width = finite ? metrics.width(whole) : 0;
    lines.push(
      fits(width)
        ? whole
        : maxWidth === 0
          ? ""
          : cutHeadOrMiddle(
              whole,
              metrics,
              fits,
              (whole.length * maxWidth) / width,
              ellipsizeMode === "middle",
            ),
    );
    return result(lines, lineHeight, metrics, maxWidth);
  }
  let last = { paragraph: "", start: 0, length: 0 },
    cut = false;
  for (const paragraph of paragraphs) {
    if (numberOfLines && lines.length === numberOfLines) {
      cut = true;
      break;
    }
    const width = finite ? metrics.width(paragraph) : 0;
    if (fits(width) || maxWidth === 0) {
      // Zero width shows nothing. Keep one empty line per paragraph rather
      // than stacking every grapheme on its own line.
      lines.push(fits(width) ? paragraph : "");
      last = { paragraph, start: 0, length: paragraph.length };
      continue;
    }
    const broken = breakParagraph(
      paragraph,
      (start, end) => metrics.width(paragraph.slice(start, end)),
      fits,
      {
        maxLines: numberOfLines ? numberOfLines - lines.length : Infinity,
        estimate: maxWidth / width,
      },
    );
    for (const line of broken.lines) lines.push(paragraph.slice(line.start, line.end));
    const final = broken.lines.at(-1)!;
    last = { paragraph, start: final.start, length: final.end - final.start };
    if (broken.more) {
      cut = true;
      break;
    }
  }
  if (cut && maxWidth > 0)
    lines[lines.length - 1] = cutTail(
      last.paragraph.slice(last.start),
      metrics,
      fits,
      last.length,
      ellipsizeMode === "clip",
    );
  return result(lines, lineHeight, metrics, maxWidth);
}

function result(
  lines: string[],
  lineHeight: number,
  metrics: TextMetrics,
  maxWidth: number,
): TextLayout {
  return {
    text: lines.join("\n"),
    lines,
    // A grapheme wider than the whole line overflows; the frame stays within the constraint.
    width: Math.min(maxWidth, Math.max(0, ...lines.map((line) => metrics.width(line)))),
    height: Math.max(1, lines.length) * lineHeight,
  };
}
