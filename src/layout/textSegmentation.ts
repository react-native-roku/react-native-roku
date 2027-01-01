/**
 * Grapheme clusters and line-break opportunities shared by plain and nested
 * text layout. This is a compact subset of Unicode UAX #29 (grapheme
 * clusters) and UAX #14 (line breaking) that does not need Intl.Segmenter.
 *
 * Not covered: Hangul conjoining jamo sequences, prepended concatenation
 * marks, dictionary-based breaks (Thai, Lao, Khmer) and most punctuation
 * classes. A zero width joiner keeps the following non-space code point in
 * the same cluster, which matches emoji sequences and never splits a pair.
 */

// One cluster: CR LF, a lone control or format character (tab, line feed,
// word joiner, byte order mark and similar), a regional-indicator pair (a
// flag) or any other code point, followed by combining marks (including
// variation selectors), zero width non-joiners, emoji skin-tone modifiers,
// tag characters, zero width joiner continuations and Indic conjuncts (a
// virama followed by a consonant in Devanagari, Bengali, Gujarati, Oriya,
// Telugu or Malayalam).
//
// Built at run time: Roku's Hermes accepts property escapes (\p{...}), but
// the SDK's bytecode compiler rejects them in a literal.
const graphemePattern = new RegExp(
  String.raw`\r\n|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|(?:[\u{1F1E6}-\u{1F1FF}]{2}|[^])(?:[\u094D\u09CD\u0ACD\u0B4D\u0C4D\u0D4D]\u200D?[\u0915-\u0939\u0995-\u09B9\u0A95-\u0AB9\u0B15-\u0B39\u0C15-\u0C39\u0D15-\u0D3A]|[\p{M}\u200C\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]|\u200D[^\s]?)*`,
  "gu",
);
// Code units below U+0300 never combine with a neighbor except CR LF.
const combiningCandidate = /[\u0300-\uFFFF]/;

/** Counts of how paragraphs were scanned for break opportunities, for tests and profiling. */
export const segmentationStats = { latin1Scans: 0, unicodeScans: 0, charactersScanned: 0 };
/** Tests turn the Latin-1 path off to compare it with the full Unicode path. */
export const segmentationControl = { latin1: true };
/** Longest text the Latin-1 path handles, which bounds its shared offset table. */
const latin1TextLimit = 16384;

/** UTF-16 offsets of every grapheme boundary, from 0 through `text.length`. */
export function graphemeBoundaries(text: string): number[] {
  const boundaries = [0];
  if (!combiningCandidate.test(text) && !text.includes("\r\n")) {
    for (let offset = 1; offset <= text.length; offset++) boundaries.push(offset);
    return boundaries;
  }
  graphemePattern.lastIndex = 0;
  while (graphemePattern.exec(text)) boundaries.push(graphemePattern.lastIndex);
  return boundaries;
}

export function splitGraphemes(text: string): string[] {
  const boundaries = graphemeBoundaries(text);
  return boundaries.slice(1).map((end, index) => text.slice(boundaries[index], end));
}

/** Spaces that end a word. No-break spaces and the byte order mark bind words instead. */
export function isBreakableSpace(code: number): boolean {
  return (
    code === 0x20 ||
    (code >= 0x09 && code <= 0x0d) ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a && code !== 0x2007) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x205f ||
    code === 0x3000
  );
}

// No-break space, figure space, narrow no-break space, word joiner and the
// zero width no-break space (byte order mark) forbid a break on either side.
const isGlue = (code: number) =>
  code === 0xa0 || code === 0x2007 || code === 0x202f || code === 0x2060 || code === 0xfeff;
const isWordJoiner = (code: number) => code === 0x2060 || code === 0xfeff;
const isHyphen = (code: number) => code === 0x2d || code === 0x2010;
const isDigit = (code: number) => code >= 0x30 && code <= 0x39;
// Ideographs and kana break between any two characters. Iteration marks,
// voiced sound marks and the middle dot never start a line.
const isIdeographic = (code: number) =>
  (code >= 0x3041 &&
    code <= 0x30ff &&
    !(code >= 0x309b && code <= 0x309e) &&
    code !== 0x30a0 &&
    code !== 0x30fb &&
    code !== 0x30fd &&
    code !== 0x30fe) ||
  (code >= 0x31f0 && code <= 0x31ff) ||
  (code >= 0x3400 && code <= 0x4dbf) ||
  (code >= 0x4e00 && code <= 0x9fff) ||
  (code >= 0xf900 && code <= 0xfaff) ||
  (code >= 0x20000 && code <= 0x3ffff);

/**
 * Whether every code unit is Latin-1 and no carriage return is followed by a
 * line feed. Latin-1 has no combining marks, joiners or ideographs, so each
 * code unit is its own grapheme and a break opportunity depends only on the
 * code units next to it.
 */
export function isLatin1Text(text: string): boolean {
  const length = text.length;
  if (length > latin1TextLimit) return false;
  for (let index = 0; index < length; index++) {
    const code = text.charCodeAt(index);
    if (code > 0xff) return false;
    if (code === 0x0d && text.charCodeAt(index + 1) === 0x0a) return false;
  }
  return true;
}

const isLatin1Space = (code: number) => code === 0x20 || (code >= 0x09 && code <= 0x0d);

/** 0, 1, 2 ... shared by every Latin-1 paragraph, where each offset is a boundary. */
const identityOffsets: number[] = [0];
function identityBoundaries(length: number): number[] {
  while (identityOffsets.length <= length) identityOffsets.push(identityOffsets.length);
  return identityOffsets;
}

/** `lineBreakBefore` for every index of Latin-1 text, in one pass over its code units. */
export function latin1Opportunities(text: string): number[] {
  const opportunities: number[] = [];
  const length = text.length;
  let before = text.charCodeAt(0);
  let beforeSpace = isLatin1Space(before);
  for (let index = 1; index < length; index++) {
    const after = text.charCodeAt(index);
    const afterSpace = isLatin1Space(after);
    if (!afterSpace) {
      if (beforeSpace) opportunities.push(index);
      else if (before !== 0xa0 && after !== 0xa0 && after !== 0x2d && before === 0x2d) {
        // "-5" and a hyphen that starts a word stay attached to what follows.
        if (index >= 2 && !isDigit(after)) {
          const earlier = text.charCodeAt(index - 2);
          if (!isLatin1Space(earlier) && earlier !== 0xa0) opportunities.push(index);
        }
      }
    }
    before = after;
    beforeSpace = afterSpace;
  }
  opportunities.push(length);
  return opportunities;
}

/** Whether the grapheme starting at `boundaries[index]` is a single breakable space. */
export function spaceAt(text: string, boundaries: readonly number[], index: number) {
  return (
    boundaries[index + 1] - boundaries[index] === 1 &&
    isBreakableSpace(text.charCodeAt(boundaries[index]))
  );
}

/**
 * Whether a line may end between grapheme `index - 1` and grapheme `index`.
 * Breaks follow a run of breakable spaces (the spaces stay on the earlier
 * line), follow a hyphen inside a word, and separate ideographs. Nothing
 * breaks before a space, next to a no-break character or before a hyphen.
 */
export function lineBreakBefore(text: string, boundaries: readonly number[], index: number) {
  if (index <= 0 || index >= boundaries.length - 1 || spaceAt(text, boundaries, index))
    return false;
  const after = text.codePointAt(boundaries[index])!;
  if (spaceAt(text, boundaries, index - 1)) return !isWordJoiner(after);
  const before = text.codePointAt(boundaries[index - 1])!;
  if (isGlue(before) || isGlue(after) || isHyphen(after)) return false;
  if (isHyphen(before)) {
    // "-5" and a hyphen that starts a word stay attached to what follows.
    if (index < 2 || isDigit(after) || spaceAt(text, boundaries, index - 2)) return false;
    return !isGlue(text.codePointAt(boundaries[index - 2])!);
  }
  return isIdeographic(before) && isIdeographic(after);
}

/**
 * Largest `k` in `[0, count]` for which `fits(k)` holds. `fits` must be
 * monotone and `fits(0)` is assumed. Probes start at `guess` and gallop
 * outward, so a close guess needs two probes and every probe stays near it.
 */
export function largestFitting(count: number, guess: number, fits: (k: number) => boolean) {
  if (count <= 0) return 0;
  const first = Math.min(count, Math.max(1, Math.round(guess)));
  let low = 0,
    high = count;
  if (fits(first)) {
    low = first;
    for (let step = 1; low < high; step *= 2) {
      const probe = Math.min(high, low + step);
      if (!fits(probe)) {
        high = probe - 1;
        break;
      }
      low = probe;
    }
  } else {
    high = first - 1;
    for (let step = 1; low < high; step *= 2) {
      const probe = Math.max(1, first - step);
      if (fits(probe)) {
        low = probe;
        break;
      }
      high = probe - 1;
    }
  }
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

export interface LineRange {
  /** UTF-16 offset of the first character on the line. */
  readonly start: number;
  /** UTF-16 offset after the last visible character. Trailing breakable spaces hang past it. */
  readonly end: number;
}

export interface ParagraphLines {
  readonly lines: readonly LineRange[];
  /** Whether text remains after the last line because `maxLines` was reached. */
  readonly more: boolean;
}

export interface ParagraphOptions {
  /** Stop after this many lines. */
  readonly maxLines?: number;
  /** Expected share of the paragraph that fits on one line, used for the first search. */
  readonly estimate?: number;
}

/**
 * Greedy line breaking for one paragraph without newlines. `measure(start,
 * end)` returns the width of `text.slice(start, end)`. Each line ends at the
 * last break opportunity whose visible text fits. A word wider than the line
 * breaks between graphemes, and every line holds at least one grapheme even
 * when it overflows. Searches start from the previous line's length, so the
 * measured substrings stay proportional to one line, not to the paragraph.
 */
export function breakParagraph(
  text: string,
  measure: (start: number, end: number) => number,
  fits: (width: number) => boolean,
  options: ParagraphOptions = {},
): ParagraphLines {
  const latin1 = segmentationControl.latin1 && isLatin1Text(text);
  let boundaries: readonly number[], count: number, opportunities: number[];
  let space: (index: number) => boolean;
  segmentationStats.charactersScanned += text.length;
  if (latin1) {
    segmentationStats.latin1Scans++;
    boundaries = identityBoundaries(text.length);
    count = text.length;
    space = (index) => isLatin1Space(text.charCodeAt(index));
    opportunities = latin1Opportunities(text);
  } else {
    segmentationStats.unicodeScans++;
    boundaries = graphemeBoundaries(text);
    count = boundaries.length - 1;
    space = (index) => spaceAt(text, boundaries, index);
    // Grapheme indices where a new line may start, ending with the paragraph end.
    opportunities = [];
    for (let index = 1; index < count; index++)
      if (lineBreakBefore(text, boundaries, index)) opportunities.push(index);
    opportunities.push(count);
  }
  const visibleEnd = (index: number, start: number) => {
    while (index > start && space(index - 1)) index--;
    return index;
  };
  const maxLines = options.maxLines ?? Infinity;
  const estimate = options.estimate ?? 0;
  let wordGuess = Math.floor(opportunities.length * estimate),
    graphemeGuess = Math.floor(count * estimate);
  const lines: LineRange[] = [];
  let start = 0,
    next = 0;
  while (start < count && lines.length < maxLines) {
    while (opportunities[next] <= start) next++;
    const fitsUntil = (end: number) => fits(measure(boundaries[start], boundaries[end]));
    const candidate = (k: number) => visibleEnd(opportunities[next + k - 1], start);
    const fittingGraphemes = (limit: number) =>
      largestFitting(limit, graphemeGuess, (k) => fitsUntil(start + k));
    let end = start,
      following = start;
    // A word wider than the line breaks between graphemes.
    const breakWord = (graphemes: number) => {
      following = start + Math.max(1, graphemes);
      end = visibleEnd(following, start);
    };
    // Search the break opportunities inside a window about twice the previous
    // line's length. Widen it only when the window's whole text fits, so a long
    // word or a long remainder is never measured in full.
    let available = 0;
    for (let limit = Math.max(32, graphemeGuess * 2); ; limit *= 2) {
      const windowEnd = Math.min(count, start + limit);
      // A break inside the window always fits the search range. Only a
      // break past its edge can need trimming to account for hanging spaces.
      // Widening keeps all the opportunities we already found.
      if (windowEnd === count) available = opportunities.length - next;
      else {
        while (
          next + available < opportunities.length &&
          (opportunities[next + available] <= windowEnd || candidate(available + 1) <= windowEnd)
        )
          available++;
      }
      if (!available) {
        // The first word reaches past the window.
        const graphemes = fittingGraphemes(windowEnd - start);
        if (graphemes === windowEnd - start) continue;
        breakWord(graphemes);
        break;
      }
      const words = largestFitting(available, wordGuess, (k) => fitsUntil(candidate(k)));
      if (words === available && windowEnd < count && fitsUntil(windowEnd)) {
        wordGuess = words;
        continue;
      }
      if (words) {
        following = opportunities[next + words - 1];
        end = candidate(words);
        wordGuess = words;
      } else breakWord(fittingGraphemes(candidate(1) - start - 1));
      break;
    }
    graphemeGuess = end - start;
    lines.push({ start: boundaries[start], end: boundaries[end] });
    start = following;
    while (start < count && space(start)) start++;
  }
  return { lines, more: start < count };
}

/** Removes trailing breakable spaces. A space at the end is always a whole grapheme. */
export function trimBreakableEnd(text: string) {
  let end = text.length;
  while (end > 0 && isBreakableSpace(text.charCodeAt(end - 1))) end--;
  return text.slice(0, end);
}
