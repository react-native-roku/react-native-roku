/** UTF-8 bytes for device encryption, independent of optional firmware TextEncoder globals. */
const leadBits = [0, 0, 0xc0, 0xe0, 0xf0] as const;

function scalar(character: string): number {
  const point = character.codePointAt(0)!;
  return point >= 0xd800 && point <= 0xdfff ? 0xfffd : point;
}

function byteWidth(point: number): number {
  if (point < 0x80) return 1;
  if (point < 0x800) return 2;
  if (point < 0x10000) return 3;
  return 4;
}

function writeScalar(bytes: number[] | Uint8Array, offset: number, point: number, width: number) {
  for (let index = width - 1; index > 0; index--) {
    bytes[offset + index] = 0x80 | (point & 0x3f);
    point >>= 6;
  }
  bytes[offset] = point | leadBits[width];
}

export function encodeUtf8(value: string): Uint8Array {
  const bytes: number[] = [];
  for (const character of value) {
    const point = scalar(character);
    writeScalar(bytes, bytes.length, point, byteWidth(point));
  }
  return new Uint8Array(bytes);
}

export class PortableTextEncoder {
  get encoding(): "utf-8" {
    return "utf-8";
  }
  encode(source = ""): Uint8Array {
    return encodeUtf8(`${source}`);
  }
  encodeInto(source: string, destination: Uint8Array): TextEncoderEncodeIntoResult {
    if (!(destination instanceof Uint8Array))
      throw new TypeError("TextEncoder.encodeInto requires a Uint8Array destination");
    let read = 0;
    let written = 0;
    for (const character of `${source}`) {
      const point = scalar(character);
      const width = byteWidth(point);
      if (written + width > destination.length) break;
      writeScalar(destination, written, point, width);
      read += character.length;
      written += width;
    }
    return { read, written };
  }
}

export function decodeUtf8(bytes: Uint8Array): string {
  let result = "";
  for (let index = 0; index < bytes.length;) {
    const first = bytes[index++];
    let point = first,
      count = 0,
      minimum = 0;
    if (first >= 0xc2 && first <= 0xdf) {
      count = 1;
      point = first & 0x1f;
      minimum = 0x80;
    } else if (first >= 0xe0 && first <= 0xef) {
      count = 2;
      point = first & 0x0f;
      minimum = 0x800;
    } else if (first >= 0xf0 && first <= 0xf4) {
      count = 3;
      point = first & 7;
      minimum = 0x10000;
    } else if (first >= 0x80) throw new Error("Invalid UTF-8 credential bytes");
    for (let next = 0; next < count; next++) {
      const byte = bytes[index++];
      if (byte == null || (byte & 0xc0) !== 0x80) throw new Error("Invalid UTF-8 credential bytes");
      point = (point << 6) | (byte & 0x3f);
    }
    if (point < minimum || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff))
      throw new Error("Invalid UTF-8 credential bytes");
    result += String.fromCodePoint(point);
  }
  return result;
}
export const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
export function fromHex(value: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})*$/i.test(value)) throw new Error("Invalid encrypted credential encoding");
  return new Uint8Array(value.match(/../g)?.map((pair) => parseInt(pair, 16)) ?? []);
}
