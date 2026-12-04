import { createElement as h, createRef, useLayoutEffect } from "react";
import { expect, it } from "vitest";
import { View } from "../react-native/primitives";
import type { NativeViewHandle } from "../react-native/nativeViewHandle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createDirectRoot } from "./root";

it("binds a layout-effect override to the new view and lets each declarative field take ownership", async () => {
  const scene = new RecordingSceneGraph();
  const root = createDirectRoot(scene, {
    text: { prepare() {}, metrics: () => ({ width: () => 10, lineHeight: 20 }) },
    viewport: { width: 100, height: 100 },
  });
  const ref = createRef<NativeViewHandle>();
  function Row({ height, opacity, adjust }: { height: number; opacity: number; adjust: boolean }) {
    useLayoutEffect(() => {
      if (adjust) ref.current!.setNativeProps({ style: { height: 40, opacity: 0.3 } });
    }, []);
    return h(View, { ref, nativeID: "row", style: { height, opacity } });
  }
  const render = (key: number, height: number, opacity: number, adjust: boolean) =>
    root.render(
      h(View, {}, h(Row, { key, height, opacity, adjust }), h(View, { nativeID: "next" })),
    );
  const fields = (id: string) =>
    [...scene.nodes.values()].find((node) => node.fields.id === id)!.fields;
  try {
    render(1, 10, 1, true);
    expect(fields("row").opacity).toBe(0.3);
    expect(fields("next").translation).toEqual([0, 40]);
    const row = [...scene.nodes.values()].find((node) => node.fields.id === "row")!;
    scene.set(row, "opacity", 0.9);
    root.refreshNative();
    expect(row.fields.opacity).toBe(0.3);
    render(1, 20, 1, true);
    expect(fields("next").translation).toEqual([0, 20]);
    expect(fields("row").opacity).toBe(0.3);
    render(1, 20, 0.7, true);
    expect(fields("row").opacity).toBe(0.7);
    ref.current!.setNativeProps({ style: { height: 70 } });
    render(2, 12, 1, false);
    await root.whenCommitted();
    expect(fields("next").translation).toEqual([0, 12]);
    expect(fields("row").opacity).toBe(1);
  } finally {
    root.unmount();
  }
});
