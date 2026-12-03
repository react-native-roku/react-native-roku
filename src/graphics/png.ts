import { RokuHostError } from "../scene/sceneGraph.types";
const table = new Uint32Array(256);
for (let index = 0; index < 256; index++) {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  table[index] = value >>> 0;
}
function crc(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (let index = 0; index < bytes.length; index++)
    value = table[(value ^ bytes[index]) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}
function u32(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}
function chunk(name: string, data: Uint8Array): Uint8Array {
  const payload = new Uint8Array(data.length + 4),
    result = new Uint8Array(data.length + 12);
  payload.set(Array.from(name, (char) => char.charCodeAt(0)));
  payload.set(data, 4);
  result.set(u32(data.length));
  result.set(payload, 4);
  result.set(u32(crc(payload)), data.length + 8);
  return result;
}
// The PNG scanlines retain their exact bytes. Use fixed DEFLATE matches (RFC 1951 §3.2.6) only
// for long zero runs and preserve stored blocks for the remaining data.
function deflateZeroRuns(raw: Uint8Array): Uint8Array | undefined {
  const words = new Uint32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4));
  const next = (start: number): [number, number] | undefined => {
    for (let index = start; index < words.length;) {
      if (words[index] !== 0) {
        index++;
        continue;
      }
      const begin = index++;
      while (index < words.length && words[index] === 0) index++;
      if (index - begin >= 128) return [begin, index];
    }
  };
  let run = next(0);
  if (!run) return;
  const out = new Uint8Array(raw.length + 5 * (Math.ceil(raw.length / 65535) + 1));
  let cursor = 0,
    held = 0,
    count = 0;
  const bits = (value: number, size: number) => {
    held |= value << count;
    count += size;
    if (count >= 8) {
      out[cursor++] = held & 255;
      held >>>= 8;
      count -= 8;
    }
  };
  const align = () => {
    if (count) bits(0, 8 - count);
  };
  const header = (length: number, final = false) => {
    bits(final ? 1 : 0, 3);
    align();
    out[cursor++] = length & 255;
    out[cursor++] = length >>> 8;
    out[cursor++] = ~length & 255;
    out[cursor++] = (~length >>> 8) & 255;
  };
  const plain = (from: number, to: number) => {
    for (; from < to;) {
      const size = Math.min(65535, to - from);
      header(size);
      out.set(raw.subarray(from, from + size), cursor);
      from += size;
      cursor += size;
    }
  };
  let from = 0;
  do {
    const [begin, end] = run;
    plain(from, begin * 4);
    bits(2, 3); // Nonfinal block with fixed Huffman codes.
    bits(0x0c, 8); // First zero literal.
    let remaining = (end - begin) * 4 - 1;
    while (remaining >= 258) {
      bits(0xa3, 8); // Length 258, fixed symbol 285.
      bits(0, 5); // Copy the preceding zero with distance one.
      remaining -= 258;
    }
    while (remaining-- > 0) bits(0x0c, 8);
    bits(0, 7); // Fixed end-of-block symbol 256.
    from = end * 4;
    run = next(end);
  } while (run);
  plain(from, raw.length);
  header(0, true);
  return out.subarray(0, cursor);
}
/** Portable RGBA PNG writer using bounded DEFLATE blocks; no eval, Buffer or native codec. */
export function rgbaPng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  if (
    ![width, height].every((value) => Number.isInteger(value) && value > 0 && value <= 2048) ||
    rgba.length !== width * height * 4
  )
    throw new RokuHostError("C04_PNG", "Invalid RGBA bitmap geometry");
  const stride = width * 4,
    raw = new Uint8Array((stride + 1) * height);
  for (let row = 0; row < height; row++)
    raw.set(rgba.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);
  return pngFromScanlines(width, height, raw, 6, []);
}

/** Each palette entry is white. Its index is the amount of opacity lost at that pixel. */
export function whiteAlphaMaskPng(
  width: number,
  height: number,
  scanlines: Uint8Array,
): Uint8Array {
  const palette = new Uint8Array(256 * 3).fill(255);
  const alpha = Uint8Array.from({ length: 256 }, (_, index) => 255 - index);
  return pngFromScanlines(width, height, scanlines, 3, [
    chunk("PLTE", palette),
    chunk("tRNS", alpha),
  ]);
}

function pngFromScanlines(
  width: number,
  height: number,
  raw: Uint8Array,
  colorType: number,
  palette: readonly Uint8Array[],
): Uint8Array {
  const packed = deflateZeroRuns(raw);
  const blocks = Math.ceil(raw.length / 65535);
  const zlib = new Uint8Array(2 + (packed?.length ?? blocks * 5 + raw.length) + 4);
  zlib.set([0x78, 0x01]);
  let cursor = 2,
    a = 1,
    b = 0;
  if (packed) {
    zlib.set(packed, cursor);
    cursor += packed.length;
  } else {
    for (let start = 0; start < raw.length; start += 65535) {
      const length = Math.min(65535, raw.length - start);
      zlib.set(
        [
          start + length === raw.length ? 1 : 0,
          length & 255,
          length >>> 8,
          ~length & 255,
          (~length >>> 8) & 255,
        ],
        cursor,
      );
      cursor += 5;
      zlib.set(raw.subarray(start, start + length), cursor);
      cursor += length;
    }
  }
  // Adler-32 can reduce both sums once per group while keeping them exact.
  for (let start = 0; start < raw.length; start += 2048) {
    const end = Math.min(start + 2048, raw.length);
    for (let index = start; index < end; index++) {
      a += raw[index];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  zlib.set(u32(((b << 16) | a) >>> 0), cursor);
  const chunks = [
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", Uint8Array.from([...u32(width), ...u32(height), 8, colorType, 0, 0, 0])),
    ...palette,
    chunk("IDAT", zlib),
    chunk("IEND", new Uint8Array()),
  ];
  const result = new Uint8Array(chunks.reduce((sum, value) => sum + value.length, 0));
  cursor = 0;
  for (const value of chunks) {
    result.set(value, cursor);
    cursor += value.length;
  }
  return result;
}
