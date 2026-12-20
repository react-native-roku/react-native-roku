import assert from "node:assert/strict";
import { test } from "node:test";
import { checkClassified, library, nativeMembers, printCounts } from "../shared/testSupport.mjs";
import { count, modules, props } from "./coverage.ts";
import { argbToHex, toRokuGradientProps } from "./gradientProps.ts";

const gradient = library("expo-linear-gradient");

test("every prop of the native view is classified", () => {
  const names = new Set(
    [...nativeMembers(gradient.folder, "ExpoLinearGradient")]
      .filter(([, kind]) => kind === "prop")
      .map(([name]) => name),
  );
  assert.ok(names.has("colors") && names.has("borderRadii"), "parser guard");
  checkClassified("prop", names, props);
});

test("the view name the library asks for is the one this package registers", () => {
  assert.match(
    gradient.read("build/NativeLinearGradient.ios.js"),
    /requireNativeView\('ExpoLinearGradient'\)/,
  );
  assert.match(
    gradient.read("build/NativeLinearGradient.android.js"),
    /requireNativeView\('ExpoLinearGradient'\)/,
  );
  // The plain file is the shim this package replaces.
  assert.match(gradient.read("build/NativeLinearGradient.js"), /not available on this platform/);
  checkClassified("module", new Set(["ExpoLinearGradient"]), modules);
});

test("the props LinearGradient.js sends become the props of Roku's gradient", () => {
  const sent = {
    colors: [0xffff0000 | 0, 0xff0000ff | 0],
    locations: [0, 1],
    startPoint: [0, 0],
    endPoint: [1, 1],
    dither: false,
    style: { width: 100 },
    testID: "g",
    children: "child",
  };
  assert.deepEqual(toRokuGradientProps(sent), {
    colors: ["#ff0000ff", "#0000ffff"],
    locations: [0, 1],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
    style: { width: 100 },
    testID: "g",
    children: "child",
  });
});

test("missing or malformed points and locations are left for the gradient's defaults", () => {
  assert.deepEqual(toRokuGradientProps({ colors: [1, 2] }), { colors: ["#00000100", "#00000200"] });
  assert.deepEqual(
    toRokuGradientProps({ colors: [1, 2], startPoint: [1], endPoint: null, locations: null }),
    { colors: ["#00000100", "#00000200"] },
  );
  assert.deepEqual(toRokuGradientProps({}), { colors: [] });
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-linear-gradient ${gradient.version} on Roku`,
    { "view props": props, modules },
    count,
  );
});

// The numbers react-native-roku's processColor gives (a signed 0xAARRGGBB integer, as on Android).
const processed = {
  "#ff3366": -52378,
  "#3366ff": -13408513,
  "rgba(0,0,0,0.5)": -2147483648,
  transparent: 0,
  "#ffffff": -1,
};

test("processColor numbers (signed ARGB, often negative) become the colors the gradient reads", () => {
  assert.equal(argbToHex(processed["#ff3366"]), "#ff3366ff");
  assert.equal(argbToHex(processed["#3366ff"]), "#3366ffff");
  assert.equal(argbToHex(processed["rgba(0,0,0,0.5)"]), "#00000080");
  assert.equal(argbToHex(processed.transparent), "#00000000");
  assert.equal(argbToHex(processed["#ffffff"]), "#ffffffff");
  assert.deepEqual(
    toRokuGradientProps({ colors: Object.values(processed), locations: [0, 0.25, 0.5, 0.75, 1] }),
    {
      colors: ["#ff3366ff", "#3366ffff", "#00000080", "#00000000", "#ffffffff"],
      locations: [0, 0.25, 0.5, 0.75, 1],
    },
  );
});

test("strings, undefined and null entries go through unchanged; no colors gives an empty list", () => {
  assert.deepEqual(toRokuGradientProps({ colors: ["#ff3366", undefined, null, "red"] }).colors, [
    "#ff3366",
    undefined,
    null,
    "red",
  ]);
  assert.deepEqual(toRokuGradientProps({}).colors, []);
});

test("the numbers follow react-native-roku's processColor rule applied to the real color parser", async () => {
  // processColor is `(n << 24) | (n >>> 8) | 0` on normalize-colors' 0xRRGGBBAA; this
  // runs that rule on the real parser when it is installed beside react-native-roku.
  const { createRequire } = await import("node:module");
  let normalize;
  try {
    normalize = createRequire(import.meta.url)("@react-native/normalize-colors");
  } catch {
    try {
      normalize = createRequire(new URL("../../../../package.json", import.meta.url))(
        "@react-native/normalize-colors",
      );
    } catch {
      return;
    }
  }
  for (const [color, number] of Object.entries(processed)) {
    const n = normalize(color);
    assert.equal((n << 24) | (n >>> 8) | 0, number, color);
  }
});
