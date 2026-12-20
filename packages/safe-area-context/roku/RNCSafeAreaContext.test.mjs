import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

// The module imports react-native; give it the one value it reads, a window we can change.
const hooks = `
export async function resolve(specifier, context, next) {
  if (specifier === "react-native") return { url: "data:text/javascript,export const Dimensions = { get(name) { if (globalThis.__windowThrows) throw new Error('no window'); return name === 'window' ? globalThis.__window : undefined; } };", shortCircuit: true };
  return next(specifier, context);
}`;
register("data:text/javascript," + encodeURIComponent(hooks));

const { default: createModule } = await import("./RNCSafeAreaContext.ts");

test("getConstants gives initialWindowMetrics: no insets, the window as the frame", () => {
  globalThis.__window = { width: 1280, height: 720, scale: 1, fontScale: 1 };
  const { initialWindowMetrics } = createModule({}).getConstants();
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  assert.deepEqual(initialWindowMetrics, {
    insets: zero,
    verticalCornerAdaptedInsets: zero,
    horizontalCornerAdaptedInsets: zero,
    frame: { x: 0, y: 0, width: 1280, height: 720 },
  });
});

test("it follows the window at the time of the call", () => {
  const module = createModule({});
  globalThis.__window = { width: 1920, height: 1080 };
  assert.equal(module.getConstants().initialWindowMetrics.frame.width, 1920);
  globalThis.__window = { width: 1280, height: 720 };
  assert.equal(module.getConstants().initialWindowMetrics.frame.width, 1280);
});

test("a window with no size gives no metrics, which the library reads as null", () => {
  globalThis.__window = { width: 0, height: 0 };
  assert.deepEqual(createModule({}).getConstants(), {});
  globalThis.__window = undefined;
  assert.deepEqual(createModule({}).getConstants(), {});
});

test("a window that throws never takes the library's import down", () => {
  globalThis.__windowThrows = true;
  try {
    assert.deepEqual(createModule({}).getConstants(), {});
  } finally {
    globalThis.__windowThrows = false;
  }
});

test("the module has exactly the members the library's spec declares", () => {
  assert.deepEqual(Object.keys(createModule({})), ["getConstants"]);
});
