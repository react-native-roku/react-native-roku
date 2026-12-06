const asciiStart = 0x20;
const asciiEnd = 0x7e;

function record(table, list, tag) {
  for (let i = 0; i < table.u16(list); i++) {
    const offset = list + 2 + i * 6;
    if (table.range(offset, 4).toString("ascii") === tag) return list + table.u16(offset + 4);
  }
}

function kerningLookups(table) {
  const scripts = table.u16(4);
  const script = record(table, scripts, "latn") ?? record(table, scripts, "DFLT");
  if (script === undefined) return [];
  const languageOffset = table.u16(script);
  if (languageOffset === 0) return [];
  const language = script + languageOffset;
  const features = table.u16(6);
  const lookups = table.u16(8);
  const indices = new Set();
  for (let i = 0; i <= table.u16(language + 4); i++) {
    // Read the required feature first, then the default language's features.
    const index = table.u16(language + (i === 0 ? 2 : 4 + i * 2));
    if (index >= table.u16(features)) continue;
    const entry = features + 2 + index * 6;
    if (table.range(entry, 4).toString("ascii") !== "kern") continue;
    const feature = features + table.u16(entry + 4);
    for (let j = 0; j < table.u16(feature + 2); j++) {
      const index = table.u16(feature + 4 + j * 2);
      if (index < table.u16(lookups)) indices.add(index);
    }
  }
  return [...indices]
    .sort((a, b) => a - b)
    .map((index) => lookups + table.u16(lookups + 2 + 2 * index));
}

function sortedRecord(table, start, count, stride, glyph, ranged = false) {
  let low = 0;
  let high = count - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const offset = start + mid * stride;
    if (glyph < table.u16(offset)) high = mid - 1;
    else if (glyph > table.u16(offset + (ranged ? 2 : 0))) low = mid + 1;
    else return mid;
  }
  return -1;
}

function coverageIndex(table, offset, glyph) {
  const format = table.u16(offset);
  const count = table.u16(offset + 2);
  if (format === 1) return sortedRecord(table, offset + 4, count, 2, glyph);
  if (format !== 2) return -1;
  const index = sortedRecord(table, offset + 4, count, 6, glyph, true);
  if (index < 0) return -1;
  const range = offset + 4 + 6 * index;
  return table.u16(range + 4) + glyph - table.u16(range);
}

function glyphClass(table, offset, glyph) {
  const format = table.u16(offset);
  if (format === 1) {
    const index = glyph - table.u16(offset + 2);
    return index >= 0 && index < table.u16(offset + 4) ? table.u16(offset + 6 + 2 * index) : 0;
  }
  if (format !== 2) return 0;
  const index = sortedRecord(table, offset + 4, table.u16(offset + 2), 6, glyph, true);
  return index < 0 ? 0 : table.u16(offset + 8 + 6 * index);
}

function lookupSubtables(table, lookup) {
  const type = table.u16(lookup);
  const subtables = [];
  for (let i = 0; i < table.u16(lookup + 4); i++) {
    let offset = lookup + table.u16(lookup + 6 + 2 * i);
    // Horizontal pair adjustments can be stored in an extension lookup.
    if (type === 9 && table.u16(offset) === 1 && table.u16(offset + 2) === 2)
      offset += table.u32(offset + 4);
    else if (type !== 2) continue;
    // This estimate uses a single xAdvance on the first printable ASCII glyph.
    if (table.u16(offset + 4) === 4 && table.u16(offset + 6) === 0) subtables.push(offset);
  }
  return subtables;
}

function pairAdjustment(table, offset, first, second) {
  const coverage = coverageIndex(table, offset + table.u16(offset + 2), first);
  if (coverage < 0) return;
  const format = table.u16(offset);
  if (format === 1 && coverage < table.u16(offset + 8)) {
    const pairs = offset + table.u16(offset + 10 + 2 * coverage);
    const index = sortedRecord(table, pairs + 2, table.u16(pairs), 4, second);
    if (index >= 0) return table.i16(pairs + 4 + 4 * index);
  } else if (format === 2) {
    const left = glyphClass(table, offset + table.u16(offset + 8), first);
    const right = glyphClass(table, offset + table.u16(offset + 10), second);
    const columns = table.u16(offset + 14);
    if (left < table.u16(offset + 12) && right < columns)
      return table.i16(offset + 16 + 2 * (left * columns + right));
  }
}

export function labelPairAdvances(table, mapping, advance) {
  if (!table) return;
  const lookups = kerningLookups(table).map((lookup) => lookupSubtables(table, lookup));
  const result = {};
  const glyphs = [];
  for (let code = asciiStart; code <= asciiEnd; code++) {
    const glyph = mapping.get(code);
    if (glyph !== undefined) glyphs.push([code, glyph]);
  }
  for (const [left, first] of glyphs) {
    for (const [right, second] of glyphs) {
      let adjustment = 0;
      for (const subtables of lookups) {
        for (const offset of subtables) {
          const value = pairAdjustment(table, offset, first, second);
          if (value === undefined) continue;
          adjustment += value;
          break;
        }
      }
      if (adjustment !== 0) (result[left] ??= {})[right] = advance(first) + adjustment;
    }
  }
  if (Object.keys(result).length) return result;
}
