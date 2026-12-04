import { createElement as h, useContext, useLayoutEffect, useState } from "react";
import { expect, it, vi } from "vitest";
import { NativeHostContext, type NativeHostContextValue } from "../react-native/nativeHostContext";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createDirectRoot } from "./root";

function mount() {
  const port = new RecordingSceneGraph();
  const root = createDirectRoot(port, {
    viewport: { width: 300, height: 200 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: (t) => 8 * t.length }) },
  });
  let current!: NativeHostContextValue;
  function ReadHost() {
    current = useContext(NativeHostContext)!;
    return null;
  }
  return { port, root, host: () => current, reader: h(ReadHost) };
}

it("publishes committed placements with local geometry and transformed ancestors on demand", async () => {
  const { port, root, host, reader } = mount();
  const child = h("group", {
    layout: { id: "card", nativeTag: 3, style: { marginLeft: 6, width: 50, height: 18 } },
  });
  const render = (scroll: number, hidden = false) =>
    root.render(
      h(
        "group",
        {
          layout: {
            id: "home",
            style: { width: 180, height: 80, display: hidden ? "none" : "flex", marginLeft: 20 },
          },
        },
        reader,
        h(
          "group",
          {
            layout: {
              id: "row",
              scrollTranslation: [scroll, 0],
              style: { width: 150, height: 70 },
            },
          },
          child,
        ),
      ),
    );
  render(-3);
  await root.whenCommitted();
  expect(host().placementId?.(3)).toBe("card");
  expect(host().placement("card")).toMatchObject({
    visible: true,
    parentID: "row",
    global: { x: 23 },
    local: { x: 6 },
  });
  expect(host().focusScrollExtent?.("card", "row")).toEqual({ x: 6, y: 0, width: 50, height: 18 });
  const native = host().placement("card")!.handle.nativeRef;
  port.operations.length = 0;
  render(-15);
  expect(host().placement("card")?.global.x).toBe(11);
  expect(port.operations.filter((o) => o.operation === "set").map((o) => o.field)).toEqual([
    "translation",
  ]);
  render(-15, true);
  expect(host().placement("card")?.visible).toBe(false);
  expect(port.root.children[0].fields.visible).toBe(false);
  render(0);
  expect(host().placement("card")).toMatchObject({
    visible: true,
    global: { x: 26 },
    handle: { nativeRef: native },
  });
  root.render(null);
  expect(host().placement("card")).toBeUndefined();
  expect(host().placementId?.(3)).toBeUndefined();
  root.unmount();
});

it("delivers the latest local onLayout after native writes and skips retired or unchanged rectangles", async () => {
  const { port, root } = mount();
  const seen: number[] = [];
  const callback = vi.fn((e: { nativeEvent: { layout: { width: number } } }) => {
    expect(port.root.children[0].fields.width).toBe(e.nativeEvent.layout.width);
    seen.push(e.nativeEvent.layout.width);
  });
  const render = (width: number, color: string) =>
    root.render(
      h("rectangle", {
        fields: { color },
        layout: { id: "tile", style: { width, height: 22 }, onLayout: callback },
      }),
    );
  render(30, "0xff0000ff");
  expect(port.root.children[0].fields.width).toBe(30);
  await root.whenCommitted();
  render(30, "0x000000ff");
  await root.whenCommitted();
  render(40, "0xff0000ff");
  render(45, "0xff0000ff");
  await root.whenCommitted();
  render(50, "0xff0000ff");
  root.unmount();
  await Promise.resolve();
  expect(seen).toEqual([30, 45]);
});

it("gives duplicate IDs stable native and registry names across paint commits", () => {
  const { port, root, host, reader } = mount();
  const render = (color: string) =>
    root.render(
      h(
        "group",
        null,
        reader,
        h("rectangle", {
          fields: { id: "a" },
          layout: { id: "a", nativeTag: 1, style: { width: 4, height: 4 } },
        }),
        h("rectangle", {
          fields: { id: "a", color },
          layout: { id: "a", nativeTag: 2, style: { width: 4, height: 4 } },
        }),
      ),
    );
  render("0x000000ff");
  render("0xffffffff");
  expect(port.root.children[0].children.map((node) => node.fields.id)).toEqual(["a", "a~2"]);
  expect(host().placementId?.(2)).toBe("a~2");
  expect(host().placement("a~2")?.handle.nativeRef).toBe(port.root.children[0].children[1]);
  root.unmount();
});

it("can mount a Label while the preview font provider in another bundle is pending", () => {
  const port = new RecordingSceneGraph();
  const pending = () => {
    throw Object.assign(new Error("Font metrics were requested before readiness"), {
      code: "C04_FONT_PENDING",
    });
  };
  const root = createDirectRoot(port, {
    viewport: { width: 200, height: 100 },
    text: { prepare() {}, metrics: pending, nativeLabelFont: pending },
  });
  root.render(h("label", { layout: { scalarText: "Ready", style: { fontSize: 18 } } }));
  expect(port.root.children[0].fields.text).toBe("Ready");
  root.unmount();
});

it("issues both commits when a layout effect immediately renders another state", () => {
  const { root, port } = mount();
  function Title() {
    const [value, setValue] = useState("first");
    useLayoutEffect(() => {
      setValue("second");
    }, []);
    return h("label", { layout: { scalarText: value } });
  }
  root.render(h(Title));
  expect(port.operations.filter((op) => op.field === "text").map((op) => op.value)).toEqual([
    "first",
    "second",
  ]);
  expect(port.root.children[0].fields.text).toBe("second");
  root.unmount();
});

it("rejects a barrier requested by a layout effect when its native commit fails", async () => {
  const port = new RecordingSceneGraph();
  const root = createDirectRoot(port, {
    viewport: { width: 200, height: 100 },
    text: {
      prepare() {},
      metrics() {
        throw Error("metric failure");
      },
    },
  });
  let barrier: Promise<void> | undefined;
  function Item() {
    useLayoutEffect(() => {
      barrier = root.whenCommitted();
    }, []);
    return h("label", { layout: { scalarText: "broken" } });
  }
  expect(() => root.render(h(Item))).toThrow("metric failure");
  await expect(barrier).rejects.toThrow("metric failure");
  expect(port.root.children).toHaveLength(0);
  root.unmount();
});
