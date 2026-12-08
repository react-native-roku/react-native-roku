import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList } from "./flatList";
import { SectionList } from "./sectionList";
import { NativeInput } from "./NativeInput";
import { Text, View } from "./primitives";
import { RefreshControl, experimental_LayoutConformance } from "./refreshControl";
import { ScrollView } from "./scrollView";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
async function mount(children: ReturnType<typeof createElement>) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    root = createNativeRoot(scene, { input, text, viewport: { width: 400, height: 300 } });
  root.render(createElement(View, { style: { width: 400, height: 300 } }, children));
  for (let index = 0; index < 5; index++) {
    await root.whenCommitted();
    root.flush();
  }
  return {
    scene,
    stop() {
      root.unmount();
      input.dispose();
    },
  };
}
const labels = (scene: RecordingSceneGraph) =>
  [...scene.nodes.values()].map((node) => node.fields.text ?? node.fields.id).filter(Boolean);

describe("RefreshControl", () => {
  it("draws nothing and never refreshes", async () => {
    const onRefresh = vi.fn();
    const plain = await mount(createElement(View, { nativeID: "only" }));
    const withControl = await mount(
      createElement(
        View,
        { nativeID: "only" },
        createElement(RefreshControl, {
          refreshing: true,
          onRefresh,
          tintColor: "#fff",
          colors: ["red"],
        }),
      ),
    );
    try {
      expect(withControl.scene.nodes.size).toBe(plain.scene.nodes.size);
    } finally {
      plain.stop();
      withControl.stop();
    }
    expect(onRefresh).not.toHaveBeenCalled();
    expect(RefreshControl({ refreshing: false })).toBeNull();
  });

  it("is accepted and ignored as the refreshControl of a ScrollView", async () => {
    const onRefresh = vi.fn();
    const f = await mount(
      createElement(
        ScrollView,
        { refreshControl: createElement(RefreshControl, { refreshing: false, onRefresh }) },
        createElement(Text, {}, "scroll body"),
      ),
    );
    try {
      expect(labels(f.scene)).toContain("scroll body");
    } finally {
      f.stop();
    }
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("is accepted and ignored by FlatList and SectionList, with refreshing and onRefresh", async () => {
    const onRefresh = vi.fn();
    const f = await mount(
      createElement(FlatList<string>, {
        data: ["alpha", "beta"],
        keyExtractor: (item: string) => item,
        refreshing: true,
        onRefresh,
        refreshControl: createElement(RefreshControl, { refreshing: true, onRefresh }),
        renderItem: ({ item }) => createElement(Text, {}, item),
      }),
    );
    const sections = await mount(
      createElement(SectionList<string>, {
        sections: [{ title: "s", data: ["gamma"] }],
        keyExtractor: (item: string) => item,
        refreshing: false,
        onRefresh,
        renderItem: ({ item }) => createElement(Text, {}, item),
      }),
    );
    try {
      expect(labels(f.scene)).toEqual(expect.arrayContaining(["alpha", "beta"]));
      expect(labels(sections.scene)).toContain("gamma");
    } finally {
      f.stop();
      sections.stop();
    }
    expect(onRefresh).not.toHaveBeenCalled();
  });
});

describe("experimental_LayoutConformance", () => {
  it("renders its children unchanged for either mode", async () => {
    for (const mode of ["strict", "compatibility"] as const) {
      const f = await mount(
        createElement(
          experimental_LayoutConformance,
          { mode },
          createElement(Text, {}, "inside " + mode),
        ),
      );
      try {
        expect(labels(f.scene)).toContain("inside " + mode);
      } finally {
        f.stop();
      }
    }
  });
});
