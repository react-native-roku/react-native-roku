import assert from "node:assert/strict";
import { test } from "node:test";
import {
  insetsEvent,
  metricsFor,
  rokuInsets,
  sameRect,
  usableFrame,
  usableSize,
  windowMetrics,
} from "./metrics.ts";

const ZERO = { top: 0, right: 0, bottom: 0, left: 0 };

test("Roku reports no unsafe border: every inset is 0", () => {
  assert.deepEqual(rokuInsets(), ZERO);
});

test("the metrics of a view carry the frame and the same insets for every corner adaptation", () => {
  const metrics = metricsFor({ x: 10, y: 20, width: 300, height: 200 });
  assert.deepEqual(metrics, {
    insets: ZERO,
    verticalCornerAdaptedInsets: ZERO,
    horizontalCornerAdaptedInsets: ZERO,
    frame: { x: 10, y: 20, width: 300, height: 200 },
  });
});

test("the metrics do not alias the frame the caller passed", () => {
  const frame = { x: 0, y: 0, width: 1, height: 1 };
  const metrics = metricsFor(frame);
  assert.notEqual(metrics.frame, frame);
});

test("initialWindowMetrics is the window as frame, or null while the window has no size", () => {
  assert.deepEqual(windowMetrics({ width: 1280, height: 720 })?.frame, {
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
  });
  for (const bad of [null, undefined, {}, { width: 0, height: 720 }, { width: 1280, height: 0 }])
    assert.equal(windowMetrics(bad), null, JSON.stringify(bad));
  for (const bad of [
    { width: NaN, height: 1 },
    { width: 1, height: Infinity },
    { width: "1", height: 1 },
  ])
    assert.equal(windowMetrics(bad), null, JSON.stringify(bad));
});

test("usableSize and usableFrame accept finite positive sizes only", () => {
  assert.equal(usableSize({ width: 1, height: 1 }), true);
  assert.equal(usableSize({ width: -1, height: 1 }), false);
  assert.equal(usableFrame({ x: 0, y: 0, width: 1, height: 1 }), true);
  assert.equal(usableFrame({ x: NaN, y: 0, width: 1, height: 1 }), false);
  assert.equal(usableFrame({ x: 0, y: 0, width: 0, height: 1 }), false);
  assert.equal(usableFrame(undefined), false);
});

test("sameRect compares all four numbers", () => {
  const a = { x: 0, y: 0, width: 1, height: 2 };
  assert.equal(sameRect(a, { ...a }), true);
  for (const key of Object.keys(a)) assert.equal(sameRect(a, { ...a, [key]: 9 }), false, key);
  assert.equal(sameRect(null, a), false);
});

test("the insets event has the shape the library reads from nativeEvent", () => {
  const event = insetsEvent({ x: 0, y: 0, width: 5, height: 6 });
  assert.deepEqual(Object.keys(event), ["nativeEvent"]);
  assert.deepEqual(Object.keys(event.nativeEvent).sort(), [
    "frame",
    "horizontalCornerAdaptedInsets",
    "insets",
    "verticalCornerAdaptedInsets",
  ]);
});
