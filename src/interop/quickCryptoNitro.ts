import { RokuHostError } from "../scene/sceneGraph.types";
import { getRandomBytes } from "../services/crypto";
import { decodeBase64, encodeBase64 } from "../services/base64";
import { createSha1 } from "../services/sha1";
import { createSha256 } from "../services/sha256";
import type { ShaDigest } from "../services/shaDigest";
import { decodeUtf8, encodeUtf8, fromHex, toHex } from "../services/utf8";

const algorithms = {
  sha1: { create: createSha1, size: 20 },
  sha256: { create: createSha256, size: 32 },
};

function digestAlgorithm(algorithm: string) {
  const name = /^(?:rsa-)?sha-?(1|256)$/i.exec(algorithm)?.[1];
  if (!name) throw new RokuHostError("C21_DIGEST", `Roku cannot compute the digest ${algorithm}`);
  return name === "1" ? algorithms.sha1 : algorithms.sha256;
}

function digestBytes(data: ArrayBuffer | string): Uint8Array {
  if (typeof data === "string") return encodeUtf8(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  throw new TypeError("Digest updates require an ArrayBuffer or string");
}

/** The stateful Nitro interface used by react-native-quick-crypto 1.1.10. */
export class QuickCryptoHash {
  readonly name = "Hash";
  private state?: ShaDigest;
  private size = 0;

  createHash(algorithm: string, outputLength?: number): void {
    this.dispose();
    const { create, size } = digestAlgorithm(algorithm);
    this.checkSize(outputLength, size);
    this.size = size;
    this.state = create();
  }

  private checkSize(length: number | undefined, size: number): void {
    if (length !== undefined && length !== size)
      throw new RokuHostError(
        "C21_DIGEST",
        `This digest requires an output length of ${size} bytes`,
      );
  }

  private active(): ShaDigest {
    if (!this.state)
      throw new RokuHostError(
        "C21_DIGEST",
        "Hash has not been initialized or has already finished",
      );
    return this.state;
  }

  update(data: ArrayBuffer | string): void {
    this.active().update(digestBytes(data));
  }

  digest(): ArrayBuffer {
    const state = this.active();
    this.dispose();
    return state.finish();
  }

  copy(outputLength?: number): QuickCryptoHash {
    const state = this.active();
    this.checkSize(outputLength, this.size);
    const copy = new QuickCryptoHash();
    copy.state = state.copy();
    copy.size = this.size;
    return copy;
  }

  getSupportedHashAlgorithms(): string[] {
    return Object.keys(algorithms);
  }

  getOpenSSLVersion(): never {
    throw new RokuHostError("C32_NITRO_UNAVAILABLE", "The Roku hash adapter does not use OpenSSL");
  }

  equals(other: unknown): boolean {
    return this === other;
  }

  dispose(): void {
    this.state = undefined;
  }

  toString(): string {
    return "[HybridObject Hash]";
  }
}

export class QuickCryptoHmac {
  readonly name = "Hmac";
  private state?: { inner: ShaDigest; outer: ShaDigest };

  createHmac(algorithm: string, key: ArrayBuffer): void {
    this.dispose();
    const { create } = digestAlgorithm(algorithm);
    if (!(key instanceof ArrayBuffer)) throw new TypeError("HMAC keys require an ArrayBuffer");
    const pad = new Uint8Array(64);
    let material = new Uint8Array(key);
    if (material.length > pad.length) {
      const digest = create();
      digest.update(material);
      material = new Uint8Array(digest.finish());
    }

    const inner = create();
    const outer = create();
    pad.fill(0x36);
    for (let index = 0; index < material.length; index++) pad[index] ^= material[index];
    inner.update(pad);
    for (let index = 0; index < pad.length; index++) pad[index] ^= 0x36 ^ 0x5c;
    outer.update(pad);
    pad.fill(0);
    if (material.buffer !== key) material.fill(0);
    this.state = { inner, outer };
  }

  private active() {
    if (!this.state)
      throw new RokuHostError(
        "C21_DIGEST",
        "HMAC has not been initialized or has already finished",
      );
    return this.state;
  }

  update(data: ArrayBuffer | string): void {
    this.active().inner.update(digestBytes(data));
  }

  digest(): ArrayBuffer {
    const { inner, outer } = this.active();
    this.dispose();
    const innerDigest = new Uint8Array(inner.finish());
    outer.update(innerDigest);
    innerDigest.fill(0);
    return outer.finish();
  }

  equals(other: unknown): boolean {
    return this === other;
  }

  dispose(): void {
    this.state = undefined;
  }

  toString(): string {
    return "[HybridObject Hmac]";
  }
}

function stringToBuffer(value: string, encoding: string): ArrayBuffer {
  switch (encoding) {
    case "utf8":
    case "utf-8":
      return encodeUtf8(value).buffer;
    case "hex":
      return fromHex(/^(?:[\da-f]{2})*/i.exec(value)![0]).buffer;
    case "base64":
    case "base64url": {
      let normalized = value.split("=", 1)[0].replace(/[^a-z0-9+/\-_]/gi, "");
      if (normalized.length % 4 === 1) normalized = normalized.slice(0, -1);
      const padded = normalized
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(normalized.length / 4) * 4, "=");
      return decodeBase64(padded, true).buffer;
    }
    case "latin1":
    case "binary":
    case "ascii": {
      const bytes = new Uint8Array(value.length);
      for (let index = 0; index < value.length; index++) bytes[index] = value.charCodeAt(index);
      return bytes.buffer;
    }
    case "utf16le": {
      const bytes = new ArrayBuffer(value.length * 2);
      const view = new DataView(bytes);
      for (let index = 0; index < value.length; index++) {
        view.setUint16(index * 2, value.charCodeAt(index), true);
      }
      return bytes;
    }
    default:
      throw new TypeError(`Unsupported encoding: ${encoding}`);
  }
}

function bufferToString(buffer: ArrayBuffer, encoding: string, start = 0, end = buffer.byteLength) {
  const bytes = new Uint8Array(buffer, start, end - start);
  switch (encoding) {
    case "utf8":
    case "utf-8":
      return decodeUtf8(bytes, true);
    case "hex":
      return toHex(bytes);
    case "base64":
      return encodeBase64(bytes);
    case "base64url":
      return encodeBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    case "latin1":
    case "binary":
    case "ascii": {
      let result = "";
      const mask = encoding === "ascii" ? 0x7f : 0xff;
      for (const byte of bytes) result += String.fromCharCode(byte & mask);
      return result;
    }
    case "utf16le": {
      let result = "";
      const view = new DataView(buffer, start, end - start);
      for (let offset = 0; offset + 1 < bytes.length; offset += 2) {
        result += String.fromCharCode(view.getUint16(offset, true));
      }
      return result;
    }
    default:
      throw new TypeError(`Unsupported encoding: ${encoding}`);
  }
}

export class QuickCryptoRandom {
  readonly name = "Random";

  randomFillSync(buffer: ArrayBuffer, offset: number, size: number): ArrayBuffer {
    if (!(buffer instanceof ArrayBuffer))
      throw new TypeError("Random fills require an ArrayBuffer");
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(size) ||
      offset < 0 ||
      size < 0 ||
      offset > buffer.byteLength - size
    )
      throw new RangeError("Random fill lies outside the buffer");
    if (!size) return buffer;
    const limit = 65536;
    const target = new Uint8Array(buffer, offset, size);
    if (size <= limit) {
      target.set(getRandomBytes(size));
    } else {
      // Keep the caller's bytes intact if any native request fails.
      const bytes = new Uint8Array(size);
      for (let start = 0; start < size; start += limit)
        bytes.set(getRandomBytes(Math.min(limit, size - start)), start);
      target.set(bytes);
    }
    return buffer;
  }

  async randomFill(buffer: ArrayBuffer, offset: number, size: number): Promise<ArrayBuffer> {
    // The upstream async wrapper copies this result back into the caller's view.
    return this.randomFillSync(buffer.slice(0), offset, size);
  }

  equals(other: unknown): boolean {
    return this === other;
  }
  dispose(): void {}
  toString(): string {
    return "[HybridObject Random]";
  }
}

export class QuickCryptoUtils {
  readonly name = "Utils";
  readonly stringToBuffer = stringToBuffer;
  readonly bufferToString = bufferToString;

  timingSafeEqual(): never {
    throw new RokuHostError(
      "C32_NITRO_UNAVAILABLE",
      "A timing-safe comparison requires a native crypto implementation",
    );
  }

  equals(other: unknown): boolean {
    return this === other;
  }

  dispose(): void {}

  toString(): string {
    return "[HybridObject Utils]";
  }
}
