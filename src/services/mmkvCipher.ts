import { gcm } from "@noble/ciphers/aes.js";
import { nativeDeviceServices } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";
import { decodeBase64, encodeBase64 } from "./base64";
import { sha256 } from "./sha256";
import { decodeUtf8, encodeUtf8 } from "./utf8";
import type { EncryptionType } from "./mmkv";

const prefix = "gcm1:";
const nonceLength = 12;

export function mmkvEncryptionError(message: string): RokuHostError {
  return new RokuHostError("C21_MMKV_ENCRYPTION", message);
}

export class MMKVCipher {
  static isEncrypted(value: string): boolean {
    return value.startsWith(prefix);
  }

  readonly #key: Uint8Array;

  constructor(
    key: string,
    readonly type: EncryptionType,
  ) {
    if (typeof key !== "string" || !key)
      throw mmkvEncryptionError("MMKV encryption requires a nonempty string key");
    if (type !== "AES-128" && type !== "AES-256")
      throw mmkvEncryptionError("MMKV encryption requires AES-128 or AES-256");
    this.#key = sha256(encodeUtf8(JSON.stringify(["rnr-mmkv", key]))).subarray(
      0,
      type === "AES-128" ? 16 : 32,
    );
  }

  matches(other: MMKVCipher): boolean {
    if (this.type !== other.type) return false;
    let difference = 0;
    for (let index = 0; index < this.#key.length; index++)
      difference |= this.#key[index] ^ other.#key[index];
    return difference === 0;
  }

  seal(key: string, value: string): string {
    const nonce = nativeDeviceServices().randomBytes(nonceLength);
    if (!(nonce instanceof Uint8Array) || nonce.length !== nonceLength)
      throw mmkvEncryptionError("MMKV could not obtain a random nonce");
    const ciphertext = gcm(this.#key, nonce, encodeUtf8(key)).encrypt(
      encodeUtf8(JSON.stringify(value)),
    );
    const entry = new Uint8Array(nonce.length + ciphertext.length);
    entry.set(nonce);
    entry.set(ciphertext, nonce.length);
    return prefix + encodeBase64(entry);
  }

  open(key: string, value: string): string {
    if (!MMKVCipher.isEncrypted(value)) return value;
    try {
      const entry = decodeBase64(value.slice(prefix.length));
      const plaintext = gcm(this.#key, entry.subarray(0, nonceLength), encodeUtf8(key)).decrypt(
        entry.subarray(nonceLength),
      );
      const decoded: unknown = JSON.parse(decodeUtf8(plaintext));
      if (typeof decoded === "string") return decoded;
    } catch {
      // Neither an invalid key nor a damaged entry may yield plaintext.
    }
    throw mmkvEncryptionError("MMKV could not authenticate the encrypted value");
  }
}
