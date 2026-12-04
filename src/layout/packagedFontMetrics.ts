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
  for (let i = 0; i < ascii.length; i++) {
    const advance = face.ascii.charCodeAt(i) * scale;
    ascii[i] = advance;
    labelAscii[i] = advance + halfSubpixel;
  }
  const space = 0x20;
  ascii[space] = labelAscii[space];
  // Keep the native line's top and bottom on whole physical pixels. The
  // extra edge pixel matches the SDK's measured Inter line boxes at both
  // display densities. A Label can suppress a line if its box is shorter.
  const lineHeight =
    Math.ceil(face.ascent * scale) -
    Math.floor(face.descent * scale) +
    Math.ceil(face.gap * scale) +
    1;
  function widthOf(text: string, advances = ascii, bias = 0) {
    let width = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 128) width += advances[code];
      else {
        const scalar = text.codePointAt(i)!;
        width += Math.floor(unicodeAdvance(face, scalar) * scale + bias);
        if (scalar > 0xffff) i++;
      }
    }
    return width;
  }
  return {
    lineHeight: Math.max(1, lineHeight),
    paragraphs: new ParagraphLayoutCache(),
    width: widthOf,
    labelWidth: (text) => widthOf(text, labelAscii, halfSubpixel),
  };
}
