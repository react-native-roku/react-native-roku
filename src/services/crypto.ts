import { nativeDeviceServices } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";
import { encodeBase64 } from "./base64";
import { sha1 } from "./sha1";
import { sha256 } from "./sha256";
import { encodeUtf8, toHex } from "./utf8";
export const randomUUID = () => nativeDeviceServices().randomUUID();
export function getRandomBytes(length: number): Uint8Array {
  if (!Number.isSafeInteger(length) || length < 0 || length > 65_536)
    throw new RokuHostError(
      "C21_RANDOM_LENGTH",
      "Secure random requests must be within 0..65536 bytes",
    );
  const result = nativeDeviceServices().randomBytes(length);
  if (!(result instanceof Uint8Array) || result.length !== length)
    throw new RokuHostError(
      "C21_RANDOM_HOST",
      "The native random port returned an invalid byte count",
    );
  return result;
}
export const getRandomBytesAsync = async (length: number) => getRandomBytes(length);

type IntegerArray =
  Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array | Uint8ClampedArray;
/** Fills an integer typed array with strong random bytes and returns it, as `expo-crypto` does. */
export function getRandomValues<T extends IntegerArray>(array: T): T {
  if (array.byteLength > 65_536)
    throw new RokuHostError(
      "C21_RANDOM_LENGTH",
      "Secure random requests must be within 0..65536 bytes",
    );
  if (array.byteLength)
    new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(
      getRandomBytes(array.byteLength),
    );
  return array;
}

export enum CryptoDigestAlgorithm {
  SHA1 = "SHA-1",
  SHA256 = "SHA-256",
  SHA384 = "SHA-384",
  SHA512 = "SHA-512",
  MD2 = "MD2",
  MD4 = "MD4",
  MD5 = "MD5",
}
export enum CryptoEncoding {
  HEX = "hex",
  BASE64 = "base64",
}
export interface CryptoDigestOptions {
  encoding?: CryptoEncoding | "hex" | "base64";
}

function hash(algorithm: CryptoDigestAlgorithm | string, data: Uint8Array): Uint8Array {
  // Only the hashes written here are computed. A digest that is not computed throws: an app
  // would sign or verify with whatever came back.
  if (algorithm === CryptoDigestAlgorithm.SHA256) return sha256(data);
  if (algorithm === CryptoDigestAlgorithm.SHA1) return sha1(data);
  throw new RokuHostError(
    "C21_DIGEST",
    `Roku computes SHA-1 and SHA-256 digests; ${String(algorithm)} is not available`,
  );
}
/** The digest of text as hex (default) or base64, for SHA-1 and SHA-256. */
export async function digestStringAsync(
  algorithm: CryptoDigestAlgorithm | string,
  data: string,
  options: CryptoDigestOptions = {},
): Promise<string> {
  const bytes = hash(algorithm, encodeUtf8(data));
  return options.encoding === "base64" ? encodeBase64(bytes) : toHex(bytes);
}
/** The digest of bytes as an ArrayBuffer, for SHA-1 and SHA-256. */
export async function digest(
  algorithm: CryptoDigestAlgorithm | string,
  data: ArrayBuffer | ArrayBufferView,
): Promise<ArrayBuffer> {
  const bytes =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const out = hash(algorithm, bytes);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

export * from "../compatibility/crypto";
