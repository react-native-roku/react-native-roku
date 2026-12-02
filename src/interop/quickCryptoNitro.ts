import { RokuHostError } from "../scene/sceneGraph.types";
import { decodeBase64, encodeBase64 } from "../services/base64";
import { createSha1 } from "../services/sha1";
import { createSha256 } from "../services/sha256";
import type { ShaDigest } from "../services/shaDigest";
import { decodeUtf8, encodeUtf8, fromHex, toHex } from "../services/utf8";

const algorithms = {
  sha1: { create: createSha1, size: 20 },
  sha256: { create: createSha256, size: 32 },
};

/** The stateful Nitro interface used by react-native-quick-crypto 1.1.10. */
export class QuickCryptoHash {
  readonly name = "Hash";
  private state?: ShaDigest;
  private size = 0;

  createHash(algorithm: string, outputLength?: number): void {
    this.dispose();
    const name = /^(?:rsa-)?sha-?(1|256)$/i.exec(algorithm)?.[1];
    if (!name) throw new RokuHostError("C21_DIGEST", `Roku cannot compute the digest ${algorithm}`);
    const { create, size } = name === "1" ? algorithms.sha1 : algorithms.sha256;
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
    if (typeof data !== "string" && !(data instanceof ArrayBuffer))
      throw new TypeError("Hash update expects an ArrayBuffer or string");
    this.active().update(typeof data === "string" ? encodeUtf8(data) : new Uint8Array(data));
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
