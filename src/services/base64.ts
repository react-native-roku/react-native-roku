import { RokuHostError } from "../scene/sceneGraph.types";
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const digits = new Int8Array(128).fill(-1);
for (let digit = 0; digit < alphabet.length; digit++) digits[alphabet.charCodeAt(digit)] = digit;
export function encodeBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  let part = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index],
      b = bytes[index + 1],
      c = bytes[index + 2],
      value = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    part +=
      alphabet[value >>> 18] +
      alphabet[(value >>> 12) & 63] +
      (b == null ? "=" : alphabet[(value >>> 6) & 63]) +
      (c == null ? "=" : alphabet[value & 63]);
    if (part.length >= 8192) {
      chunks.push(part);
      part = "";
    }
  }
  chunks.push(part);
  return chunks.join("");
}
export function decodeBase64(
  value: string,
  allowNoncanonicalPadding = false,
): Uint8Array<ArrayBuffer> {
  if (value.length % 4)
    throw new RokuHostError("C04_RASTER_ENCODING", "Invalid raster base64 encoding");
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const result = new Uint8Array((value.length / 4) * 3 - padding);
  const completeLength = padding ? value.length - 4 : value.length;
  let cursor = 0;
  for (let index = 0; index < completeLength; index += 4) {
    const a = digits[value.charCodeAt(index)] ?? -1,
      b = digits[value.charCodeAt(index + 1)] ?? -1,
      c = digits[value.charCodeAt(index + 2)] ?? -1,
      d = digits[value.charCodeAt(index + 3)] ?? -1;
    if ((a | b | c | d) < 0)
      throw new RokuHostError("C04_RASTER_ENCODING", "Invalid raster base64 encoding");
    result[cursor++] = (a << 2) | (b >>> 4);
    result[cursor++] = (b << 4) | (c >>> 2);
    result[cursor++] = (c << 6) | d;
  }
  if (padding) {
    const a = digits[value.charCodeAt(completeLength)] ?? -1,
      b = digits[value.charCodeAt(completeLength + 1)] ?? -1,
      c = padding === 1 ? (digits[value.charCodeAt(completeLength + 2)] ?? -1) : 0;
    if ((a | b | c) < 0)
      throw new RokuHostError("C04_RASTER_ENCODING", "Invalid raster base64 encoding");
    if (!allowNoncanonicalPadding && ((padding === 2 && b & 15) || (padding === 1 && c & 3)))
      throw new RokuHostError("C04_RASTER_ENCODING", "Noncanonical raster base64 padding");
    result[cursor++] = (a << 2) | (b >>> 4);
    if (padding === 1) result[cursor] = (b << 4) | (c >>> 2);
  }
  return result;
}
