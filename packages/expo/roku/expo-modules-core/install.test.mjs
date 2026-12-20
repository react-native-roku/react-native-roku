// Run with: node --test roku/*/*.test.mjs  (Node 24 or newer).
// The install of globalThis.expo: the classes, uuid, and the rules for `modules`.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { EventEmitter, NativeModule, SharedObject, SharedRef } from "./classes.ts";
import { createExpoGlobal, installExpoGlobal } from "./install.ts";
import { ABSENT_MODULES, asExpoModule, createModules, standIn } from "./modules.ts";
import { createUuidFunctions, sha1 } from "./uuid.ts";
import { resetWarnings } from "../shared/warn.ts";

/** Captures console.warn and console.error for the duration of `run`. */
function captured(run) {
  const warnings = [];
  const errors = [];
  const { warn, error } = console;
  console.warn = (...values) => warnings.push(values.join(" "));
  console.error = (...values) => errors.push(values);
  try {
    resetWarnings();
    const result = run();
    return { result, warnings, errors };
  } finally {
    console.warn = warn;
    console.error = error;
  }
}

const bytes = (length) => Uint8Array.from({ length }, (_, index) => (index * 37 + 11) & 255);

test("EventEmitter delivers in order, observes the first and last listener, and survives a throwing listener", () => {
  const seen = [];
  class Observed extends EventEmitter {
    startObserving(name) {
      seen.push(`start:${name}`);
    }
    stopObserving(name) {
      seen.push(`stop:${name}`);
    }
  }
  const emitter = new Observed();
  const first = emitter.addListener("change", (value) => seen.push(`a:${value}`));
  emitter.addListener("change", () => {
    throw new Error("listener failure");
  });
  const third = (value) => seen.push(`c:${value}`);
  emitter.addListener("change", third);
  assert.equal(emitter.listenerCount("change"), 3);
  const { errors } = captured(() => emitter.emit("change", 1));
  assert.deepEqual(seen, ["start:change", "a:1", "c:1"]);
  assert.equal(errors.length, 1, "a throwing listener is logged, the others still run");
  first.remove();
  emitter.removeListener("change", third);
  assert.equal(emitter.listenerCount("change"), 1);
  emitter.removeAllListeners("change");
  assert.equal(emitter.listenerCount("change"), 0);
  assert.deepEqual(seen.slice(-1), ["stop:change"]);
  // Removing again, or removing what was never added, is quiet.
  first.remove();
  emitter.removeAllListeners("nothing");
  assert.equal(seen.filter((entry) => entry.startsWith("stop:")).length, 1);
});

test("a native module has no enumerable members of its own, so expo-constants can spread it", () => {
  const module = new NativeModule();
  assert.deepEqual({ ...module }, {});
  assert.deepEqual(module.ViewPrototypes, {});
  assert.equal("__expo_module_name__" in module, true);
  assert.deepEqual(Object.keys(new SharedObject()), []);
  assert.equal(new SharedRef().nativeRefType, "unknown");
  assert.equal(new SharedRef().release(), undefined);
});

test("uuid v4 has the right shape and version bits, and v5 matches the published vectors", () => {
  const { uuidv4, uuidv5 } = createUuidFunctions(bytes);
  assert.match(uuidv4(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const dns = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
  assert.equal(uuidv5("python.org", dns), "886313e1-3b8a-5372-9b90-0c9aee199e5d");
  assert.equal(uuidv5("www.example.com", dns), "2ed6657d-e927-568b-95e1-2665a8aea6a2");
  // A name beyond ASCII encodes as UTF-8, with surrogate pairs as one character.
  const url = "6ba7b811-9dad-11d1-80b4-00c04fd430c8";
  const expected = (name) => {
    const space = Buffer.from(url.replace(/-/g, ""), "hex");
    const digest = createHash("sha1")
      .update(Buffer.concat([space, Buffer.from(name, "utf8")]))
      .digest();
    digest[6] = (digest[6] & 0x0f) | 0x50;
    digest[8] = (digest[8] & 0x3f) | 0x80;
    const hex = digest.subarray(0, 16).toString("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  };
  for (const name of ["", "é", "日本語", "😀 emoji", "x".repeat(200)])
    assert.equal(uuidv5(name, url), expected(name), JSON.stringify(name));
  assert.throws(() => uuidv5("x", "not a uuid"), /Invalid UUID namespace/);
});

test("sha1 matches node's for every padding boundary", () => {
  for (let length = 0; length < 140; length++) {
    const input = bytes(length);
    assert.equal(
      Buffer.from(sha1(input)).toString("hex"),
      createHash("sha1").update(input).digest("hex"),
      `length ${length}`,
    );
  }
});

test("globalThis.expo has every member the library reads, and install keeps one that exists", () => {
  const target = {};
  const expo = installExpoGlobal(target, { lookup: () => null, randomBytes: bytes });
  assert.equal(target.expo, expo);
  for (const name of [
    "EventEmitter",
    "NativeModule",
    "SharedObject",
    "SharedRef",
    "modules",
    "uuidv4",
    "uuidv5",
    "getViewConfig",
    "reloadAppAsync",
    "installOnUIRuntime",
    "isRunningOnQuest",
    "expoModulesCoreVersion",
    "cacheDir",
  ])
    assert.ok(name in expo, name);
  assert.equal("documentsDir" in expo, true);
  assert.equal(expo.documentsDir, undefined);
  assert.equal(expo.isRunningOnQuest, false);
  assert.deepEqual(Object.keys(expo.expoModulesCoreVersion).sort(), [
    "major",
    "minor",
    "patch",
    "version",
  ]);
  assert.deepEqual(expo.getViewConfig("Anything"), { validAttributes: {}, directEventTypes: {} });
  const again = installExpoGlobal(target, { lookup: () => null, randomBytes: bytes });
  assert.equal(again, expo, "an existing global is not replaced");
});

test("reloadAppAsync and installOnUIRuntime degrade: one warning, no crash", async () => {
  const expo = createExpoGlobal({ lookup: () => null, randomBytes: bytes });
  const { warnings } = captured(() => {
    expo.installOnUIRuntime({});
    expo.installOnUIRuntime({});
  });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /no worklet UI runtime/);
  const second = captured(() => expo.reloadAppAsync("test"));
  assert.equal(await second.result, undefined);
  assert.equal(second.warnings.length, 1);
});

test("modules: a registered plain object becomes an Expo module with its members intact", () => {
  let created = 0;
  const modules = createModules({
    NativeModule,
    lookup: (name) => {
      created++;
      return name === "Registered"
        ? {
            SOME_CONSTANT: 7,
            get live() {
              return "now";
            },
            ping: () => "pong",
          }
        : null;
    },
  });
  const module = modules.Registered;
  assert.ok(module instanceof NativeModule);
  assert.equal(module.SOME_CONSTANT, 7);
  assert.equal(module.live, "now");
  assert.equal(module.ping(), "pong");
  assert.equal(module.__expo_module_name__, "Registered");
  assert.equal(typeof module.addListener, "function");
  assert.deepEqual(module.ViewPrototypes, {});
  assert.deepEqual(Object.keys(module).sort(), ["SOME_CONSTANT", "live", "ping"]);
  assert.equal(modules.Registered, module, "the same object every time");
  assert.equal(created, 1);
  const seen = [];
  module.addListener("event", (value) => seen.push(value));
  module.emit("event", 3);
  assert.deepEqual(seen, [3]);
});

test("modules: an object that already is a NativeModule is used as it is, and a class instance keeps its methods", () => {
  class Own extends NativeModule {
    answer() {
      return this.value;
    }
    value = 42;
  }
  const own = new Own();
  class Plain {
    value = 5;
    answer() {
      return this.value;
    }
  }
  const modules = createModules({
    NativeModule,
    lookup: (name) => (name === "Own" ? own : name === "Plain" ? new Plain() : null),
  });
  assert.equal(modules.Own, own);
  assert.equal(modules.Own.__expo_module_name__, "Own");
  const { answer } = modules.Plain; // used unbound, as expo-linking does
  assert.equal(answer(), 5);
});

test("modules: the names Expo libraries probe by absence are undefined, and the lookup is not asked", () => {
  const asked = [];
  const modules = createModules({
    NativeModule,
    lookup: (name) => {
      asked.push(name);
      return null;
    },
  });
  const { warnings } = captured(() => {
    for (const name of ABSENT_MODULES) assert.equal(modules[name], undefined, name);
    assert.equal(modules.then, undefined);
    assert.equal(modules[Symbol.iterator], undefined);
  });
  assert.deepEqual(asked, []);
  assert.deepEqual(warnings, []);
  assert.equal("ExpoGo" in modules, false);
});

test("modules: a name nobody registered is a stand-in that warns once and answers like a platform without the feature", async () => {
  const modules = createModules({ NativeModule, lookup: () => null });
  const { result: module, warnings } = captured(() => {
    const module = modules.SomeModuleNobodySupports;
    void modules.SomeModuleNobodySupports;
    void module.doSomething;
    return module;
  });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /"SomeModuleNobodySupports" has no Roku support installed/);
  assert.ok(module instanceof NativeModule);
  assert.equal(module.__expo_module_name__, "SomeModuleNobodySupports");
  // Listening works and never fires.
  const subscription = module.addListener("anything", () => {});
  subscription.remove();
  assert.equal(module.doSomething(), undefined);
  assert.equal(await module.getThingAsync(), undefined);
  assert.equal(await module.isAvailableAsync(), false);
  assert.equal(await module.hasHardwareAsync(), false);
  assert.deepEqual(await module.requestCameraPermissionsAsync(), {
    status: "denied",
    granted: false,
    canAskAgain: false,
    expires: "never",
  });
  await assert.rejects(module.authenticateAsync(), { code: "ERR_UNAVAILABLE" });
  assert.throws(() => module.verifySignature(), { code: "ERR_UNAVAILABLE" });
  // Capitalised names are constants and classes: absent. Underscore names and probes too.
  assert.equal(module.SOME_CONSTANT, undefined);
  assert.equal(module.SomeClass, undefined);
  assert.equal(module._private, undefined);
  assert.equal(module.then, undefined);
});

test("modules: a module whose Roku code throws while starting becomes a stand-in with one warning", () => {
  const modules = createModules({
    NativeModule,
    lookup: () => {
      throw new Error("no storage yet");
    },
  });
  const { result, warnings } = captured(() => modules.Broken);
  assert.ok(result instanceof NativeModule);
  assert.equal(
    warnings.filter((text) => /failed to start \(no storage yet\)/.test(text)).length,
    1,
  );
});

test("modules: set, delete and enumerate, as registerWebModule needs", () => {
  const modules = createModules({ NativeModule, lookup: () => null });
  const web = new NativeModule();
  modules.WebOnly = web;
  assert.equal(modules.WebOnly, web);
  assert.deepEqual(Object.keys(modules), ["WebOnly"]);
  assert.equal(delete modules.WebOnly, true);
  assert.deepEqual(Object.keys(modules), []);
});

test("asExpoModule and standIn can be used directly", () => {
  const wrapped = asExpoModule("X", { a: 1 }, NativeModule);
  assert.equal(wrapped.a, 1);
  const { result } = captured(() => standIn("Y", NativeModule));
  assert.ok(result instanceof NativeModule);
});
