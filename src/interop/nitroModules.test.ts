import { createHash as nodeHash, createHmac as nodeHmac } from "node:crypto";
import * as deviceCrypto from "../services/crypto";
import type { QuickCryptoRandom } from "./quickCryptoNitro";
import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RokuHostError } from "../scene/sceneGraph.types";
import { NitroModules, callback, getHostComponent, isRuntimeAlive } from "./nitroModules";
import type { QuickCryptoHash, QuickCryptoHmac, QuickCryptoUtils } from "./quickCryptoNitro";

const warnings = developmentWarnings();

describe("react-native-nitro-modules", () => {
  it("lets a library ask for its hybrid object while it loads, with one warning for each object", () => {
    const first = NitroModules.createHybridObject("MMKV") as Record<string, () => unknown>;
    expect(NitroModules.createHybridObject("MMKV")).toBe(first);
    expect(warnings.count("C32_NITRO_UNAVAILABLE")).toBe(1);
    expect(String(first)).toBe("[HybridObject MMKV]");
    expect(NitroModules.hasHybridObject("MMKV")).toBe(false);
    expect(NitroModules.getAllHybridObjectNames()).toEqual(["Hash", "Hmac", "Utils", "Random"]);
    // Not a promise, not an ES module, and nothing a serializer would walk.
    expect((first as unknown as { then?: unknown }).then).toBeUndefined();
    expect(JSON.stringify({ first })).toBe(`{"first":{}}`);
  });
  it("rejects unsupported mutations", () => {
    const store = NitroModules.createHybridObject("Counter") as Record<string, () => unknown>;
    expect(() => store.increment()).toThrow(/C32_NITRO_UNAVAILABLE/);
    expect(() => store.setItem()).toThrow(/C32_NITRO_UNAVAILABLE/);
  });
  it("throws when a method of a cryptographic or secret-holding object is called, instead of giving a made-up result", () => {
    for (const name of ["Cipher", "Pbkdf2", "KeyObjectHandle", "Sign", "Ed25519", "TurboShake"]) {
      const object = NitroModules.createHybridObject(name) as Record<string, () => unknown>;
      let error: unknown;
      try {
        object.update();
      } catch (thrown) {
        error = thrown;
      }
      expect(error, name).toBeInstanceOf(RokuHostError);
      expect((error as RokuHostError).code).toBe("C32_NITRO_UNAVAILABLE");
      expect((error as RokuHostError).message).toContain(name);
    }
  });
  it("fills only the requested range from the native RNG, including requests larger than one host call", async () => {
    const random = NitroModules.createHybridObject<QuickCryptoRandom>("Random");
    const native = vi.spyOn(deviceCrypto, "getRandomBytes");
    try {
      native.mockImplementation((size) => new Uint8Array(size).fill(0x35));
      const bytes = new Uint8Array(65541).fill(0xff);
      expect(random.randomFillSync(bytes.buffer, 2, 65537)).toBe(bytes.buffer);
      expect(native.mock.calls).toEqual([[65536], [1]]);
      expect(bytes.subarray(2, -2).every((value) => value === 0x35)).toBe(true);
      expect([...bytes.slice(0, 2), ...bytes.slice(-2)]).toEqual([255, 255, 255, 255]);
      native.mockImplementation((size) => new Uint8Array(size).fill(0xab));
      const copy = new Uint8Array(await random.randomFill(bytes.buffer, 1, 2));
      expect(Array.from(copy.slice(0, 4))).toEqual([255, 171, 171, 53]);
      expect(Array.from(bytes.slice(0, 4))).toEqual([255, 255, 53, 53]);
      native.mockClear();
      expect(random.randomFillSync(bytes.buffer, bytes.length, 0)).toBe(bytes.buffer);
      for (const [offset, size] of [
        [-1, 0],
        [0, -1],
        [1.5, 1],
        [bytes.length, 1],
      ]) {
        expect(() => random.randomFillSync(bytes.buffer, offset, size)).toThrow(RangeError);
      }
      expect(native).not.toHaveBeenCalled();
      native.mockReturnValueOnce(new Uint8Array(65536)).mockImplementation(() => {
        throw Error("native entropy unavailable");
      });
      const before = bytes.slice();
      expect(() => random.randomFillSync(bytes.buffer, 0, bytes.length)).toThrow(
        "native entropy unavailable",
      );
      expect(Buffer.from(bytes).equals(Buffer.from(before))).toBe(true);
      await expect(random.randomFill(bytes.buffer, 0, 1)).rejects.toThrow(
        "native entropy unavailable",
      );
    } finally {
      native.mockRestore();
    }
  });
  it.each(["sha1", "sha256"])(
    "supports QuickCrypto incremental %s digests and independent copies",
    (algorithm) => {
      const hash = NitroModules.createHybridObject<QuickCryptoHash>("Hash");
      const other = NitroModules.createHybridObject<QuickCryptoHash>("Hash");
      const utils = NitroModules.createHybridObject<QuickCryptoUtils>("Utils");
      expect(NitroModules.hasHybridObject("Hash")).toBe(true);
      expect(NitroModules.hasHybridObject("Utils")).toBe(true);
      expect(hash.getSupportedHashAlgorithms()).toContain(algorithm);
      expect(hash).not.toBe(other);
      for (const length of [0, 55, 56, 63, 64, 65, 127, 128, 129, 4096]) {
        const input = new Uint8Array(length).map((_, index) => index);
        const split = Math.min(length, 59);
        hash.createHash(algorithm);
        hash.update(input.slice(0, split).buffer);
        const copy = hash.copy();
        other.createHash(algorithm);
        hash.update(input.slice(split).buffer);
        copy.update("TV 📺");
        other.update(utils.stringToBuffer("6162fZ", "hex"));
        expect(utils.bufferToString(hash.digest(), "hex")).toBe(
          nodeHash(algorithm).update(input).digest("hex"),
        );
        expect(utils.bufferToString(copy.digest(), "base64url")).toBe(
          nodeHash(algorithm).update(input.slice(0, split)).update("TV 📺").digest("base64url"),
        );
        expect(utils.bufferToString(other.digest(), "base64")).toBe(
          nodeHash(algorithm).update("ab").digest("base64"),
        );
        expect(() => hash.digest()).toThrow("C21_DIGEST");
        expect(() => hash.copy()).toThrow("C21_DIGEST");
      }
      expect(() => hash.createHash("sha512")).toThrow("C21_DIGEST");
      expect(() => hash.createHash(algorithm, 5)).toThrow("C21_DIGEST");
      expect(() => hash.getOpenSSLVersion()).toThrow("C32_NITRO_UNAVAILABLE");
      expect(() => utils.timingSafeEqual()).toThrow("C32_NITRO_UNAVAILABLE");
      expect(warnings.count("C32_NITRO_UNAVAILABLE")).toBe(0);
    },
  );
  it("applies the requested byte encoding and range for QuickCrypto input and output", () => {
    const utils = NitroModules.createHybridObject<QuickCryptoUtils>("Utils");
    const text = "Roku\u00e9📺";
    for (const encoding of ["ascii", "latin1", "utf8", "utf16le"] as const) {
      const expected = Buffer.from(text, encoding);
      const buffer = utils.stringToBuffer(text, encoding);
      expect([...new Uint8Array(buffer)]).toEqual([...expected]);
      expect(utils.bufferToString(buffer, encoding, 1, expected.length)).toBe(
        expected.toString(encoding, 1),
      );
    }
    const malformed = Uint8Array.of(0xf0, 0x28, 0x8c, 0xbc, 0xf0, 0x9f).buffer;
    expect(utils.bufferToString(malformed, "utf8")).toBe(Buffer.from(malformed).toString("utf8"));
    expect([...new Uint8Array(utils.stringToBuffer("  YW K\n_=", "base64url"))]).toEqual([
      0x61, 0x62, 0xbf,
    ]);
    expect([...new Uint8Array(utils.stringToBuffer("YR", "base64"))]).toEqual([0x61]);
    expect(() => utils.stringToBuffer("Roku", "unknown")).toThrow("Unsupported encoding");
  });
  it.each(["sha1", "sha256"])("computes QuickCrypto HMAC-%s for streamed input", (algorithm) => {
    const hmac = NitroModules.createHybridObject<QuickCryptoHmac>("Hmac");
    const other = NitroModules.createHybridObject<QuickCryptoHmac>("Hmac");
    const body = new Uint8Array(129).map((_, index) => index ^ 0xaf);
    for (const length of [0, 16, 64, 65, 131]) {
      const key = new Uint8Array(length).fill(0xaa);
      hmac.createHmac(algorithm, key.buffer);
      hmac.update(body.slice(0, 12).buffer);
      other.createHmac(algorithm, Uint8Array.of(42).buffer);
      other.update("Independent state");
      hmac.update(body.slice(12).buffer);
      hmac.update("📺");
      expect(Buffer.from(hmac.digest()).toString("hex")).toBe(
        nodeHmac(algorithm, key).update(body).update("📺").digest("hex"),
      );
      expect(key.every((value) => value === 0xaa)).toBe(true);
      expect(Buffer.from(other.digest()).toString("hex")).toBe(
        nodeHmac(algorithm, Uint8Array.of(42)).update("Independent state").digest("hex"),
      );
      expect(() => hmac.digest()).toThrow("C21_DIGEST");
    }
    expect(() => hmac.createHmac("sha512", new ArrayBuffer(0))).toThrow("C21_DIGEST");
    expect(() => hmac.update("retired")).toThrow("C21_DIGEST");
  });
  it("boxes values, wraps callbacks as themselves and draws a native view's children", () => {
    expect(NitroModules.box(5).unbox()).toBe(5);
    const fn = () => 1;
    expect(callback(fn)).toBe(fn);
    expect(isRuntimeAlive()).toBe(true);
    expect(getHostComponent("HybridCamera", () => ({}))).toBeDefined();
  });
});

it.each([
  "Encrypt",
  "Digest",
  "Sha",
  "Uuid",
  "Auth",
  "Integrity",
  "Attestation",
  "SslPinning",
  "Credential",
])("refuses calls on the unsupported %s protection object", (name) => {
  const object = NitroModules.createHybridObject<{ run(): unknown }>(name);
  expect(() => object.run()).toThrow(/C32_NITRO_UNAVAILABLE/);
});

it("fails every unsupported Nitro auth operation", () => {
  const auth = NitroModules.createHybridObject<Record<string, () => unknown>>("Auth");
  expect(() => auth.signIn()).toThrow(/C32_NITRO_UNAVAILABLE/);
  expect(() => auth.signOut()).toThrow(/C32_NITRO_UNAVAILABLE/);
  expect(() => auth.isAuthenticated()).toThrow(/C32_NITRO_UNAVAILABLE/);
  expect(() => auth.addListener()).toThrow(/C32_NITRO_UNAVAILABLE/);
  expect(() => auth.addCredentialsListener()).toThrow(/C32_NITRO_UNAVAILABLE/);
  expect(() => auth.cancelAuthentication()).toThrow(/C32_NITRO_UNAVAILABLE/);
  expect(() => auth.clearCredentials()).toThrow(/C32_NITRO_UNAVAILABLE/);
  expect(() => auth.authenticate()).toThrow(/C32_NITRO_UNAVAILABLE/);
});
