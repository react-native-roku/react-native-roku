import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

// The replacement imports react-native; give it the one value it reads.
const hooks = `
export async function resolve(specifier, context, next) {
  if (specifier === "react-native") return { url: "data:text/javascript,export const Platform = { OS: 'roku' };", shortCircuit: true };
  return next(specifier, context);
}`;
register("data:text/javascript," + encodeURIComponent(hooks));

const { default: Platform } = await import("./files/Platform.ts");

test("OS is roku and the DOM flags are false", () => {
  assert.equal(Platform.OS, "roku");
  assert.equal(Platform.isDOMAvailable, false);
  assert.equal(Platform.canUseEventListeners, false);
  assert.equal(Platform.canUseViewport, false);
  assert.equal(Platform.isAsyncDebugging, false);
  assert.equal(Platform.isQuest, false);
});

test("select follows the library's rule: system key, then native, then default, else undefined", () => {
  assert.equal(Platform.select({ roku: 1, native: 2, default: 3 }), 1);
  assert.equal(Platform.select({ ios: 1, native: 2, default: 3 }), 2);
  assert.equal(Platform.select({ ios: 1, default: 3 }), 3);
  assert.equal(Platform.select({ ios: 1 }), undefined);
  assert.equal(Platform.select({ roku: undefined, default: 3 }), undefined);
});
