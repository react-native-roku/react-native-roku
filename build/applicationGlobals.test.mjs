import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { transform } from "esbuild";
import {
  absentApplicationGlobals,
  applicationGlobalDefines,
  createApplicationGlobals,
  hideApplicationGlobals,
} from "./applicationGlobals.mjs";

test("the host and preview masks follow the recorded Roku firmware inventory", () => {
  const profile = JSON.parse(readFileSync(new URL("./rokuGlobals.json", import.meta.url)));
  assert.equal(profile.schema, 1);
  assert.equal(profile.devices.length, 2);
  assert.equal(new Set(profile.names).size, profile.names.length);
  for (const { firmware, globals } of profile.devices) {
    assert.match(firmware["software-version"], /^\d+\.\d+\.\d+$/);
    assert.ok(firmware["software-build"]);
    assert.deepEqual(Object.keys(globals).sort(), profile.names);
  }
  for (const [host, observation] of Object.entries(profile.hosts)) {
    const absent = new Set(absentApplicationGlobals(profile, host));
    assert.ok(absent.has("WebSocket"));
    assert.ok(absent.has("structuredClone"));
    assert.equal(absent.has("Object"), false);
    const available = Object.fromEntries(
      Object.keys(observation.globals).map((name) => [name, name]),
    );
    const scoped = createApplicationGlobals(available, absent);
    for (const name of Object.keys(observation.globals)) {
      if (observation.globals[name] === "undefined") continue;
      const missing = profile.devices.some(({ globals }) =>
        ["undefined", "throws"].includes(globals[name]),
      );
      assert.equal(name in scoped, !missing, `${host}.${name}`);
    }
  }
});

test("the application sees Roku globals while the preview retains its browser APIs", async () => {
  const browser = { WebSocket: class BrowserSocket {}, window: {}, Date };
  const absent = ["WebSocket", "window"];
  const application = createApplicationGlobals(browser, absent);
  const { code } = await transform(
    `return {
      free: typeof WebSocket,
      qualified: typeof globalThis.WebSocket,
      browserWindow: typeof window,
      names: Object.keys(globalThis),
      local: ((window) => window)("local"),
      clock: Date,
    };`,
    { define: applicationGlobalDefines(absent, "application") },
  );
  const read = new Function("application", code);
  assert.deepEqual(read(application), {
    free: "undefined",
    qualified: "undefined",
    browserWindow: "undefined",
    names: ["Date"],
    local: "local",
    clock: Date,
  });
  assert.equal("WebSocket" in application, false);
  assert.equal(Object.getOwnPropertyDescriptor(application, "window"), undefined);
  Object.defineProperty(application, "WebSocket", {
    value: class RokuSocket {},
    configurable: true,
  });
  assert.equal(read(application).free, "function");
  assert.equal(browser.WebSocket.name, "BrowserSocket");
  assert.equal(application.globalThis, application);
});

test("the host renderer hides globals absent on one supported firmware", () => {
  const profile = {
    hosts: { node: { globals: { Date: "function", WebSocket: "function", extra: "object" } } },
    devices: [
      { globals: { Date: "function", WebSocket: "undefined", extra: "object" } },
      { globals: { Date: "function", WebSocket: "undefined", extra: "undefined" } },
    ],
  };
  const absent = absentApplicationGlobals(profile, "node");
  const host = { Date, WebSocket: class HostSocket {}, extra: {} };
  hideApplicationGlobals(host, absent);
  assert.deepEqual(host, { Date });
});
