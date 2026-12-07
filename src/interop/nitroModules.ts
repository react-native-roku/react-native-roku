import { degraded } from "../host/degrade";
import { isNativeStatusOrCleanupMethod } from "../host/isNativeProtectionMethod";
import { unknownNativeComponent } from "../react-native/nativeComponentFallback";
import { RokuHostError } from "../scene/sceneGraph.types";
import {
  QuickCryptoHash,
  QuickCryptoHmac,
  QuickCryptoRandom,
  QuickCryptoUtils,
} from "./quickCryptoNitro";

/**
 * `react-native-nitro-modules` on Roku. Libraries built on Nitro
 * (react-native-quick-crypto, react-native-mmkv 4, and others) ask for their
 * native object while they load: `NitroModules.createHybridObject("Cipher")`.
 * Roku implements the Hash, Hmac and Utils objects used for SHA digests. For other
 * objects, the stand-in lets the library load and warns once in development.
 * A method on an ordinary stand-in gives `undefined`.
 *
 * Objects that do cryptography or hold secrets are different. Except for status
 * and cleanup methods, a call throws `C32_NITRO_UNAVAILABLE` instead of returning a made-up hash,
 * signature, key or random number, which the app would trust (docs/failure-policy.md,
 * Rule 1: throw where continuing would be a security risk). Importing the
 * library still works; only calling it fails.
 */
const NITRO_UNAVAILABLE = "C32_NITRO_UNAVAILABLE";
const secure =
  /cipher|crypto|hash|hmac|sign|verify|random|pbkdf|scrypt|hkdf|argon|blake|shake|key|ecdh|ecdsa|diffie|^dh|x509|certificate|ed25519|x25519|ed448|x448|poly1305|chacha|aes|rsa|^ec|pem|prime|subtle|encrypt|decrypt|digest|^sha(?:$|[0-9])|uuid|auth|integrity|attest|pinning|credential|ml-?dsa|ml-?kem|kem|jwk|secure|keychain|password|biometric|token|secret|cert/i;
const probes = new Set(["then", "toJSON", "constructor", "prototype", "length", "$$typeof"]);

const unavailableMessage = (name: string) =>
  `The Nitro hybrid object "${name}" is not available on Roku, so the feature that uses it is unavailable and its methods do nothing.`;

function hybridObjectStub(name: string): object {
  const methods = new Map<string, (...args: unknown[]) => unknown>();
  degraded(NITRO_UNAVAILABLE, unavailableMessage(name), `${NITRO_UNAVAILABLE}:${name}`);
  const method = (property: string) => {
    let made = methods.get(property);
    if (made) return made;
    made = (): unknown => {
      if (secure.test(name) && !isNativeStatusOrCleanupMethod(property))
        throw new RokuHostError(
          NITRO_UNAVAILABLE,
          `${name}.${property}() cannot run on Roku: the native Nitro object ${name} is not available, and a made-up result would be a security risk.`,
        );
      degraded(
        NITRO_UNAVAILABLE,
        `${name}.${property}() does nothing on Roku: the native Nitro object ${name} is not available.`,
        `${NITRO_UNAVAILABLE}:${name}.call`,
      );
      return undefined;
    };
    methods.set(property, made);
    return made;
  };
  return new Proxy(Object.create(null) as Record<string, unknown>, {
    get(_target, property) {
      if (typeof property !== "string") return undefined;
      if (property === "name") return name;
      if (property === "toString") return () => `[HybridObject ${name}]`;
      if (property === "equals") return (other: unknown) => other === undefined;
      if (property === "dispose") return () => undefined;
      if (probes.has(property) || property.startsWith("_")) return undefined;
      return method(property);
    },
    set: () => true,
    has: () => false,
    ownKeys: () => [],
    getOwnPropertyDescriptor: () => undefined,
  });
}

const stubs = new Map<string, object>();
const factories = new Map<string, () => HybridObject>([
  ["Hash", () => new QuickCryptoHash()],
  ["Hmac", () => new QuickCryptoHmac()],
  ["Utils", () => new QuickCryptoUtils()],
  ["Random", () => new QuickCryptoRandom()],
]);
export const NitroModules = Object.freeze({
  buildType: "release" as const,
  version: "0.0.0-roku",
  createHybridObject<T extends object = object>(name: string): T {
    const make = factories.get(name);
    if (make) return make() as unknown as T;
    let stub = stubs.get(name);
    if (!stub) {
      stub = hybridObjectStub(name);
      stubs.set(name, stub);
    }
    return stub as T;
  },
  hasHybridObject: (name: string): boolean => factories.has(name),
  getAllHybridObjectNames: (): string[] => [...factories.keys()],
  updateMemorySize(_object: unknown): void {},
  /** Boxes a value the way Nitro does, so `unbox` gives it back. */
  box<T>(value: T): { unbox(): T } {
    return { unbox: () => value };
  },
});
export const isRuntimeAlive = (): boolean => true;
/** A Nitro callback is the function itself where React Native can pass functions to native views. */
export function callback<T>(func: T): T {
  return func;
}
/** A native view without a Roku view manager draws its children. */
export function getHostComponent(name: string, _getConfig?: unknown) {
  return unknownNativeComponent(name);
}
export interface HybridObject<_Platforms = unknown> {
  readonly name: string;
  equals(other: HybridObject): boolean;
  dispose(): void;
  toString(): string;
}
