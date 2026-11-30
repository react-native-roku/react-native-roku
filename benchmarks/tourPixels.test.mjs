import assert from "node:assert/strict";
import test from "node:test";
import { screenBox, tourPixels } from "./consumers/tourPixels.mjs";

// A scene shaped like the adapter tour's: translations are relative to the parent.
const xml = `<?xml version="1.0" encoding="UTF-8" ?>
<app-ui><topscreen><screen focused="true">
<Scene translation="{0, 0}" bounds="{0, 0, 1920, 1080}">
<Group translation="{60, 129}" bounds="{60, 129, 1800, 120}">
<RenderableNode name="tour-gradient" bounds="{0, 0, 200, 120}"><Effect bounds="{0, 0, 200, 120}" /></RenderableNode>
<RenderableNode name="tour-expo-gradient" translation="{224, 0}" bounds="{224, 0, 200, 120}" />
<RenderableNode name="tour-svg" translation="{448, 0}" bounds="{448, 0, 120, 120}" />
</Group>
<Label name="tour-animated" translation="{60, 300}" bounds="{60, 300, 200, 12}" />
</Scene></screen></topscreen></app-ui>`;

/** A 1920×1080 RGB screenshot with the tour's circle and gradients drawn. */
function screenshot({ circle = [250, 204, 21], flip = false } = {}) {
  const rgb = Buffer.alloc(1920 * 1080 * 3);
  const set = (x, y, [r, g, b]) => rgb.set([r, g, b], 3 * (y * 1920 + x));
  for (let y = 0; y < 1080; y++) for (let x = 0; x < 1920; x++) set(x, y, [16, 16, 20]);
  for (let y = 129; y < 249; y++)
    for (let x = 508; x < 628; x++)
      if ((x - 568) ** 2 + (y - 189) ** 2 <= 50 ** 2) set(x, y, circle);
  const gradient = (left, from, to) => {
    for (let y = 129; y < 249; y++) {
      const t = (y - 129) / 119;
      for (let x = left; x < left + 200; x++)
        set(
          x,
          y,
          from.map((value, index) => Math.round(value + (to[index] - value) * (flip ? 1 - t : t))),
        );
    }
  };
  gradient(60, [52, 86, 192], [192, 52, 86]);
  gradient(284, [52, 192, 86], [52, 86, 192]);
  return rgb;
}

test("screen boxes add up the translations of a node's ancestors", () => {
  assert.deepEqual(screenBox(xml, "tour-svg"), { x: 508, y: 129, width: 120, height: 120 });
  assert.deepEqual(screenBox(xml, "tour-gradient"), { x: 60, y: 129, width: 200, height: 120 });
  assert.equal(screenBox(xml, "tour-animated").width, 200);
  assert.equal(screenBox(xml, "missing"), undefined);
});

test("the tour's circle and gradients pass when drawn and fail when not", () => {
  assert.deepEqual(tourPixels(screenshot(), xml), {
    svg: "PASS circle drawn",
    "linear-gradient": "PASS top to bottom",
    "expo-linear-gradient": "PASS top to bottom",
  });
  const blank = tourPixels(screenshot({ circle: [16, 16, 20], flip: true }), xml);
  assert.match(blank.svg, /^FAIL/);
  assert.match(blank["linear-gradient"], /^FAIL/);
  assert.match(blank["expo-linear-gradient"], /^FAIL/);
  assert.match(tourPixels(screenshot(), "<app-ui></app-ui>").svg, /not in the scene/);
});
