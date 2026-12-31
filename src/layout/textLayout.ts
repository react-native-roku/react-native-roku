import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { LayoutStyle } from "./flexLayout";
import { cacheableParagraphLength } from "./paragraphCache";
import type { PreparedTextMetrics } from "./preparedTextMetrics";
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
  /** Pixel-aligned advances for the intrinsic box of a packaged native Label. */
  labelWidth?(text: string, clearEdge?: boolean): number;
}
export interface PaintFont {
  readonly font: import("../scene/sceneGraph.types").SceneNodeRef;
  readonly metrics: TextMetrics;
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

export interface SystemLabelSize {
  readonly width: number;
  readonly height: number;
}
export type SystemLabelMetrics = (
  labels: readonly { readonly font: string; readonly text: string }[],
) => Promise<readonly (SystemLabelSize | undefined)[]>;

export interface TextMetricProvider {
  /** Natural dimensions of the widest line and of one line in a fixed native system font. */
  readonly measureSystemLabels?: SystemLabelMetrics;
  prepare(style: LayoutStyle): void | Promise<void>;
  metrics(style: LayoutStyle): TextMetrics;
  /** Native point size when the layout provider normalizes a display font. */
  fontSize?(style: LayoutStyle): number;
  /** Physical pixels per scene unit, when the native compositor reports it. */
  readonly displayScale?: number;
  /** An optional font for painting at display density, independent of layout fonts. */
  paintFont?(style: LayoutStyle): PaintFont | Promise<PaintFont>;
  /** Whether the channel packaged a font family or face of this name. */
  hasFont?(family: string): boolean;
  /** Whether this selected physical face is declared in an italic family mapping. */
  isItalicFace?(face: string): boolean;
  /**
   * Called with a layout error. Return true when the error means a prepared
   * font was lost and the provider has marked it for replacement, so the
   * renderer can prepare the tree again.
   */
  recoverReadiness?(error: unknown, fallback?: boolean): boolean;
  /** System fonts draw as native Labels instead of using the packaged rasterizer. */
  usesSystemFont?(): boolean;
  nativeLabelFont?(style: LayoutStyle): string | undefined;
  /** A temporary paint font while a specific packaged drawing font finishes loading. */
  loadingLabelFallback?(error: unknown, style: LayoutStyle): string | undefined;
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
  /** Observe a drawing Font for the lifetime of its native Labels. A host may signal loss after resume. */
  observeLabelFont?(
    ref: import("../scene/sceneGraph.types").SceneNodeRef,
    invalidate: () => void,
  ): () => void;
  dispose?(): void;
}

/** Yoga/SceneGraph frames use float32. A double-precision natural width can
 * exceed its own committed frame by a few millionths and falsely wrap a glyph. */
const fitsMeasuredWidth = (measured: number, available: number) =>
  Math.fround(measured) <= Math.fround(available);

const ellipsizeModes: readonly unknown[] = ["tail", "head", "middle", "clip"];

type Fits = (width: number) => boolean;

/**
 * React Native reads a negative or fractional numberOfLines as a count it can
 * use and draws the text anyway. A count that is not a nonnegative integer is
 * rounded down; one that is not a number or is negative means no limit.
 */
export function usableNumberOfLines(numberOfLines: unknown): number {
  if (Number.isInteger(numberOfLines) && (numberOfLines as number) >= 0)
    return numberOfLines as number;
  const count = textPoints(numberOfLines);
  const limit = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  degraded(
    "C04_TEXT_LINES",
    limit
      ? "Using the whole number of lines from numberOfLines."
      : "Ignoring an invalid numberOfLines. The text has no line limit.",
  );
  return limit;
}
/** An ellipsizeMode React Native does not know draws as its default, "tail". */
export function usableEllipsizeMode<T>(mode: T | undefined): T | "tail" {
  if (mode === undefined || ellipsizeModes.includes(mode)) return mode ?? "tail";
  degraded("C04_TEXT_ELLIPSIS", "Using tail truncation for an unknown ellipsizeMode.");
  return "tail";
}
function textPoints(value: unknown): number {
  if (typeof value === "number") return value;
  return typeof value === "string" && value.trim() ? Number(value) : NaN;
}

function finitePoints(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(Math.fround(value));
}

/** Roku needs a positive size even to prepare a font for a zero-height line. */
export function usableFontSize(value: unknown): number {
  if (value == null) return 14;
  const size = textPoints(value);
  if (finitePoints(size)) {
    if (size > 0) {
      if (typeof value === "string")
        degraded("C04_FONT_SIZE", "Reading a numeric fontSize as points.", "string-font");
      return size;
    }
    degraded("C04_FONT_SIZE", "Using a one-point font for a non-positive size.", "small-font");
    return 1;
  }
  degraded("C04_FONT_SIZE", "Using the default font size of 14 for an invalid size.");
  return 14;
}

/** Do not coerce style objects to font names or weights. The native label,
 * packaged face and raster paths all need the same scalar values. */
export function usableFontFace(style: LayoutStyle): LayoutStyle {
  const { fontFamily, fontWeight, fontStyle } = style;
  let result = style;
  if (fontFamily != null && typeof fontFamily !== "string") {
    degraded("C04_FONT_ASSET", "Using the default family for a non-string fontFamily.");
    result = { ...result, fontFamily: undefined };
  }
  if (fontWeight != null && typeof fontWeight !== "string" && typeof fontWeight !== "number") {
    degraded("C04_FONT_WEIGHT", "Using regular weight for an invalid fontWeight.");
    result = { ...result, fontWeight: "normal" };
  }
  if (fontStyle != null && typeof fontStyle !== "string") {
    degraded("C04_FONT_STYLE", "Using the upright face for an invalid fontStyle.");
    result = { ...result, fontStyle: "normal" };
  }
  return result;
}

/** Apply before font preparation so layout, bitmap requests and labels agree. */
export function usableTextDimensions(style: LayoutStyle): LayoutStyle {
  const size = style.fontSize;
  const height = style.lineHeight;
  let result = style;
  if (height != null && !(finitePoints(height) && height >= 0)) {
    const value = textPoints(height);
    const lineHeight = finitePoints(value) ? Math.max(0, value) : undefined;
    degraded(
      "C04_TEXT_METRICS",
      lineHeight == null
        ? "Using the font's line height for an invalid lineHeight."
        : "Using a nonnegative point value for lineHeight.",
      "invalid-line-height",
    );
    result = { ...result, lineHeight };
  }
  if (size != null && !(finitePoints(size) && size > 0)) {
    result = { ...result, fontSize: usableFontSize(size) };
    const points = textPoints(size);
    if (finitePoints(points) && points <= 0 && result.lineHeight == null)
      result = { ...result, lineHeight: 0 };
  }
  const raw = style.letterSpacing;
  if (raw != null && !finitePoints(raw)) {
    const value = textPoints(raw);
    const valid = finitePoints(value);
    degraded(
      "C04_LETTER_SPACING",
      valid
        ? "Reading a numeric letterSpacing as points."
        : "The requested letterSpacing is invalid. Drawing the line without spacing.",
      valid ? "C04_LETTER_SPACING:string" : "C04_LETTER_SPACING:finite",
    );
    result = { ...result, letterSpacing: valid ? value : 0 };
  }
  return result;
}

function usableStyle(style: LayoutStyle): LayoutStyle {
  let result = usableTextDimensions(style);
  const transform = style.textTransform;
  if (
    transform != null &&
    (typeof transform !== "string" ||
      !["none", "uppercase", "lowercase", "capitalize"].includes(transform))
  ) {
    degraded("C04_TEXT_TRANSFORM", "Ignoring an unknown textTransform. Drawing text as written.");
    result = { ...result, textTransform: "none" };
  }
  return result;
}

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
 * truncation apply to single-line text; other line counts use tail.
 *
 * `reuseSoon` says the same layout is about to be asked for again (an early
 * presentation, whose React commit follows), so it is kept even when it was
 * cheap and the text is new. */
export function layoutText(
  text: string,
  style: LayoutStyle,
  metrics: PreparedTextMetrics,
  maxWidth = Infinity,
  numberOfLines = 0,
  ellipsizeMode: EllipsizeMode = "tail",
  reuseSoon?: boolean,
): TextLayout {
  numberOfLines = usableNumberOfLines(numberOfLines);
  ellipsizeMode = usableEllipsizeMode(ellipsizeMode);
  style = usableStyle(style);
  const cache = metrics.paragraphs;
  const short =
    text?.length <= shortLineLength && cache?.hasLayout(text)
      ? undefined
      : layoutShortLine(text, style, metrics, maxWidth, reuseSoon);
  if (typeof short === "object") return short;
  if (!cache || typeof text !== "string" || text.length > cacheableParagraphLength)
    return computeLayout(text, style, metrics, maxWidth, numberOfLines, ellipsizeMode, short);
  const spacing = Number(style.letterSpacing ?? 0);
  const lineHeight = typeof style.lineHeight === "number" ? style.lineHeight : undefined;
  // The font is the cache's scope. Everything else that can change the lines,
  // the width or the height is compared with each stored layout of this text.
  const cached = cache.find(
    text,
    maxWidth,
    numberOfLines,
    ellipsizeMode,
    spacing,
    style.textTransform,
    lineHeight,
    metrics.lineHeight,
  );
  if (cached) return cached;
  const generation = cache.generation;
  const reads = widthReads;
  const layout = computeLayout(text, style, metrics, maxWidth, numberOfLines, ellipsizeMode, short);
  cache.store(
    generation,
    // More than a whole-text read and a line read means the text had to be broken.
    reuseSoon || widthReads - reads > 2,
    text,
    maxWidth,
    numberOfLines,
    ellipsizeMode,
    spacing,
    style.textTransform,
    lineHeight,
    metrics.lineHeight,
    layout,
  );
  return layout;
}

/** Longest text worth measuring whole before looking for a stored layout. */
const shortLineLength = 48;

/**
 * Most texts on a screen are one short line that fits. Its layout is the text
 * itself and one width, which costs less than finding a stored layout.
 * Anything else takes the general path, with the width if it was read.
 */
function layoutShortLine(
  text: string,
  style: LayoutStyle,
  metrics: PreparedTextMetrics,
  maxWidth: number,
  reuseSoon?: boolean,
): TextLayout | number | undefined {
  if (
    typeof text !== "string" ||
    text.length > shortLineLength ||
    !(maxWidth > 0) ||
    (style.textTransform != null && style.textTransform !== "none") ||
    Number(style.letterSpacing ?? 0) ||
    text.includes("\n")
  )
    return undefined;
  const height = typeof style.lineHeight === "number" ? style.lineHeight : metrics.lineHeight;
  if (!(height > 0) || height === Infinity) return undefined;
  // A simple title needs just one width. Hand it to the next commit
  // without inserting a cheap line into the paragraph cache.
  const cache = metrics.paragraphs;
  const prior = cache?.presentedLine;
  if (
    prior &&
    prior.width === maxWidth &&
    prior.layout.text === text &&
    prior.layout.height === height
  )
    return prior.layout;
  const generation = reuseSoon && cache ? cache.generation : undefined;
  const width = metrics.width(text);
  if (!fitsMeasuredWidth(width, maxWidth)) return width;
  const layout = { text, lines: [text], width: Math.min(maxWidth, Math.max(0, width)), height };
  if (generation !== undefined) cache!.rememberLine(generation, maxWidth, layout);
  return layout;
}

/** Widths read from the font by `computeLayout` so far. */
let widthReads = 0;

/** Code points in `text`, which `Array.from(text).length` would count. */
function codePointCount(text: string) {
  let count = text.length;
  for (let index = 1; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code >= 0xdc00 && code <= 0xdfff) {
      const high = text.charCodeAt(index - 1);
      // A pair is one code point.
      if (high >= 0xd800 && high <= 0xdbff) count--;
    }
  }
  return count;
}

function layoutSingleEllipsizedLine(
  paragraphs: string[],
  metrics: TextMetrics,
  fits: Fits,
  maxWidth: number,
  lineHeight: number,
  ellipsizeMode: "head" | "middle",
): TextLayout {
  // Like a single-line native field, newlines read as spaces.
  const whole = paragraphs.join(" ");
  const width = Number.isFinite(maxWidth) ? metrics.width(whole) : 0;
  const line = fits(width)
    ? whole
    : maxWidth === 0
      ? ""
      : cutHeadOrMiddle(
          whole,
          metrics,
          fits,
          (whole.length * maxWidth) / width,
          ellipsizeMode === "middle",
        );
  return result([line], lineHeight, metrics, maxWidth);
}

function computeLayout(
  text: string,
  style: LayoutStyle,
  metrics: TextMetrics,
  maxWidth: number,
  numberOfLines: number,
  ellipsizeMode: EllipsizeMode,
  wholeWidth?: number,
): TextLayout {
  const spacing = Number(style.letterSpacing ?? 0);
  if (spacing) {
    const original = metrics;
    metrics = {
      lineHeight: original.lineHeight,
      width: (value) =>
        Math.max(0, original.width(value) + Math.max(0, codePointCount(value) - 1) * spacing),
    };
  }
  // One layout reads the same substring more than once, for example a line
  // measured while breaking and again for the result width. Read each once.
  // The first width sits in two variables; a map is only built for a second.
  {
    const measured = metrics;
    let firstText: string | undefined,
      firstWidth = 0;
    if (wholeWidth !== undefined) {
      firstText = text;
      firstWidth = wholeWidth;
      widthReads++;
    }
    let others: Map<string, number> | undefined;
    metrics = {
      lineHeight: measured.lineHeight,
      width: (value) => {
        if (value === firstText) return firstWidth;
        let width = others?.get(value);
        if (width !== undefined) return width;
        width = measured.width(value);
        widthReads++;
        if (firstText === undefined) {
          firstText = value;
          firstWidth = width;
        } else (others ??= new Map()).set(value, width);
        return width;
      },
    };
  }
  if (style.textTransform === "uppercase") text = text.toUpperCase();
  else if (style.textTransform === "lowercase") text = text.toLowerCase();
  else if (style.textTransform === "capitalize")
    text = text.replace(
      /(^|\s)(\S)/gu,
      (_match, space: string, character: string) => space + character.toUpperCase(),
    );
  const lineHeight = typeof style.lineHeight === "number" ? style.lineHeight : metrics.lineHeight;
  if (
    lineHeight < 0 ||
    (lineHeight === 0 && style.lineHeight !== 0) ||
    !Number.isFinite(lineHeight) ||
    maxWidth < 0 ||
    Number.isNaN(maxWidth)
  )
    throw new RokuHostError("C04_TEXT_METRICS", "Text requires valid width and line height");
  const fits: Fits = (width) => fitsMeasuredWidth(width, maxWidth);
  const finite = Number.isFinite(maxWidth);
  const paragraphs = text.replaceAll("\r\n", "\n").split("\n");
  const lines: string[] = [];
  if (numberOfLines === 1 && (ellipsizeMode === "head" || ellipsizeMode === "middle"))
    return layoutSingleEllipsizedLine(
      paragraphs,
      metrics,
      fits,
      maxWidth,
      lineHeight,
      ellipsizeMode,
    );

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
  if (cut && maxWidth > 0) {
    if (ellipsizeMode === "head" || ellipsizeMode === "middle")
      degraded(
        "C04_TEXT_ELLIPSIS",
        "Multiple lines use tail truncation. Use numberOfLines={1} for head or middle.",
        "multiline-ellipsis",
      );
    lines[lines.length - 1] = cutTail(
      last.paragraph.slice(last.start),
      metrics,
      fits,
      last.length,
      ellipsizeMode === "clip",
    );
  }
  return result(lines, lineHeight, metrics, maxWidth);
}

function result(
  lines: string[],
  lineHeight: number,
  metrics: TextMetrics,
  maxWidth: number,
): TextLayout {
  // Plain text has no line cap. Spreading all widths can exceed the VM's argument limit.
  let widest = 0;
  for (const line of lines) widest = Math.max(widest, metrics.width(line));
  return {
    text: lines.join("\n"),
    lines,
    // A grapheme wider than the whole line overflows; the frame stays within the constraint.
    width: Math.min(maxWidth, widest),
    height: Math.max(1, lines.length) * lineHeight,
  };
}
