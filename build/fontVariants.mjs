import { readFontTables, characterMap } from "./openType.mjs";
import { packagedFontMetrics } from "./packagedFontMetrics.mjs";
import { environmentPerformanceOptions } from "./performanceOptions.mjs";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fontVariantFamily } from "../src/layout/fontVariants.mjs";
import { prepareFontFamilies } from "../src/layout/fontFaces.mjs";
import { lightbulbGlyph } from "./lightbulbGlyph.mjs";

// OpenType: https://learn.microsoft.com/en-us/typography/opentype/spec/gsub
// https://learn.microsoft.com/en-us/typography/opentype/spec/cmap
// This deliberately bounded derivative handles static TrueType single-glyph
// tnum substitutions. Contextual shaping/variable fonts need a different owner.
const fail = (message) => {
  throw Error(`C04_FONT_VARIANT_BUILD: ${message}`);
};
const requireValue = (value, message) => {
  if (!value) fail(message);
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
function coverage(table, base) {
  const format = table.u16(base),
    count = table.u16(base + 2),
    result = [];
  if (format === 1) for (let i = 0; i < count; i++) result.push(table.u16(base + 4 + 2 * i));
  else if (format === 2)
    for (let i = 0; i < count; i++) {
      const p = base + 4 + i * 6,
        first = table.u16(p),
        last = table.u16(p + 2);
      requireValue(
        first <= last && table.u16(p + 4) === result.length,
        "Invalid feature coverage range",
      );
      for (let glyph = first; glyph <= last; glyph++) result.push(glyph);
      requireValue(result.length <= 65536, "Feature coverage exceeds glyph budget");
    }
  else fail("Unsupported feature coverage format");
  requireValue(
    result.every((value, index) => index === 0 || value > result[index - 1]),
    "Unordered feature coverage",
  );
  return result;
}
function tabularLookups(gsub) {
  requireValue(gsub.u16(0) === 1, "Unsupported GSUB version");
  requireValue(
    gsub.u16(2) === 0 || (gsub.u16(2) === 1 && gsub.u32(10) === 0),
    "Conditional feature variations require review",
  );
  const features = gsub.u16(6),
    lookups = gsub.u16(8),
    indexes = new Set();
  let profile;
  for (let i = 0; i < gsub.u16(features); i++) {
    const p = features + 2 + i * 6;
    if (gsub.range(p, 4).toString("ascii") !== "tnum") continue;
    const f = features + gsub.u16(p + 4);
    requireValue(gsub.u16(f) === 0, "Feature parameters require review");
    const selected = Array.from({ length: gsub.u16(f + 2) }, (_, j) => gsub.u16(f + 4 + 2 * j));
    requireValue(
      selected.every((value, index) => index === 0 || value > selected[index - 1]),
      "Unordered feature lookups require review",
    );
    requireValue(
      profile === undefined || profile === JSON.stringify(selected),
      "Language-specific tnum profiles require review",
    );
    profile = JSON.stringify(selected);
    for (const index of selected) indexes.add(index);
  }
  requireValue(indexes.size, "Font has no tnum substitution feature");
  return [...indexes].map((index) => {
    requireValue(index < gsub.u16(lookups), "Feature references an absent lookup");
    const base = lookups + gsub.u16(lookups + 2 + 2 * index),
      kind = gsub.u16(base),
      result = new Map();
    requireValue(gsub.u16(base + 2) === 0, "Filtered/contextual feature lookups are not admitted");
    requireValue(kind === 1 || kind === 7, "Only single-glyph tnum substitutions are admitted");
    for (let i = 0; i < gsub.u16(base + 4); i++) {
      let sub = base + gsub.u16(base + 6 + 2 * i);
      if (kind === 7) {
        requireValue(
          gsub.u16(sub) === 1 && gsub.u16(sub + 2) === 1,
          "Only extension single substitutions are admitted",
        );
        sub += gsub.u32(sub + 4);
      }
      const format = gsub.u16(sub),
        covered = coverage(gsub, sub + gsub.u16(sub + 2));
      requireValue(format === 1 || format === 2, "Unsupported single substitution format");
      if (format === 2)
        requireValue(gsub.u16(sub + 4) === covered.length, "Feature coverage count differs");
      for (const [i, glyph] of covered.entries()) {
        requireValue(!result.has(glyph), "Overlapping feature subtables require review");
        result.set(
          glyph,
          format === 1 ? (glyph + gsub.i16(sub + 4)) & 0xffff : gsub.u16(sub + 6 + 2 * i),
        );
      }
    }
    return result;
  });
}
function encodeCmap(mapping) {
  const entries = [...mapping].sort((a, b) => a[0] - b[0]),
    groups = [];
  for (const [cp, glyph] of entries) {
    const previous = groups.at(-1);
    if (previous && cp === previous[1] + 1 && glyph === previous[2] + cp - previous[0])
      previous[1] = cp;
    else groups.push([cp, cp, glyph]);
  }
  const wide = Buffer.alloc(16 + groups.length * 12);
  wide.writeUInt16BE(12);
  wide.writeUInt32BE(wide.length, 4);
  wide.writeUInt32BE(groups.length, 12);
  groups.forEach((group, i) =>
    group.forEach((value, j) => wide.writeUInt32BE(value, 16 + i * 12 + j * 4)),
  );
  const segments = [];
  for (const [cp, glyph] of entries.filter(([cp]) => cp < 0xffff)) {
    const delta = (glyph - cp) & 0xffff,
      previous = segments.at(-1);
    if (previous && cp === previous[1] + 1 && delta === previous[2]) previous[1] = cp;
    else segments.push([cp, cp, delta]);
  }
  segments.push([0xffff, 0xffff, 1]);
  const n = segments.length,
    narrow = Buffer.alloc(16 + 8 * n);
  requireValue(narrow.length <= 65535, "BMP character map exceeds format 4 capacity");
  narrow.writeUInt16BE(4);
  narrow.writeUInt16BE(narrow.length, 2);
  narrow.writeUInt16BE(n * 2, 6);
  const power = 2 ** Math.floor(Math.log2(n));
  narrow.writeUInt16BE(power * 2, 8);
  narrow.writeUInt16BE(Math.log2(power), 10);
  narrow.writeUInt16BE(n * 2 - power * 2, 12);
  segments.forEach(([first, last, delta], i) => {
    narrow.writeUInt16BE(last, 14 + 2 * i);
    narrow.writeUInt16BE(first, 16 + 2 * n + 2 * i);
    narrow.writeUInt16BE(delta, 16 + 4 * n + 2 * i);
  });
  const header = Buffer.alloc(36);
  header.writeUInt16BE(4, 2);
  [
    [0, 3, 36],
    [0, 4, 36 + narrow.length],
    [3, 1, 36],
    [3, 10, 36 + narrow.length],
  ].forEach(([platform, encoding, offset], i) => {
    header.writeUInt16BE(platform, 4 + 8 * i);
    header.writeUInt16BE(encoding, 6 + 8 * i);
    header.writeUInt32BE(offset, 8 + 8 * i);
  });
  return Buffer.concat([header, narrow, wide]);
}
function renamed(table, family) {
  const format = table.u16(0),
    count = table.u16(2),
    storage = table.u16(4),
    records = [],
    strings = [];
  requireValue(format === 0 || format === 1, "Unsupported font name table format");
  const tagsOffset = 6 + 12 * count;
  const langTags = format === 1 ? table.u16(tagsOffset) : 0;
  const tagRecords =
    format === 1 ? Buffer.from(table.range(tagsOffset, 2 + 4 * langTags)) : Buffer.alloc(0);
  requireValue(tagsOffset + tagRecords.length <= 65535, "Font names exceed header offset budget");
  let total = 0;
  for (let i = 0; i < count; i++) {
    const p = 6 + 12 * i,
      record = Buffer.from(table.range(p, 12)),
      platform = table.u16(p),
      name = table.u16(p + 6);
    let bytes = Buffer.from(table.range(storage + table.u16(p + 10), table.u16(p + 8)));
    if ([1, 3, 4, 6, 16, 18, 21].includes(name)) {
      requireValue([0, 1, 3].includes(platform), "Unknown font name encoding");
      bytes = Buffer.from(family, platform === 1 ? "ascii" : "utf16le");
      if (platform !== 1) bytes.swap16();
    }
    requireValue(total + bytes.length <= 65535, "Font name table exceeds offset budget");
    record.writeUInt16BE(bytes.length, 8);
    record.writeUInt16BE(total, 10);
    total += bytes.length;
    records.push(record);
    strings.push(bytes);
  }
  for (let i = 0; i < langTags; i++) {
    const p = 2 + 4 * i;
    const length = tagRecords.readUInt16BE(p);
    const bytes = table.range(storage + tagRecords.readUInt16BE(p + 2), length);
    requireValue(total + length <= 65535, "Font name table exceeds offset budget");
    tagRecords.writeUInt16BE(total, p + 2);
    total += length;
    strings.push(bytes);
  }
  const header = Buffer.alloc(6);
  header.writeUInt16BE(format, 0);
  header.writeUInt16BE(count, 2);
  header.writeUInt16BE(tagsOffset + tagRecords.length, 4);
  return Buffer.concat([header, ...records, tagRecords, ...strings]);
}
function checksum(bytes) {
  let result = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    let word = 0;
    for (let j = 0; j < 4; j++) word = (word * 256 + (bytes[i + j] ?? 0)) >>> 0;
    result = (result + word) >>> 0;
  }
  return result;
}
function encodeFont(tables, flavor = 0x00010000) {
  const ordered = [...tables]
    .filter(([tag]) => tag !== "DSIG")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const count = ordered.length,
    directory = Buffer.alloc(12 + 16 * count),
    power = 2 ** Math.floor(Math.log2(count));
  directory.writeUInt32BE(flavor);
  directory.writeUInt16BE(count, 4);
  directory.writeUInt16BE(power * 16, 6);
  directory.writeUInt16BE(Math.log2(power), 8);
  directory.writeUInt16BE(count * 16 - power * 16, 10);
  const data = [];
  let offset = directory.length,
    headOffset;
  ordered.forEach(([tag, table], i) => {
    const bytes = Buffer.from(table.bytes ?? table),
      p = 12 + 16 * i;
    if (tag === "head") {
      requireValue(bytes.length >= 54, "Truncated font header");
      bytes.writeUInt32BE(0, 8);
      headOffset = offset;
    }
    directory.write(tag, p, 4, "ascii");
    directory.writeUInt32BE(checksum(bytes), p + 4);
    directory.writeUInt32BE(offset, p + 8);
    directory.writeUInt32BE(bytes.length, p + 12);
    const padding = Buffer.alloc((4 - (bytes.length % 4)) % 4);
    data.push(bytes, padding);
    offset += bytes.length + padding.length;
  });
  const result = Buffer.concat([directory, ...data]);
  result.writeUInt32BE((0xb1b0afba - checksum(result)) >>> 0, headOffset + 8);
  return result;
}

/** Bake the font's real tnum glyph substitution into a renamed static asset.
 * Never changes outlines, advances or license records. No shaping approximation. */
export function deriveTabularFont(input) {
  const tables = readFontTables(input);
  requireValue(input[0] === 0 && input[1] === 1, "Only standalone TrueType outlines are admitted");
  for (const tag of ["cmap", "GSUB", "head", "hhea", "hmtx", "maxp", "name", "glyf", "loca"])
    requireValue(tables.has(tag), `Missing ${tag} table`);
  requireValue(!tables.has("fvar"), "Variable fonts are not admitted");
  const original = characterMap(tables.get("cmap"), true),
    lookups = tabularLookups(tables.get("GSUB"));
  const glyphCount = tables.get("maxp").u16(4),
    mapping = new Map(original);
  for (const [cp, initial] of mapping) {
    let glyph = initial;
    for (const lookup of lookups) glyph = lookup.get(glyph) ?? glyph;
    requireValue(glyph < glyphCount, "Substitution references an absent glyph");
    mapping.set(cp, glyph);
  }
  const metricCount = tables.get("hhea").u16(34),
    metrics = tables.get("hmtx");
  const widths = Array.from({ length: 10 }, (_, i) => {
    const glyph = mapping.get(48 + i);
    requireValue(glyph > 0 && metricCount > 0, "Tabular font needs decimal digit glyphs");
    return metrics.u16(Math.min(glyph, metricCount - 1) * 4);
  });
  requireValue(
    widths.every((width) => width > 0 && width === widths[0]),
    "tnum feature does not yield equal decimal advances",
  );
  const family = `RNRVariant-${hash(input).slice(0, 16)}-tnum`;
  tables.set("cmap", encodeCmap(mapping));
  tables.set("name", renamed(tables.get("name"), family));
  return {
    bytes: encodeFont(tables),
    family,
    sourceSha256: hash(input),
    digitAdvance: widths[0],
    characters: mapping.size,
  };
}

// Inter shares one format 12 subtable across its two full-Unicode encodings.
// Add one group, retaining its original BMP subtable and every existing mapping.
function extendInterCmap(cmap, codepoint, glyph) {
  let wide;
  const count = cmap.u16(2);
  for (let index = 0; index < count; index++) {
    const record = 4 + index * 8;
    const encoding = `${cmap.u16(record)}:${cmap.u16(record + 2)}`;
    const offset = cmap.u32(record + 4);
    if (["0:4", "3:10"].includes(encoding) && cmap.u16(offset) === 12) {
      if (wide !== undefined && wide !== offset) return undefined;
      wide = offset;
    } else if (!["0:3", "3:1"].includes(encoding) || cmap.u16(offset) !== 4) return undefined;
  }
  if (wide === undefined) return undefined;
  const groups = cmap.u32(wide + 12);
  let insert = wide + 16;
  const end = insert + 12 * groups;
  while (insert < end && cmap.u32(insert) < codepoint) insert += 12;
  const group = Buffer.alloc(12);
  group.writeUInt32BE(codepoint, 0);
  group.writeUInt32BE(codepoint, 4);
  group.writeUInt32BE(glyph, 8);
  const result = Buffer.concat([
    cmap.bytes.subarray(0, insert),
    group,
    cmap.bytes.subarray(insert),
  ]);
  result.writeUInt32BE(cmap.u32(wide + 4) + group.length, wide + 4);
  result.writeUInt32BE(groups + 1, wide + 12);
  for (let index = 0; index < count; index++) {
    const record = 8 + index * 8;
    const offset = cmap.u32(record);
    if (offset >= insert) result.writeUInt32BE(offset + group.length, record);
  }
  return result;
}

/** Add a lightbulb to the reviewed static Inter profile. Keeping its existing
 * glyph indices and metrics makes the same packaged face usable by both the
 * native painter and the host and device text measurers. */
function addLightbulbFallback(input, sourceSha256) {
  const tables = readFontTables(input);
  const cmap = tables.get("cmap");
  const mapping = characterMap(cmap);
  const lightbulb = 0x1f4a1;
  if (mapping.has(lightbulb)) return input;
  if (tables.has("fvar") || tables.has("COLR")) return input;
  const head = Buffer.from(tables.get("head").bytes);
  const hhea = Buffer.from(tables.get("hhea").bytes);
  const maxp = Buffer.from(tables.get("maxp").bytes);
  const post = tables.get("post");
  const glyf = tables.get("glyf");
  const loca = tables.get("loca");
  const hmtx = tables.get("hmtx");
  const units = head.readUInt16BE(18);
  const glyphCount = maxp.readUInt16BE(4);
  if (
    head.readInt16BE(50) !== 1 ||
    maxp.readUInt32BE() !== 0x00010000 ||
    post?.u32(0) !== 0x00020000 ||
    post.u16(32) !== glyphCount ||
    units < 16 ||
    units > 16384 ||
    glyphCount >= 65535 ||
    hhea.readUInt16BE(34) !== glyphCount ||
    hmtx?.bytes.length !== 4 * glyphCount ||
    loca?.bytes.length !== 4 * (glyphCount + 1) ||
    loca.u32(4 * glyphCount) !== glyf?.bytes.length
  )
    return input;

  const extended = extendInterCmap(cmap, lightbulb, glyphCount);
  if (!extended) return input;
  const glyph = lightbulbGlyph(units);
  const [left, bottom, right, top] = glyph.bounds;
  const next = Buffer.alloc(4);
  next.writeUInt32BE(glyf.bytes.length + glyph.bytes.length);
  tables.set("glyf", Buffer.concat([glyf.bytes, glyph.bytes]));
  tables.set("loca", Buffer.concat([loca.bytes, next]));

  next.writeUInt16BE(units, 0);
  next.writeInt16BE(left, 2);
  tables.set("hmtx", Buffer.concat([hmtx.bytes, next]));
  hhea.writeUInt16BE(Math.max(hhea.readUInt16BE(10), units), 10);
  hhea.writeInt16BE(Math.min(hhea.readInt16BE(12), left), 12);
  hhea.writeInt16BE(Math.min(hhea.readInt16BE(14), units - right), 14);
  hhea.writeInt16BE(Math.max(hhea.readInt16BE(16), right), 16);
  hhea.writeUInt16BE(glyphCount + 1, 34);
  tables.set("hhea", hhea);
  head.writeInt16BE(Math.min(head.readInt16BE(36), left), 36);
  head.writeInt16BE(Math.min(head.readInt16BE(38), bottom), 38);
  head.writeInt16BE(Math.max(head.readInt16BE(40), right), 40);
  head.writeInt16BE(Math.max(head.readInt16BE(42), top), 42);
  tables.set("head", head);
  maxp.writeUInt16BE(glyphCount + 1, 4);
  maxp.writeUInt16BE(Math.max(maxp.readUInt16BE(6), glyph.points), 6);
  maxp.writeUInt16BE(Math.max(maxp.readUInt16BE(8), glyph.contours), 8);
  tables.set("maxp", maxp);

  const nameEnd = 34 + 2 * glyphCount;
  let lastName = 257;
  for (let offset = 34; offset < nameEnd; offset += 2)
    lastName = Math.max(lastName, post.u16(offset));
  if (lastName >= 65535) return input;
  const postHeader = Buffer.from(post.range(0, nameEnd));
  postHeader.writeUInt16BE(glyphCount + 1, 32);
  const glyphName = Buffer.from("u1F4A1");
  const nameRecord = Buffer.alloc(3);
  nameRecord.writeUInt16BE(lastName + 1);
  nameRecord[2] = glyphName.length;
  tables.set(
    "post",
    Buffer.concat([
      postHeader,
      nameRecord.subarray(0, 2),
      post.bytes.subarray(nameEnd),
      nameRecord.subarray(2),
      glyphName,
    ]),
  );

  tables.set("cmap", extended);
  tables.set("name", renamed(tables.get("name"), `RNRInter-${sourceSha256.slice(0, 16)}-emoji`));
  return encodeFont(tables);
}

function nativeFamilyNames(table) {
  const families = new Set();
  const storage = table.u16(4);
  for (let i = 0; i < table.u16(2); i++) {
    const p = 6 + i * 12;
    if (![1, 16, 21].includes(table.u16(p + 6))) continue;
    const platform = table.u16(p);
    const bytes = table.range(storage + table.u16(p + 10), table.u16(p + 8));
    const family =
      (platform === 0 || platform === 3) && bytes.length % 2 === 0
        ? Buffer.from(bytes).swap16().toString("utf16le")
        : platform === 1
          ? new TextDecoder("macintosh").decode(bytes)
          : "";
    const key = family.trim().toLowerCase();
    if (key) families.add(key);
  }
  return families;
}

function separateItalicFamilies(faces, families) {
  const italic = new Set(
    Object.values(families).flatMap((group) => Object.values(group.italic ?? {})),
  );
  if (!italic.size) return;
  const names = new Map();
  const italicFaces = [];
  for (const face of faces) {
    if (face.features.length || face.bytes.length < 12) continue;
    const flavor = face.bytes.readUInt32BE(0);
    if (flavor !== 0x00010000 && flavor !== 0x4f54544f) continue;
    const tables = readFontTables(face.bytes);
    if (!tables.has("name") || !tables.has("head")) continue;
    const nativeNames = nativeFamilyNames(tables.get("name"));
    if (italic.has(face.family)) italicFaces.push({ face, tables, flavor, nativeNames });
    for (const name of nativeNames) {
      if (!names.has(name)) names.set(name, new Set());
      names.get(name).add(face.sourceSha256);
    }
  }
  for (const { face, tables, flavor, nativeNames } of italicFaces) {
    if (![...nativeNames].some((name) => names.get(name).size > 1)) continue;
    // The native raster registry can reuse the first font under a shared
    // family name even when separate asset URIs are registered. Give the
    // selected italic face its own name and preserve its outlines and metrics.
    const family = `RNRFace-${face.sourceSha256.slice(0, 16)}`;
    tables.set("name", renamed(tables.get("name"), family));
    face.bytes = encodeFont(tables, flavor);
    face.fontFamily = family;
  }
}

/** Prepare ordinary and explicitly requested variant faces in one owned build
 * directory. The Roku SDK refuses two font files with one name from different folders, so
 * a second set (the icon fonts) uses its own `filePrefix`. All sources/derivatives are validated before any font is written. */
export function prepareRokuFontAssets({
  assets,
  readSource = readFileSync,
  families,
  variants = [],
  outputDirectory,
  filePrefix = "font",
  lightbulbFaces = [],
  emitMetrics = environmentPerformanceOptions().engine === "direct",
}) {
  variants ??= [];
  requireValue(
    typeof outputDirectory === "string" && outputDirectory.length > 0,
    "Choose a font output directory",
  );
  fontVariantFamily("validation", variants);
  requireValue(assets && Object.keys(assets).length > 0, "Supply font assets");
  const preparedFamilies = prepareFontFamilies(assets, families);
  const faces = [],
    sources = new Set();
  for (const [index, [family, path]] of Object.entries(assets).entries()) {
    requireValue(family.length > 0 && typeof path === "string", "Use named font file paths");
    const source = resolve(path),
      original = readSource(source),
      sourceSha256 = hash(original);
    const bytes = lightbulbFaces.includes(family)
      ? addLightbulbFallback(original, sourceSha256)
      : original;
    sources.add(source);
    faces.push({
      family,
      file: `${filePrefix}-${index}.ttf`,
      bytes,
      sourceSha256,
      features: [],
    });
    if (variants.length) {
      requireValue(!family.includes("::"), "Variant family namespace is reserved");
      const { family: fontFamily, ...derived } = deriveTabularFont(bytes);
      faces.push({
        family: fontVariantFamily(family, variants),
        file: `${filePrefix}-${index}-tabular-nums.ttf`,
        ...derived,
        sourceSha256,
        features: ["tnum"],
        fontFamily,
      });
    }
  }
  separateItalicFamilies(faces, preparedFamilies);
  for (const face of faces)
    requireValue(
      !sources.has(resolve(outputDirectory, face.file)),
      "Output must not overwrite a font source",
    );
  mkdirSync(outputDirectory, { recursive: true });
  const prepared = faces.map(({ bytes, file, ...face }) => {
    const path = resolve(outputDirectory, file);
    writeFileSync(path, bytes);
    return { ...face, path, sha256: hash(bytes) };
  });
  const paths = Object.fromEntries(prepared.map((face) => [face.family, face.path]));
  if (emitMetrics)
    writeFileSync(
      resolve(outputDirectory, "packaged-advances.js"),
      "export default " + JSON.stringify(packagedFontMetrics(paths)) + ";\n",
    );
  return {
    assets: paths,
    families: preparedFamilies,
    faces: prepared,
  };
}
