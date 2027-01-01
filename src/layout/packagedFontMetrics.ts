import { ParagraphLayoutCache } from "./paragraphCache";
import type { PreparedTextMetrics } from "./preparedTextMetrics";

export interface PackagedFontFace {
  readonly units: number;
  readonly ascent: number;
  readonly descent: number;
  readonly gap: number;
  readonly missing: number;
  readonly ascii: string;
  readonly ranges: readonly (readonly [start: number, advances: string])[];
  readonly pairAdvances?: {
    readonly left: string;
    readonly right: string;
    readonly rows: readonly string[];
    readonly adjustments: readonly number[];
  };
}

function unicodeAdvance(face: PackagedFontFace, code: number): number | undefined {
  let low = 0,
    high = face.ranges.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const [start, advances] = face.ranges[mid];
    if (code < start) high = mid - 1;
    else if (code >= start + advances.length) low = mid + 1;
    else return advances.charCodeAt(code - start);
  }
  return undefined;
}

export function measurePackagedFace(face: PackagedFontFace, size: number): PreparedTextMetrics {
  const scale = size / face.units;
  // The Roku card captures fit whole-pixel advances at each glyph. Carrying
  // fractions to the end of a run can add a complete glyph to its measured width.
  // Each character's width is worked out when a text first uses it, because
  // a screen draws a few dozen characters in each of its sizes.
  const ascii = new Uint32Array(128);
  const labelAscii = new Uint32Array(128);
  // The native Label's 26.6 precision carries an advance within half a
  // subpixel of the next whole pixel. Keep that edge on every glyph in
  // the intrinsic box, as well as the established space rounding.
  const halfSubpixel = 1 / 128;
  // The upper two bits record a tie (one) or a strict carry (two).
  // The remaining bits retain the rounded advance used for fitting.
  const tieBit = 0x40000000;
  const strictCarryBit = 0x80000000;
  const advanceMask = 0x3fffffff;
  const space = 0x20;
  const pairs = face.pairAdvances;
  function asciiAdvance(code: number) {
    const advance = face.ascii.charCodeAt(code) * scale;
    const rounded = Math.floor(code === space ? advance + halfSubpixel : advance);
    ascii[code] = rounded;
    return rounded;
  }
  function labelAdvance(code: number) {
    const advance = face.ascii.charCodeAt(code) * scale;
    const rounded = Math.floor(advance + halfSubpixel);
    labelAscii[code] = rounded;
    if (advance < rounded) {
      if (rounded < advance + halfSubpixel) labelAscii[code] |= strictCarryBit;
      else if (code !== space) labelAscii[code] |= tieBit;
    }
    return labelAscii[code];
  }
  const ascent = face.ascent * scale;
  const descent = face.descent * scale;
  const gap = face.gap * scale;
  const top = Math.ceil(ascent);
  const bottom = Math.floor(descent);
  const leading = Math.ceil(gap);
  // Roku can suppress a line whose fractional font bounds land on the edge
  // of its box. Inter needs the extra pixel. Integral bounds already fit.
  const edge = top === ascent && bottom === descent && leading === gap ? 0 : 1;
  const lineHeight = top - bottom + leading + edge;
  function widthOf(text: string) {
    let width = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 128) width += ascii[code] || asciiAdvance(code);
      else {
        const scalar = text.codePointAt(i)!;
        width += Math.floor((unicodeAdvance(face, scalar) ?? face.missing) * scale);
        if (scalar > 0xffff) i++;
      }
    }
    return width;
  }
  function labelWidth(text: string, clearEdge = false) {
    let width = 0;
    let carries = 0;
    let pairDelta = 0;
    let previous = -1;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 128) {
        const advance = labelAscii[code] || labelAdvance(code);
        width += advance & advanceMask;
        carries += advance >>> 30;
        if (pairs) {
          // Class and value indices use printable code units. Each row starts
          // with the column of its first stored adjustment.
          const row = pairs.rows[pairs.left.charCodeAt(previous - space) - space];
          if (row) {
            const column = pairs.right.charCodeAt(code - space) - row.charCodeAt(0);
            const adjustment = column >= 0 && pairs.adjustments[row.charCodeAt(column + 1) - space];
            if (adjustment) {
              const pair = (face.ascii.charCodeAt(previous) + adjustment) * scale;
              pairDelta += Math.floor(pair + halfSubpixel) - (labelAscii[previous] & advanceMask);
            }
          }
        }
        previous = code;
      } else {
        previous = -1;
        const scalar = text.codePointAt(i)!;
        const units = unicodeAdvance(face, scalar);
        if (units === undefined) {
          // Native fallback advances round to the nearest pixel per glyph.
          width += Math.round(face.missing * scale);
        } else {
          const advance = units * scale;
          const rounded = Math.floor(advance + halfSubpixel);
          width += rounded;
          if (advance < rounded) carries += rounded < advance + halfSubpixel ? 2 : 1;
        }
        if (scalar > 0xffff) i++;
      }
    }
    // One strict carry or multiple ties can leave the native Label a pixel
    // short. The 720p Guest capture fit with a single tie.
    const unkerned = width + (clearEdge && carries >= 2 ? 1 : 0);
    const kerned = width + pairDelta;
    return kerned > unkerned ? kerned : unkerned;
  }
  return {
    lineHeight: Math.max(1, lineHeight),
    paragraphs: new ParagraphLayoutCache(),
    width: widthOf,
    labelWidth,
  };
}
