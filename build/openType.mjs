// Bounded readers shared by packaged metrics and static tabular-figure derivation.
function requireValue(value, message) {
  if (!value) throw Error(`C04_FONT_VARIANT_BUILD: ${message}`);
}

function tableReader(bytes) {
  const range = (offset, length) => {
    requireValue(
      Number.isSafeInteger(offset) &&
        Number.isSafeInteger(length) &&
        offset >= 0 &&
        length >= 0 &&
        offset + length <= bytes.length,
      "Font table is truncated",
    );
    return bytes.subarray(offset, offset + length);
  };
  return {
    bytes,
    range,
    u16: (offset) => range(offset, 2).readUInt16BE(),
    i16: (offset) => range(offset, 2).readInt16BE(),
    u32: (offset) => range(offset, 4).readUInt32BE(),
  };
}
export function isStandaloneOpenType(bytes) {
  return bytes.length >= 4 && [0x00010000, 0x4f54544f].includes(bytes.readUInt32BE(0));
}

export function readFontTables(input) {
  requireValue(
    input instanceof Uint8Array && input.length >= 12 && input.length <= 32 * 1024 * 1024,
    "Use a bounded static TrueType font",
  );
  const font = tableReader(Buffer.from(input));
  requireValue(isStandaloneOpenType(font.bytes), "Expected standalone OpenType tables");
  const tables = new Map();
  const count = font.u16(4);
  requireValue(count > 0 && count <= 256, "Invalid font table count");
  for (let i = 0; i < count; i++) {
    const offset = 12 + i * 16,
      tag = font.range(offset, 4).toString("ascii");
    requireValue(!tables.has(tag), "Duplicate font table");
    tables.set(tag, tableReader(font.range(font.u32(offset + 8), font.u32(offset + 12))));
  }
  return tables;
}
export function characterMap(cmap, rejectVariationSelectors = false) {
  const candidates = [];
  for (let i = 0; i < cmap.u16(2); i++) {
    const entry = 4 + 8 * i,
      platform = cmap.u16(entry),
      encoding = cmap.u16(entry + 2),
      offset = cmap.u32(entry + 4);
    if (platform !== 0 && !(platform === 3 && [1, 10].includes(encoding))) continue;
    const format = cmap.u16(offset);
    requireValue(
      !rejectVariationSelectors || format !== 14,
      "Variation selector mappings require a reviewed derivation profile",
    );
    if ([4, 12].includes(format)) candidates.push({ offset, format });
  }
  candidates.sort((a, b) => b.format - a.format);
  requireValue(candidates.length, "A Unicode format 4 or 12 character map is required");
  const { offset: base, format } = candidates[0],
    result = new Map();
  const put = (cp, glyph) => {
    requireValue(cp <= 0x10ffff && glyph >= 0 && glyph <= 0xffff, "Invalid Unicode/glyph mapping");
    if (glyph) result.set(cp, glyph);
  };
  if (format === 12) {
    const count = cmap.u32(base + 12);
    requireValue(count <= 0x110000, "Character map exceeds the Unicode budget");
    let previous = -1;
    for (let i = 0; i < count; i++) {
      const p = base + 16 + 12 * i,
        first = cmap.u32(p),
        last = cmap.u32(p + 4),
        glyph = cmap.u32(p + 8);
      requireValue(
        first > previous && last >= first && last <= 0x10ffff,
        "Unordered character map ranges",
      );
      for (let cp = first; cp <= last; cp++) put(cp, glyph + cp - first);
      previous = last;
    }
  } else {
    const count = cmap.u16(base + 6) / 2;
    requireValue(Number.isInteger(count) && count > 0, "Invalid character map segments");
    const ends = base + 14,
      starts = ends + 2 * count + 2,
      deltas = starts + 2 * count,
      offsets = deltas + 2 * count;
    let previous = -1;
    for (let i = 0; i < count; i++) {
      const first = cmap.u16(starts + i * 2),
        last = cmap.u16(ends + i * 2),
        delta = cmap.i16(deltas + i * 2),
        offset = cmap.u16(offsets + i * 2);
      requireValue(first > previous && last >= first, "Unordered character map segments");
      for (let cp = first; cp <= last && cp < 0xffff; cp++) {
        const glyph = offset ? cmap.u16(offsets + i * 2 + offset + 2 * (cp - first)) : cp;
        put(cp, offset && !glyph ? 0 : (glyph + delta) & 0xffff);
      }
      previous = last;
    }
  }
  return result;
}
