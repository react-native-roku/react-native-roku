import assert from "node:assert/strict";
import test from "node:test";
import { settingsRastersLoaded } from "./settingsRaster.mjs";

const poster = '<Poster uri="tmp:/react-native-roku-text-run/text-1.png" loadStatus="3" />';
const tracked =
  '<RenderableNode name="settings-tracked"><Label visible="false" />' +
  poster +
  "</RenderableNode>";
const shadowed = tracked.replace("settings-tracked", "settings-shadowed");
const direct = (name) => poster.replace("<Poster ", '<Poster name="' + name + '" ');

test("settings accepts both direct and wrapped loaded text images", () => {
  assert.ok(settingsRastersLoaded(tracked + shadowed));
  assert.ok(settingsRastersLoaded(direct("settings-shadowed") + direct("settings-tracked")));
});
test("settings requires a loaded visible image for each specific text", () => {
  for (const bad of [
    tracked,
    tracked + tracked,
    tracked + shadowed.replace('loadStatus="3"', 'loadStatus="1"'),
    tracked + shadowed.replace("tmp:", "pkg:"),
    tracked + shadowed.replace("<Poster ", '<Poster visible="false" '),
    tracked + shadowed.replace("<RenderableNode ", '<RenderableNode visible="false" '),
    tracked + shadowed.replace(poster, "") + poster,
    tracked + shadowed.replace(poster, "<RenderableNode>" + poster + "</RenderableNode>"),
    tracked + shadowed.replace(poster, direct("settings-tracked")),
  ])
    assert.equal(settingsRastersLoaded(bad), false, bad);
});
