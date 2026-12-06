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
}

function unicodeAdvance(face: PackagedFontFace, code: number): number {
  let low = 0,
    high = face.ranges.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const [start, advances] = face.ranges[mid];
    if (code < start) high = mid - 1;
    else if (code >= start + advances.length) low = mid + 1;
    else return advances.charCodeAt(code - start);
  }
  return face.missing;
}

export function measurePackagedFace(face: PackagedFontFace, size: number): PreparedTextMetrics {
  const scale = size / face.units;
  // The Roku card captures fit whole-pixel advances at each glyph. Carrying
  // fractions to the end of a run can add a complete glyph to its measured width.
  const ascii = new Uint32Array(128);
  const labelAscii = new Uint32Array(128);
  // The native Label's 26.6 precision carries an advance within half a
  // subpixel of the next whole pixel. Keep that edge on every glyph in
  // the intrinsic box, as well as the established space rounding.
  const halfSubpixel = 1 / 128;
  // The high bit records a carry strictly past the rounding boundary.
  // The low bits retain the rounded advance used for fitting.
  const edgeBit = 0x80000000;
  const advanceMask = 0x7fffffff;
  for (let i = 0; i < ascii.length; i++) {
    const advance = face.ascii.charCodeAt(i) * scale;
    ascii[i] = advance;
    labelAscii[i] = advance + halfSubpixel;
    const rounded = labelAscii[i];
    if (advance < rounded && rounded < advance + halfSubpixel) labelAscii[i] |= edgeBit;
  }
  const space = 0x20;
  ascii[space] = labelAscii[space] & advanceMask;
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
      if (code < 128) width += ascii[code];
      else {
        const scalar = text.codePointAt(i)!;
        width += Math.floor(unicodeAdvance(face, scalar) * scale);
        if (scalar > 0xffff) i++;
      }
    }
    return width;
  }
  function labelWidth(text: string, clearEdge = false) {
    let width = 0;
    let room = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 128) {
        const advance = labelAscii[code];
        width += advance & advanceMask;
        room |= advance >>> 31;
      } else {
        const scalar = text.codePointAt(i)!;
        const advance = unicodeAdvance(face, scalar) * scale;
        const rounded = Math.floor(advance + halfSubpixel);
        width += rounded;
        if (advance < rounded && rounded < advance + halfSubpixel) room = 1;
        if (scalar > 0xffff) i++;
      }
    }
    // The 44 pt heading needs one spare pixel when the native estimate
    // rounds past the half-subpixel edge. The exact half-subpixel tie
    // already fits at the rounded width in the 720p Guest capture.
    return width + (clearEdge ? room : 0);
  }
  return {
    lineHeight: Math.max(1, lineHeight),
    paragraphs: new ParagraphLayoutCache(),
    width: widthOf,
    labelWidth,
  };
}
