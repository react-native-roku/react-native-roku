import assert from "node:assert/strict";
import { test } from "node:test";
import { checkClassified, library, nativeMembers, printCounts } from "../shared/testSupport.mjs";
import { count, modules, props } from "./coverage.ts";
import { toRokuGradientProps } from "./gradientProps.ts";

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
    colors: [0xffff0000, 0xff0000ff],
    locations: [0, 1],
    startPoint: [0, 0],
    endPoint: [1, 1],
    dither: false,
    style: { width: 100 },
    testID: "g",
    children: "child",
  };
  assert.deepEqual(toRokuGradientProps(sent), {
    colors: [0xffff0000, 0xff0000ff],
    locations: [0, 1],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
    style: { width: 100 },
    testID: "g",
    children: "child",
  });
});

test("missing or malformed points and locations are left for the gradient's defaults", () => {
  assert.deepEqual(toRokuGradientProps({ colors: [1, 2] }), { colors: [1, 2] });
  assert.deepEqual(
    toRokuGradientProps({ colors: [1, 2], startPoint: [1], endPoint: null, locations: null }),
    { colors: [1, 2] },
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
