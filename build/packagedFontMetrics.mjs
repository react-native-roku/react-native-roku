import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { characterMap, readFontTables } from "./openType.mjs";
import { labelPairAdvances } from "./labelPairAdvances.mjs";

export function extractFontMetrics(bytes, name = "unnamed font") {
  const tables = readFontTables(bytes);
  const head = tables.get("head");
  const hhea = tables.get("hhea");
  const hmtx = tables.get("hmtx");
  const units = head.u16(18);
  const ascent = hhea.i16(4);
  const descent = hhea.i16(6);
  const gap = hhea.i16(8);
  const glyphs = tables.get("maxp").u16(4);
  const advances = hhea.u16(34);
  if (units < 16 || units > 16384 || ascent <= descent || !advances || advances > glyphs)
    throw Error("Invalid OpenType horizontal metrics");
  const mapping = characterMap(tables.get("cmap"));
  const advance = (glyph) => {
    if (glyph >= glyphs) throw Error("Invalid glyph in the Unicode character map");
    return hmtx.u16(Math.min(glyph, advances - 1) * 4);
  };
  // A string stores one unsigned 16-bit design advance per code point. Keep
  // ASCII direct and concatenate only contiguous runs in the sparse tail.
  const missing = advance(0);
  const ascii = Array.from({ length: 128 }, (_, cp) =>
    String.fromCharCode(advance(mapping.get(cp) ?? 0)),
  ).join("");
  const ranges = [];
  let previous = -2;
  for (const [cp, glyph] of mapping) {
    if (cp < 128) continue;
    if (cp !== previous + 1) ranges.push([cp, ""]);
    ranges[ranges.length - 1][1] += String.fromCharCode(advance(glyph));
    previous = cp;
  }
  const metrics = { units, ascent, descent, gap, missing, ascii, ranges };
  try {
    const pairAdvances = labelPairAdvances(tables.get("GPOS"), mapping);
    if (pairAdvances) metrics.pairAdvances = pairAdvances;
  } catch (error) {
    console.warn(
      `react-native-roku: could not read kerning for ${name}. Using basic advance widths.`,
      error.message,
    );
  }
  return metrics;
}

/** Use the final bytes, including derived tabular and dependency icon faces. */
export function packagedFontMetrics(assets) {
  const faces = Object.create(null);
  const parsed = new Map();
  for (const [family, path] of Object.entries(assets)) {
    if (!parsed.has(path)) {
      try {
        parsed.set(path, extractFontMetrics(readFileSync(path), `${family} (${basename(path)})`));
      } catch {
        // The physical face still paints. The direct runtime warns once when
        // the app actually measures a face for which it must estimate.
        parsed.set(path, null);
      }
    }
    const face = parsed.get(path);
    if (face) faces[family] = face;
  }
  return faces;
}

// The SDK emits non-ASCII literals as six-byte escapes. For long runs of
// advances a list of decimal widths is smaller. Bound the number of arguments
// passed to fromCharCode and leave large contiguous scripts intact.
function encodeRanges(ranges) {
  if (
    !Array.isArray(ranges) ||
    ranges.some(
      (range) => !Array.isArray(range) || range.length !== 2 || typeof range[1] !== "string",
    )
  )
    return ranges;
  const packed = ranges.map(([start, widths]) => {
    if (widths.length > 1024) return [start, widths];
    const units = Array.from({ length: widths.length }, (_, i) => widths.charCodeAt(i));
    return [start, units];
  });
  const source = JSON.stringify(packed);
  const literalSize = (text) => JSON.stringify(text).replace(/[^ -~]/g, "......").length;
  return literalSize(source) + 512 < literalSize(ranges) ? source : ranges;
}

/** Generate a mount expression. Keep non-ASCII data out of the initial JSON
 * parse. Each face restores its own original ranges once, on the first lookup. */
export function optionsSource(options) {
  if (!Object.keys(options).length) return "{}";
  const metrics = options.packagedFontMetrics;
  const packed = [];
  if (metrics && typeof metrics === "object" && !Array.isArray(metrics)) {
    const faces = Object.create(null);
    for (const [name, face] of Object.entries(metrics)) {
      if (!Array.isArray(face?.ranges))
        return `JSON.parse(${JSON.stringify(JSON.stringify(options))})`;
      const ranges = encodeRanges(face.ranges);
      // Store the blobs separately so startup need not scan their contents.
      faces[name] = {
        ...face,
        ranges: typeof ranges === "string" ? packed.push(ranges) - 1 : ranges,
      };
    }
    if (packed.length) options = { ...options, packagedFontMetrics: faces };
  }
  const parsed = `JSON.parse(${JSON.stringify(JSON.stringify(options))})`;
  if (!packed.length) return parsed;
  return `((options) => {
    const packed = ${JSON.stringify(packed)};
    const metrics = options.packagedFontMetrics;
    for (const name of Object.keys(metrics)) {
      const face = metrics[name];
      if (typeof face.ranges !== "number") continue;
      const data = packed[face.ranges];
      Object.defineProperty(face, "ranges", { get() {
        const ranges = JSON.parse(String(data));
        for (const range of ranges) {
          if (typeof range[1] !== "string") range[1] = String.fromCharCode(...range[1]);
        }
        Object.defineProperty(face, "ranges", {value:ranges, writable:true});
        return ranges;
      }});
    }
    return options;
  })(${parsed})`;
}
