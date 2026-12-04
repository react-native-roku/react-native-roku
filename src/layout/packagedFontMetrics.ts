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
  for (let i = 0; i < ascii.length; i++) ascii[i] = face.ascii.charCodeAt(i) * scale;
  // Keep a space within half a 26.6 subpixel of the next integer on that
  // pixel. At 15 px, flooring Inter Medium's 3.999 px space loses a pixel
  // at each word break compared with the native Label.
  const space = 0x20;
  ascii[space] = face.ascii.charCodeAt(space) * scale + 1 / 128;
  // Keep the native line's top and bottom on whole physical pixels. The
  // extra edge pixel matches the SDK's measured Inter line boxes at both
  // display densities. A Label can suppress a line if its box is shorter.
  const lineHeight =
    Math.ceil(face.ascent * scale) -
    Math.floor(face.descent * scale) +
    Math.ceil(face.gap * scale) +
    1;
  return {
    lineHeight: Math.max(1, lineHeight),
    paragraphs: new ParagraphLayoutCache(),
    width(text) {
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
    },
  };
}
