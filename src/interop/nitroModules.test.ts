import { createHash as nodeHash, createHmac as nodeHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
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
    expect(NitroModules.getAllHybridObjectNames()).toEqual(["Hash", "Hmac", "Utils"]);
    // Not a promise, not an ES module, and nothing a serializer would walk.
    expect((first as unknown as { then?: unknown }).then).toBeUndefined();
    expect(JSON.stringify({ first })).toBe(`{"first":{}}`);
  });
  it("does nothing, and says so once, when a method of an ordinary object is called", () => {
    const store = NitroModules.createHybridObject("Counter") as Record<string, () => unknown>;
    warnings.warn.mockClear();
    expect(store.increment()).toBeUndefined();
    expect(store.increment()).toBeUndefined();
    expect(warnings.all().filter((line) => line.includes("does nothing"))).toHaveLength(1);
  });
  it("throws when a method of a cryptographic or secret-holding object is called, instead of giving a made-up result", () => {
    for (const name of [
      "Cipher",
      "Random",
      "Pbkdf2",
      "KeyObjectHandle",
      "Sign",
      "Ed25519",
      "TurboShake",
    ]) {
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
