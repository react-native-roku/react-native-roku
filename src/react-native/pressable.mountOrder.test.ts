import { createElement as h } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import type { NativeViewHandle } from "./nativeViewHandle";
import { Pressable, Text } from "./primitives";

it("attaches the ref before the remote target exists and removes the target after releasing it", async () => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    input,
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 7 }) },
  });
  const seen: string[] = [];
  try {
    root.render(
      h(
        Pressable,
        {
          nativeID: "card",
          ref: (node: NativeViewHandle | null) => {
            seen.push(`${node ? "attach" : "detach"} targets=${input.targetCount}`);
            if (node) node.requestTVFocus();
          },
        },
        h(Text, null, "Card"),
      ),
    );
    await root.whenCommitted();
    await root.whenCommitted();
    root.unmount();
    await root.whenCommitted();
    // Merging the bind and input-target effects would show targets=1 on attach
    // and targets=0 on detach, which a ref callback can observe.
    expect(seen).toEqual(["attach targets=0", "detach targets=1"]);
    expect(scene.operations.filter((o) => o.field === "gainFocus")).toHaveLength(1);
  } finally {
    input.dispose();
  }
});
