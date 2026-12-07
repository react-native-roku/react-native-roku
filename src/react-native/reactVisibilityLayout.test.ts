import { Activity, createElement, Suspense, type ReactElement } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { type NativeHostContextValue, useNativeHost } from "./nativeHostContext";
import { Text, View } from "./primitives";

function fixture() {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 240, height: 120 },
    text: {
      prepare() {},
      fontAsset: () => "pkg:/fonts/fixture.ttf",
      metrics: () => ({ lineHeight: 18, width: (text) => text.length * 9 }),
    },
  });
  let host!: NativeHostContextValue;
  function Probe() {
    host = useNativeHost();
    return null;
  }
  const row = (nativeID: string, height: number) =>
    createElement(View, { nativeID, style: { height, flexShrink: 0 } });
  return {
    root,
    row,
    width: (nativeID: string) => host.placement(nativeID)?.global.width,
    top: (nativeID: string) => host.placement(nativeID)?.global.y,
    async show(content: ReactElement) {
      root.runSync(() =>
        root.render(createElement(View, null, createElement(Probe), content, row("next", 10))),
      );
      await root.whenCommitted();
    },
  };
}

it("removes a hidden Activity from flex layout and restores its space when shown", async () => {
  const f = fixture();
  const content = (mode: "visible" | "hidden") =>
    createElement(Activity, { mode, children: f.row("activity", 40) });
  try {
    await f.show(content("visible"));
    expect(f.top("next")).toBe(40);
    await f.show(content("hidden"));
    expect(f.top("next")).toBe(0);
    await f.show(content("visible"));
    expect(f.top("next")).toBe(40);
  } finally {
    f.root.unmount();
  }
});

it("gives a Suspense fallback the space of the hidden primary content", async () => {
  const f = fixture();
  const pending = new Promise<never>(() => {});
  function Content({ suspended }: { suspended: boolean }) {
    if (suspended) throw pending;
    return f.row("primary", 40);
  }
  const content = (suspended: boolean) =>
    createElement(
      Suspense,
      { fallback: f.row("fallback", 25) },
      createElement(Content, { suspended }),
    );
  try {
    await f.show(content(false));
    expect(f.top("next")).toBe(40);
    await f.show(content(true));
    expect(f.top("fallback")).toBe(0);
    expect(f.top("next")).toBe(25);
  } finally {
    f.root.unmount();
  }
});

it("remeasures a paragraph when React hides and restores nested Text", async () => {
  const f = fixture();
  const child = createElement(Text, null, "bravo");
  const content = (mode: "visible" | "hidden") =>
    createElement(
      Text,
      { nativeID: "label", style: { alignSelf: "flex-start" } },
      "A",
      createElement(Activity, { mode, children: child }),
    );
  try {
    await f.show(content("visible"));
    const visible = f.width("label")!;
    expect(visible).toBeGreaterThan(30);
    await f.show(content("hidden"));
    expect(f.width("label")).toBeLessThan(visible / 2);
    await f.show(content("visible"));
    expect(f.width("label")).toBe(visible);
  } finally {
    f.root.unmount();
  }
});
