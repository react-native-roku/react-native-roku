import assert from "node:assert/strict";
import test from "node:test";
import { button, nextItemId } from "./router-stack/controls.ts";

test("moving focus changes the button color without moving the next target", () => {
  const { backgroundColor: idle, ...resting } = button({ focused: false });
  const { backgroundColor: highlight, ...focused } = button({ focused: true });
  assert.notEqual(idle, highlight);
  assert.deepEqual(resting, focused);
});

test("the shelf starts at zero and the home buttons start at one", () => {
  assert.equal(nextItemId("0"), "1");
  assert.equal(nextItemId("1"), "2");
  assert.equal(nextItemId("009"), "10");
  assert.equal(nextItemId(String(Number.MAX_SAFE_INTEGER - 1)), String(Number.MAX_SAFE_INTEGER));
});

test("a link without a safe numeric successor offers no next item", () => {
  for (const id of [undefined, "", " ", "film", "-1", "2.5", "1e3", "0x10", "9007199254740991"]) {
    assert.equal(nextItemId(id), undefined, String(id));
  }
});
