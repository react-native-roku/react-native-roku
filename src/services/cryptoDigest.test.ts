import { describe, expect, it } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import {
  CryptoDigestAlgorithm,
  CryptoEncoding,
  digest,
  digestStringAsync,
  getRandomValues,
} from "./crypto";
import { sha256 } from "./sha256";
import { toHex } from "./utf8";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) };
const hex = (value: string) => toHex(sha256(new TextEncoder().encode(value)));

describe("sha256", () => {
  it("matches the published test vectors", () => {
    expect(hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    expect(hex("a".repeat(1000))).toBe(
      "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3",
    );
  });
});

describe("expo-crypto digests and random values", () => {
  it("digests text as hex or base64 and bytes as an ArrayBuffer, for SHA-1 and SHA-256", async () => {
    await expect(digestStringAsync(CryptoDigestAlgorithm.SHA256, "abc")).resolves.toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    await expect(
      digestStringAsync(CryptoDigestAlgorithm.SHA256, "abc", { encoding: CryptoEncoding.BASE64 }),
    ).resolves.toBe("ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=");
    await expect(digestStringAsync(CryptoDigestAlgorithm.SHA1, "abc")).resolves.toBe(
      "a9993e364706816aba3e25717850c26c9cd0d89d",
    );
    const bytes = await digest(CryptoDigestAlgorithm.SHA256, new TextEncoder().encode("abc"));
    expect(toHex(new Uint8Array(bytes))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
  it("rejects a digest it cannot compute instead of answering with another hash", async () => {
    await expect(digestStringAsync(CryptoDigestAlgorithm.SHA512, "abc")).rejects.toThrow(
      "C21_DIGEST",
    );
    await expect(digestStringAsync(CryptoDigestAlgorithm.MD5, "abc")).rejects.toThrow("MD5");
  });
  it("fills typed arrays from the device's random bytes", () => {
    createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 640, height: 360 },
      text,
      services: {
        storage: { read: async () => null, write: async () => {} },
        randomUUID: () => "11111111-2222-4333-8444-555555555555",
        randomBytes: (length) => new Uint8Array(length).fill(7),
      },
    });
    const array = new Uint32Array(2);
    expect(getRandomValues(array)).toBe(array);
    expect([...array]).toEqual([0x07070707, 0x07070707]);
    expect(() => getRandomValues(new Uint8Array(65_537))).toThrow("C21_RANDOM_LENGTH");
  });
});
