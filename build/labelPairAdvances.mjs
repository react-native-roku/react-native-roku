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

function distinctClasses(signatures) {
  const indices = new Map();
  const representatives = [];
  const classes = signatures.map((signature, index) => {
    if (!indices.has(signature)) {
      indices.set(signature, representatives.length);
      representatives.push(index);
    }
    return indices.get(signature);
  });
  return { classes, representatives };
}

function compactAdjustments(matrix) {
  const encode = (values) => String.fromCharCode(...values.map((value) => value + asciiStart));
  const left = distinctClasses(matrix.map((row) => row.join(",")));
  const rowClasses = left.representatives.map((row) => matrix[row]);
  const columns = matrix[0].map((_, col) => rowClasses.map((row) => row[col]));
  const right = distinctClasses(columns.map((col) => col.join(",")));
  // Put active columns first so each row can drop more trailing zeroes.
  const byActivity = right.representatives
    .map((col, index) => ({
      col,
      index,
      pairs: columns[col].filter(Boolean).length,
    }))
    .sort((a, b) => b.pairs - a.pairs);
  const indicesByColumn = [];
  for (const [position, { index }] of byActivity.entries()) indicesByColumn[index] = position;
  const frequencies = new Map();
  for (const row of rowClasses)
    for (const col of right.representatives) {
      const value = row[col];
      if (value !== 0) frequencies.set(value, (frequencies.get(value) ?? 0) + 1);
    }
  if (frequencies.size === 0) return;
  const adjustments = [
    0,
    ...[...frequencies.keys()].sort((a, b) => frequencies.get(b) - frequencies.get(a)),
  ];
  const indices = new Map(adjustments.map((value, i) => [value, i]));
  const rows = rowClasses.map((row) => {
    const values = byActivity.map(({ col }) => indices.get(row[col]));
    const first = values.findIndex(Boolean);
    if (first < 0) return "";
    return encode([first, ...values.slice(first, values.findLastIndex(Boolean) + 1)]);
  });
  return {
    left: encode(left.classes),
    right: encode(right.classes.map((column) => indicesByColumn[column])),
    rows,
    adjustments,
  };
}

export function labelPairAdvances(table, mapping) {
  if (!table) return;
  const lookups = kerningLookups(table).map((lookup) => lookupSubtables(table, lookup));
  if (!lookups.length) return;
  const glyphs = Array.from({ length: asciiEnd - asciiStart + 1 }, (_, i) =>
    mapping.get(asciiStart + i),
  );
  const matrix = glyphs.map((first) =>
    glyphs.map((second) => {
      if (first === undefined || second === undefined) return 0;
      let adjustment = 0;
      for (const subtables of lookups) {
        for (const offset of subtables) {
          const value = pairAdjustment(table, offset, first, second);
          if (value === undefined) continue;
          adjustment += value;
          break;
        }
      }
      return adjustment;
    }),
  );
  return compactAdjustments(matrix);
}
