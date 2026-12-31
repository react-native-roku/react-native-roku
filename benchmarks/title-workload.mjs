import assert from "node:assert/strict";
import { createElement as h, Profiler } from "react";
import { NativeInput } from "@runtime/react-native/NativeInput.ts";
import { createNativeRoot } from "@runtime/direct/index.ts";
import { Pressable, Text, View } from "@runtime/react-native/primitives.ts";
import { RecordingSceneGraph } from "@runtime/testing/RecordingSceneGraph.ts";
import { TextRasterCache } from "@runtime/graphics/TextRasterCache.ts";
import { FontResources } from "@runtime/layout/FontResources.ts";
import { DirectLayout } from "@runtime/direct/layout.ts";

const scene = new RecordingSceneGraph();
const counts = {
  drawRequests: 0,
  rasterBytes: 0,
  fontLoads: 0,
  passes: 0,
  commits: 0,
  yogaSolves: 0,
};
const calculate = DirectLayout.prototype.calculate;
DirectLayout.prototype.calculate = function (...args) {
  counts.passes++;
  const before = this.calculations;
  const result = calculate.apply(this, args);
  counts.yogaSolves += this.calculations - before;
  return result;
};
const text = new FontResources(
  scene,
  {
    async ready() {
      counts.fontLoads++;
    },
    metrics(ref) {
      const size = scene.nodes.get(ref.id).fields.size;
      return { lineHeight: size * 1.2, width: (value) => Array.from(value).length * size * 0.5 };
    },
  },
  { defaultFamily: "Regular", assets: { Regular: "pkg:/regular.ttf", Bold: "pkg:/bold.ttf" } },
);
const textRaster = new TextRasterCache({
  async draw(runs, name) {
    counts.drawRequests++;
    counts.rasterBytes += runs[0].width * runs[0].height * 4;
    return "tmp:/" + name;
  },
  async delete() {},
  dispose() {},
});
const root = createNativeRoot(scene, {
  input: new NativeInput(),
  viewport: { width: 1280, height: 720 },
  text,
  textRaster,
  onError(error) {
    throw error;
  },
});
const titles = ["The landing", "Night train", "Atlas", "Crossing", "North of here", "The return"];
function label(value, fontSize, bold = false, tracked = false) {
  return h(
    Text,
    {
      numberOfLines: 1,
      style: {
        fontSize,
        fontFamily: bold ? "Bold" : "Regular",
        color: "#ffffff",
        letterSpacing: tracked ? 1 : 0,
      },
    },
    value,
  );
}
function Shelf({ index }) {
  return h(
    View,
    { style: { flexDirection: "row", height: 118 } },
    ...titles.map((name, id) =>
      h(
        Pressable,
        { key: id, nativeID: `card-${index}-${id}`, style: { width: 195, height: 112 } },
        h(View, { style: { height: 68, backgroundColor: "#39485d" } }),
        label(name, 16, false, true),
        label("2026", 12),
      ),
    ),
  );
}
function Title() {
  return h(
    View,
    { nativeID: "title", style: { width: 1280, padding: 28 } },
    label("North of here", 38, true, true),
    label("2026   •   1 h 52 min", 16),
    label("A conductor follows a lost passenger into the mountains.", 20),
    h(
      Pressable,
      { nativeID: "play", style: { width: 180, height: 48 } },
      label("Play", 18, true, true),
    ),
    label("Episodes", 24, true),
    ...titles.map((title, i) =>
      h(
        Pressable,
        { key: i, nativeID: `episode-${i}`, style: { height: 44 } },
        label(`${i + 1}. ${title}`, 18, false, true),
      ),
    ),
  );
}
function App({ open }) {
  return h(
    View,
    { style: { width: 1280, height: 720 } },
    h(
      View,
      { nativeID: "home", style: { display: open ? "none" : "flex" } },
      label("My list", 24, true),
      ...Array.from({ length: 4 }, (_, i) => h(Shelf, { index: i, key: i })),
    ),
    open ? h(Title) : null,
  );
}
const snapshot = () => ({
  ...counts,
  // Direct creates shared drawing fonts without waiting for a measurement font.
  fontCreates: scene.operations.filter(
    (entry) => entry.operation === "create" && entry.value === "font",
  ).length,
  nativeWrites: scene.operations.filter((entry) => entry.operation === "set").length,
});
const phases = {};
for (const [phase, open] of [
  ["home", false],
  ["coldOpen", true],
  ["back", false],
  ["warmOpen", true],
  ["warmBack", false],
]) {
  const before = snapshot();
  root.render(
    h(
      Profiler,
      {
        id: "catalog",
        onRender: () => {
          counts.commits++;
        },
      },
      h(App, { open }),
    ),
  );
  await root.whenCommitted();
  const after = snapshot();
  phases[phase] = Object.fromEntries(
    Object.entries(after).map(([name, value]) => [name, value - before[name]]),
  );
  const title = [...scene.nodes.values()].find((node) => node.fields.id === "title");
  assert.equal(Boolean(title), open, `Unexpected scene after ${phase}`);
  assert.ok(
    phases[phase].commits > 0 && phases[phase].passes > 0,
    `No committed transition for ${phase}`,
  );
}
root.unmount();
assert.equal(scene.nodes.size, 1, "The fixture leaked SceneGraph nodes");
process.stdout.write(JSON.stringify(phases));
