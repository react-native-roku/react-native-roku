import { createElement as h, type ReactNode } from "react";
import { expect, it } from "vitest";
import { flexLayoutStatistics } from "../layout/flexLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { normalizedSnapshot, recordingRasters } from "./incrementalCommit.fixture";
import { NativeInput } from "./NativeInput";
import { Text, View } from "./primitives";
import { fieldPlanStatistics } from "./root/fieldWalk";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

/** A wrapping text above containers that move, and one that is resized, when the text wraps. */
interface Props {
  readonly text: string;
  readonly extra?: boolean;
}

const textProvider = (scene: RecordingSceneGraph) => ({
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  fontAsset: () => "fixture:/regular.ttf",
  preparedFieldFont: () => scene.root,
  readRetainedFontLineHeight: () => 20,
});

const cell = (key: number) =>
  h(
    View,
    {
      key,
      nativeID: `cell-${key}`,
      style: {
        width: 120,
        height: 60,
        marginRight: 4,
        borderWidth: 2,
        borderRadius: 6,
        backgroundColor: "#223344",
      },
    },
    h(Text, { nativeID: `cell-text-${key}`, style: { width: 100, fontSize: 14 } }, `Cell ${key}`),
    h(View, { style: { width: 20, height: 20, backgroundColor: "#556677" } }),
  );

const screen = ({ text, extra }: Props): ReactNode =>
  h(
    View,
    { nativeID: "page", style: { width: 800, height: 700 } },
    h(Text, { nativeID: "heading", style: { width: 300 } }, text),
    ...Array.from({ length: 6 }, (_, row) =>
      h(
        View,
        {
          key: row,
          nativeID: `row-${row}`,
          style: { flexDirection: "row", height: 70, backgroundColor: "#101010" },
        },
        ...Array.from({ length: 5 }, (_, column) => cell(row * 10 + column)),
      ),
    ),
    // Takes what is left: the room it has changes with the heading.
    h(
      View,
      {
        nativeID: "rest",
        style: { flex: 1, borderWidth: 3, borderColor: "#aa0000", backgroundColor: "#202020" },
      },
      extra ? h(View, { style: { width: 10, height: 10 } }) : null,
    ),
  );

function mount() {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const rasters = recordingRasters();
  const root = createNativeRoot(scene, {
    viewport: { width: 1920, height: 1080 },
    input,
    graphics: { effects: true, composedMasks: true },
    textRaster: rasters.provider,
    text: textProvider(scene),
  });
  const render = async (props: Props) => {
    root.render(screen(props));
    for (let index = 0; index < 4; index++) {
      await root.whenCommitted();
      root.flush();
    }
  };
  return {
    scene,
    render,
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

async function fresh(props: Props) {
  const f = mount();
  try {
    await f.render(props);
    return normalizedSnapshot(f.scene);
  } finally {
    f.dispose();
  }
}

it("plans the containers a text moves and resizes by what moved, not the whole page", async () => {
  const f = mount();
  const texts = [
    "A short heading",
    "A heading long enough to wrap over a second line of this narrow box",
    "A heading that is much longer than that, which wraps over several lines of the narrow box it is in",
    "Short again",
  ];
  try {
    await f.render({ text: texts[0] });
    const nodes = f.scene.nodes.size;
    expect(nodes).toBeGreaterThan(150);
    for (const text of texts.slice(1)) {
      const plans = { ...fieldPlanStatistics },
        flex = { ...flexLayoutStatistics };
      await f.render({ text });
      // Planned from the committed walk: the six rows moved and the last one resized,
      // each with what is in it applied as it was.
      if (planned) expect(fieldPlanStatistics.sparse - plans.sparse, text).toBe(1);
      if (planned) expect(flexLayoutStatistics.nodes - flex.nodes).toBe(0);
      if (planned)
        expect(fieldPlanStatistics.visited - plans.visited, text).toBeLessThan(nodes / 2);
      expect(f.scene.nodes.size).toBe(nodes);
      expect(normalizedSnapshot(f.scene), text).toEqual(await fresh({ text }));
    }
    // The resized one gets a child while the text wraps.
    await f.render({ text: texts[1], extra: true });
    expect(normalizedSnapshot(f.scene)).toEqual(await fresh({ text: texts[1], extra: true }));
  } finally {
    f.dispose();
  }
});
