import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClassified,
  library,
  membersRead,
  nativeMembers,
  printCounts,
} from "../shared/testSupport.mjs";
import { count, module as moduleTable, modules } from "./coverage.ts";
import createExpoSecureStore from "./ExpoSecureStore.ts";

const secure = library("expo-secure-store");

test("every ExpoSecureStore member, native or read by the library, is classified", () => {
  const names = new Set(nativeMembers(secure.folder, "ExpoSecureStore").keys());
  assert.ok(names.has("getValueWithKeyAsync") && names.has("AFTER_FIRST_UNLOCK"), "parser guard");
  for (const name of membersRead(secure.read("build/SecureStore.js"), "ExpoSecureStore"))
    names.add(name);
  checkClassified("ExpoSecureStore member", names, moduleTable);
  checkClassified(
    "module",
    new Set(
      [...secure.read("build/ExpoSecureStore.js").matchAll(/requireNativeModule\('(\w+)'\)/g)].map(
        (m) => m[1],
      ),
    ),
    modules,
  );
});

test("the accessibility constants have the values of the iOS module", () => {
  const swift = secure.read("ios/SecureStoreAccessible.swift");
  const module = createExpoSecureStore(platform());
  const cases = {
    afterFirstUnlock: "AFTER_FIRST_UNLOCK",
    afterFirstUnlockThisDeviceOnly: "AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY",
    always: "ALWAYS",
    whenPasscodeSetThisDeviceOnly: "WHEN_PASSCODE_SET_THIS_DEVICE_ONLY",
    alwaysThisDeviceOnly: "ALWAYS_THIS_DEVICE_ONLY",
    whenUnlocked: "WHEN_UNLOCKED",
    whenUnlockedThisDeviceOnly: "WHEN_UNLOCKED_THIS_DEVICE_ONLY",
  };
  for (const [name, constant] of Object.entries(cases)) {
    const value = Number(new RegExp(`case ${name} = (\\d+)`).exec(swift)?.[1]);
    assert.equal(module[constant], value, constant);
  }
});

/** A registry in memory that remembers the sections asked for. */
function platform() {
  const sections = new Map();
  return {
    sections,
    storage(name) {
      const values = sections.get(name) ?? sections.set(name, new Map()).get(name);
      return {
        read: async (key) => values.get(key) ?? null,
        write: async (key, value) => {
          if (value === null) values.delete(key);
          else values.set(key, value);
        },
      };
    },
  };
}

test("values are written, read and deleted in the secure section", async () => {
  const roku = platform();
  const module = createExpoSecureStore(roku);
  assert.equal(await module.getValueWithKeyAsync("token", {}), null);
  assert.equal(await module.setValueWithKeyAsync("abc", "token", {}), true);
  assert.equal(await module.getValueWithKeyAsync("token", {}), "abc");
  assert.deepEqual([...roku.sections.get("secure")], [["token", "abc"]]);
  await module.deleteValueWithKeyAsync("token", {});
  assert.equal(await module.getValueWithKeyAsync("token", {}), null);
});

test("what Roku cannot protect is refused, not pretended", async () => {
  const module = createExpoSecureStore(platform());
  await assert.rejects(module.setValueWithKeyAsync("v", "k", { requireAuthentication: true }), {
    code: "ERR_UNAVAILABLE",
  });
  await module.setValueWithKeyAsync("v", "k", {});
  await assert.rejects(module.getValueWithKeyAsync("k", { requireAuthentication: true }), {
    code: "ERR_UNAVAILABLE",
  });
  assert.equal(await module.getValueWithKeyAsync("missing", { requireAuthentication: true }), null);
  assert.throws(() => module.getValueWithKeySync("k", {}), { code: "ERR_UNAVAILABLE" });
  assert.throws(() => module.setValueWithKeySync("v", "k", {}), { code: "ERR_UNAVAILABLE" });
  assert.equal(module.canUseBiometricAuthentication(), false);
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-secure-store ${secure.version} on Roku`,
    { ExpoSecureStore: moduleTable, modules },
    count,
  );
});

test("named services cannot read or mutate default records", async () => {
  const api = createExpoSecureStore(platform());
  await api.setValueWithKeyAsync("default", "session");
  for (const opts of [
    { keychainService: "A" },
    { keychainService: "B" },
    { accessGroup: "shared" },
  ]) {
    await assert.rejects(api.getValueWithKeyAsync("session", opts), { code: "ERR_UNAVAILABLE" });
    await assert.rejects(api.setValueWithKeyAsync("changed", "session", opts), {
      code: "ERR_UNAVAILABLE",
    });
    await assert.rejects(api.deleteValueWithKeyAsync("session", opts), { code: "ERR_UNAVAILABLE" });
  }
  assert.equal(await api.getValueWithKeyAsync("session"), "default");
});
