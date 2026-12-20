/**
 * The `ExpoCryptoAES` native module on Roku: it has the shape the library needs to load and
 * every AES operation refuses.
 *
 * Why it exists at all: expo-crypto's index exports the AES functions, and its AES file
 * runs `class AESEncryptionKey extends AesCryptoModule.EncryptionKey` and
 * `class AESSealedData extends AesCryptoModule.SealedData` when it loads. Without the module,
 * `import "expo-crypto"` throws and the digests and random bytes would be lost with it.
 *
 * Why it refuses: react-native-roku has no AES (no cipher and no key store), and an
 * encryption that only looks like it worked would put plain data where an app thinks it is
 * protected. Every static method and function throws (or rejects, for the async ones) the
 * library's `UnavailabilityError` (code ERR_UNAVAILABLE). No instance of either class can be
 * made, so the instance methods (bytes, encoded, size, ciphertext, iv, tag, combined...) never run.
 */
import { UnavailabilityError } from "../shared/errors.ts";

const unavailable = (name: string) => new UnavailabilityError("expo-crypto", `AES.${name}`);

class EncryptionKey {
  constructor() {
    throw unavailable("EncryptionKey");
  }
  static async generate(_size?: number): Promise<never> {
    throw unavailable("EncryptionKey.generate");
  }
  static async import(_value?: unknown, _encoding?: string): Promise<never> {
    throw unavailable("EncryptionKey.import");
  }
}

class SealedData {
  constructor() {
    throw unavailable("SealedData");
  }
  static fromCombined(_combined?: unknown, _config?: unknown): never {
    throw unavailable("SealedData.fromCombined");
  }
  static fromParts(_iv?: unknown, _ciphertext?: unknown, _tag?: unknown): never {
    throw unavailable("SealedData.fromParts");
  }
}

export default function createExpoCryptoAES() {
  return {
    EncryptionKey,
    SealedData,
    encryptAsync: async (..._arguments: unknown[]): Promise<never> => {
      throw unavailable("aesEncryptAsync");
    },
    decryptAsync: async (..._arguments: unknown[]): Promise<never> => {
      throw unavailable("aesDecryptAsync");
    },
  };
}
