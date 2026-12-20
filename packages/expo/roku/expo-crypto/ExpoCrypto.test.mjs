import assert from "node:assert/strict";
import { createHash, randomBytes, webcrypto } from "node:crypto";
import { test } from "node:test";
import {
  checkClassified,
  library,
  membersRead,
  nativeMembers,
  printCounts,
} from "../shared/testSupport.mjs";
import { count, ExpoCrypto, ExpoCryptoAES, javascript, modules } from "./coverage.ts";
import { createExpoCrypto, RANDOM_STEP } from "./crypto.ts";
import createExpoCryptoAES from "./ExpoCryptoAES.ts";

const crypto = library("expo-crypto");

/** What react-native-roku/crypto gives, with node's hashes and the 65,536-byte limit of the device's port. */
function source() {
  const requests = [];
  return {
    requests,
    getRandomValues(array) {
      requests.push(array.byteLength);
      if (array.byteLength > RANDOM_STEP) throw new Error("C21_RANDOM_LENGTH");
      new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(
        randomBytes(array.byteLength),
      );
      return array;
    },
    randomUUID: () => webcrypto.randomUUID(),
    async digestStringAsync(algorithm, data, options = {}) {
      const name = algorithm === "SHA-1" ? "sha1" : "sha256";
      return createHash(name)
        .update(data, "utf8")
        .digest(options.encoding === "base64" ? "base64" : "hex");
    },
    async digest(algorithm, data) {
      const bytes =
        data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      const out = createHash(algorithm === "SHA-1" ? "sha1" : "sha256")
        .update(bytes)
        .digest();
      return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    },
  };
}

test("every ExpoCrypto member, native or read by the library, is classified", () => {
  const names = new Set(nativeMembers(crypto.folder, "ExpoCrypto").keys());
  assert.ok(names.has("getRandomValues") && names.has("randomUUID"), "parser guard");
  for (const name of membersRead(crypto.read("build/Crypto.js"), "ExpoCrypto")) names.add(name);
  checkClassified("ExpoCrypto member", names, ExpoCrypto);
});

test("every ExpoCryptoAES member is classified", () => {
  const names = new Set(nativeMembers(crypto.folder, "ExpoCryptoAES").keys());
  assert.ok(names.has("encryptAsync") && names.has("EncryptionKey"), "parser guard");
  for (const name of membersRead(crypto.read("build/aes/index.js"), "AesCryptoModule"))
    names.add(name);
  checkClassified("ExpoCryptoAES member", names, ExpoCryptoAES);
});

test("the modules the library requires are classified", () => {
  const names = new Set();
  for (const file of ["build/ExpoCrypto.js", "build/aes/ExpoCryptoAES.js"])
    for (const match of crypto.read(file).matchAll(/requireNativeModule\('(\w+)'\)/g))
      names.add(match[1]);
  checkClassified("module", names, modules);
});

test("the library's development-time random fallback is the one thing in the JavaScript that differs", () => {
  assert.match(crypto.read("build/Crypto.js"), /if \(__DEV__\)[\s\S]*global\.nativeCallSyncHook/);
  checkClassified("JavaScript difference", new Set(Object.keys(javascript)), javascript);
});

test("getRandomValues fills the array in place, in steps the port accepts, and returns it", () => {
  const s = source();
  const module = createExpoCrypto(s);
  const small = new Uint8Array(16);
  assert.equal(module.getRandomValues(small), small);
  assert.ok(small.some((value) => value !== 0));
  const big = new Uint32Array((RANDOM_STEP * 2 + 100) / 4);
  assert.equal(module.getRandomValues(big), big);
  assert.deepEqual(s.requests.slice(1), [RANDOM_STEP, RANDOM_STEP, 100]);
  assert.ok(big.slice(-10).some((value) => value !== 0));
  // A view into a larger buffer fills only the view.
  const buffer = new Uint8Array(32);
  module.getRandomValues(buffer.subarray(8, 16));
  assert.ok(
    buffer.slice(0, 8).every((value) => value === 0) &&
      buffer.slice(16).every((value) => value === 0),
  );
  assert.throws(() => module.getRandomValues([1, 2, 3]), TypeError);
  assert.equal(module.getRandomValues(new Uint8Array(0)).byteLength, 0);
});

test("randomUUID is a version 4 UUID", () => {
  assert.match(
    createExpoCrypto(source()).randomUUID(),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
});

test("digests are the real SHA-1 and SHA-256, as hex and base64, and every other algorithm refuses", async () => {
  const module = createExpoCrypto(source());
  assert.equal(
    await module.digestStringAsync("SHA-256", "abc", { encoding: "hex" }),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  assert.equal(
    await module.digestStringAsync("SHA-1", "abc", { encoding: "base64" }),
    "qZk+NkcGgWq6PiVxeFDCbJzQ2J0=",
  );
  const bytes = new Uint8Array([1, 2, 3, 4, 5]);
  const expected = createHash("sha256").update(bytes).digest("hex");
  assert.equal(Buffer.from(await module.digestAsync("SHA-256", bytes)).toString("hex"), expected);
  assert.equal(
    Buffer.from(await module.digestAsync("SHA-256", bytes.buffer)).toString("hex"),
    expected,
  );
  for (const algorithm of ["SHA-384", "SHA-512", "MD5", "MD2", "MD4", "nonsense"]) {
    await assert.rejects(module.digestStringAsync(algorithm, "abc", {}), {
      code: "ERR_UNAVAILABLE",
    });
    await assert.rejects(module.digestAsync(algorithm, bytes), { code: "ERR_UNAVAILABLE" });
  }
});

test("the module has no synchronous digest, so the library takes its asynchronous path", () => {
  const module = createExpoCrypto(source());
  assert.equal(typeof module.digestAsync, "function");
  assert.equal("digest" in module, false);
  assert.equal("digestString" in module, false);
});

test("AES loads (the library subclasses its two classes) and every operation refuses ERR_UNAVAILABLE", async () => {
  const aes = createExpoCryptoAES();
  class Key extends aes.EncryptionKey {}
  class Sealed extends aes.SealedData {
    static fromParts(...values) {
      return aes.SealedData.fromParts(...values);
    }
  }
  await assert.rejects(Key.generate(256), { code: "ERR_UNAVAILABLE" });
  await assert.rejects(Key.import("00", "hex"), { code: "ERR_UNAVAILABLE" });
  await assert.rejects(aes.encryptAsync(new Uint8Array(1), {}, {}), { code: "ERR_UNAVAILABLE" });
  await assert.rejects(aes.decryptAsync({}, {}, {}), { code: "ERR_UNAVAILABLE" });
  assert.throws(() => Sealed.fromParts(1, 2, 3), { code: "ERR_UNAVAILABLE" });
  assert.throws(() => aes.SealedData.fromCombined(1), { code: "ERR_UNAVAILABLE" });
  assert.throws(() => new Key(), { code: "ERR_UNAVAILABLE" });
  assert.throws(() => new Sealed(), { code: "ERR_UNAVAILABLE" });
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-crypto ${crypto.version} on Roku`,
    { ExpoCrypto, ExpoCryptoAES, modules, JavaScript: javascript },
    count,
  );
});
