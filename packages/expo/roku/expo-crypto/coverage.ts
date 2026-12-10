/**
 * What expo-crypto 58.0.9 gets from its native side on Roku.
 *
 * `ExpoCrypto` is built on react-native-roku's own crypto (random bytes from the device's
 * random port, SHA-1 and SHA-256 in JavaScript). `ExpoCryptoAES` has the shape the library
 * needs to load and refuses every operation: react-native-roku has no AES.
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

export const ExpoCrypto: Table = {
  getRandomValues: works,
  randomUUID: works,
  digestStringAsync: partial(
    "SHA-1 and SHA-256 only; SHA-384, SHA-512 and MD2/MD4/MD5 reject with ERR_UNAVAILABLE",
  ),
  digestAsync: partial(
    "SHA-1 and SHA-256 only; not on iOS or Android, where the library falls back to digest",
  ),
  digest: no(
    "synchronous; react-native-roku has only asynchronous digests, and the library uses digestAsync",
  ),
  digestString: no("synchronous; the library never calls it"),
};

const aesRefused = no("react-native-roku has no AES; it throws or rejects ERR_UNAVAILABLE");

export const ExpoCryptoAES: Table = {
  encryptAsync: aesRefused,
  decryptAsync: aesRefused,
  EncryptionKey: partial("exists so the library loads; creating one throws ERR_UNAVAILABLE"),
  generate: aesRefused,
  import: aesRefused,
  bytes: aesRefused,
  encoded: aesRefused,
  size: aesRefused,
  SealedData: partial("exists so the library loads; creating one throws ERR_UNAVAILABLE"),
  fromCombined: aesRefused,
  fromParts: aesRefused,
  combinedSize: aesRefused,
  ivSize: aesRefused,
  tagSize: aesRefused,
  iv: aesRefused,
  tag: aesRefused,
  combined: aesRefused,
  ciphertext: aesRefused,
};

export const modules: Table = {
  ExpoCrypto: works,
  ExpoCryptoAES: partial("present only so the library loads; every AES operation refuses"),
};

/** What the library's own JavaScript does where Roku differs from a phone. */
export const javascript: Table = {
  "getRandomBytes in a development build": partial(
    "the library fills bytes with Math.random in a development build when global.nativeCallSyncHook is missing, which it is on Roku; production builds use the device's secure random port",
  ),
};
