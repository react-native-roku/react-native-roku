import { RokuHostError } from "../scene/sceneGraph.types";
import { getRandomBytes } from "./crypto";

/**
 * `react-native-get-random-values` on Roku. Importing it installs
 * `crypto.getRandomValues` (and `crypto.randomUUID`) on the global `crypto`,
 * which `uuid`, `nanoid` and many other packages call and which Hermes does
 * not have.
 *
 * The bytes are cryptographically strong: they come from `expo-crypto`'s
 * source (`getRandomBytes` in `crypto.ts`), the Roku runtime's
 * `crypto.getRandomBytes`, which is OpenSSL's `RAND_bytes` on the device.
 * Nothing falls back to `Math.random`: the real package does that when it
 * cannot reach its native module, but on Roku a failure to reach the host
 * throws, because a weak token or a repeated UUID would make the app act
 * wrongly. `Math.random` is never used.
 */
class TypeMismatchError extends Error {
  override name = "TypeMismatchError";
}

type IntegerArray =
  | Int8Array
  | Uint8Array
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | Uint8ClampedArray
  | BigInt64Array
  | BigUint64Array;

/** Fills an integer typed array with random bytes, as the package does. */
export function getRandomValues<T extends IntegerArray | null>(array: T): T {
  if (!(
    array instanceof Int8Array ||
    array instanceof Uint8Array ||
    array instanceof Int16Array ||
    array instanceof Uint16Array ||
    array instanceof Int32Array ||
    array instanceof Uint32Array ||
    array instanceof Uint8ClampedArray ||
    (typeof BigInt64Array !== "undefined" && array instanceof BigInt64Array) ||
    (typeof BigUint64Array !== "undefined" && array instanceof BigUint64Array)
  ))
    throw new TypeMismatchError("Expected an integer array");
  if (array.byteLength > 65536) throw new RangeError("Can only request a maximum of 65536 bytes");
  if (array.byteLength)
    new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(
      getRandomBytes(array.byteLength),
    );
  return array;
}

const hex = (byte: number) => byte.toString(16).padStart(2, "0");
/** A version 4 UUID from 16 strong random bytes. */
export function randomUUID(): string {
  const bytes = getRandomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const text = Array.from(bytes, hex).join("");
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
}

const target = globalThis as unknown as { crypto?: Record<string, unknown> };
/** Adds `name` to the global `crypto`, replacing a global that cannot take it. A host that
 * keeps `crypto.getRandomValues` out of reach is an error: the app would otherwise run on
 * whatever else the package finds. */
function install(name: string, value: unknown): void {
  const current = target.crypto;
  if (typeof current === "object" && current !== null && typeof current[name] === "function")
    return;
  try {
    if (typeof current !== "object" || current === null)
      Object.defineProperty(target, "crypto", {
        value: { [name]: value },
        configurable: true,
        writable: true,
        enumerable: false,
      });
    else current[name] = value;
  } catch (cause) {
    throw new RokuHostError(
      "C21_RANDOM_VALUES",
      `crypto.${name} cannot be installed on this host (${String(cause)})`,
    );
  }
}
export function installRandomValueGlobals(): void {
  install("getRandomValues", getRandomValues);
  install("randomUUID", randomUUID);
}
