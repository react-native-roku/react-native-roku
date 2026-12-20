/**
 * Roku implementation of the `ExpoCrypto` native module, written against what
 * react-native-roku's public `react-native-roku/crypto` entry gives (`source`, below), so
 * it can be tested without the runtime.
 *
 * What the native module has (ios/CryptoModule.swift, android CryptoModule.kt):
 *
 *   getRandomValues(typedArray)            fills the array in place from the device's secure
 *                                          random port, in steps of at most 65,536 bytes
 *                                          (the port's limit)
 *   randomUUID()                           the device's UUID v4
 *   digestStringAsync(algorithm, data, options)
 *                                          SHA-1 and SHA-256 only; any other algorithm rejects
 *                                          with ERR_UNAVAILABLE. react-native-roku computes
 *                                          those two in JavaScript and nothing else, and a
 *                                          digest that is not computed is never made up
 *   digestAsync(algorithm, data)           the same two algorithms; the library calls this one
 *                                          first when it exists (it is not on iOS or Android)
 *
 * Not here: the synchronous `digest` and `digestString` (react-native-roku has only
 * asynchronous digests; the library does not need them, it uses `digestAsync`).
 */
import { UnavailabilityError } from "../shared/errors.ts";

/** The part of `react-native-roku/crypto` this module calls. */
export interface CryptoSource {
  getRandomValues<T extends ArrayBufferView>(array: T): T;
  randomUUID(): string;
  digestStringAsync(
    algorithm: string,
    data: string,
    options?: { encoding?: string },
  ): Promise<string>;
  digest(algorithm: string, data: ArrayBuffer | ArrayBufferView): Promise<ArrayBuffer>;
}

/** The most bytes one request to the device's random port may ask for. */
export const RANDOM_STEP = 65_536;
const DIGESTS = new Set(["SHA-1", "SHA-256"]);

function assertDigest(algorithm: string, method: string): void {
  if (!DIGESTS.has(algorithm))
    throw new UnavailabilityError("expo-crypto", `${method}(${String(algorithm)})`);
}

export function createExpoCrypto(source: CryptoSource) {
  return {
    getRandomValues(typedArray: ArrayBufferView): ArrayBufferView {
      if (!ArrayBuffer.isView(typedArray))
        throw new TypeError("expo-crypto: getRandomValues expects a typed array");
      for (let from = 0; from < typedArray.byteLength; from += RANDOM_STEP) {
        const length = Math.min(RANDOM_STEP, typedArray.byteLength - from);
        source.getRandomValues(
          new Uint8Array(typedArray.buffer, typedArray.byteOffset + from, length),
        );
      }
      return typedArray;
    },
    randomUUID: (): string => source.randomUUID(),
    async digestStringAsync(
      algorithm: string,
      data: string,
      options?: { encoding?: string },
    ): Promise<string> {
      assertDigest(algorithm, "digestStringAsync");
      return source.digestStringAsync(algorithm, data, options);
    },
    async digestAsync(
      algorithm: string,
      data: ArrayBuffer | ArrayBufferView,
    ): Promise<ArrayBuffer> {
      assertDigest(algorithm, "digest");
      return source.digest(algorithm, data);
    },
  };
}
