import { createElement as h, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createDirectReconciler } from "./reconciler";
import { DirectScene } from "./scene";
import type { NativeRootOptions } from "../react-native/nativeRoot.types";

const options: NativeRootOptions = {
  viewport: { width: 640, height: 360 },
  text: {
    prepare() {},
    metrics() {
      return { lineHeight: 16, width: (value) => value.length * 8 };
    },
  },
};
function setup(opts = options) {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, opts);
  return { port, scene, root: createDirectReconciler(scene) };
}
describe.each([
  { mode: "1080p", uiResolution: undefined },
  {
    mode: "G7 720p",
    uiResolution: {
      width: 1280,
      height: 720,
      scale: 2 / 3,
      pixelScale: [2 / 3, 2 / 3] as const,
      offset: [0, 0] as const,
    },
  },
])("direct commits at $mode", ({ uiResolution }) => {
  it("G1 changes one leaf colour with one native write and no Yoga calculation", () => {
    const { port, scene, root } = setup({ ...options, uiResolution });
    let change!: () => void;
    function Leaf() {
      const [color, setColor] = useState("0xff0000ff");
      change = () => setColor("0x00ff00ff");
      return h("rectangle", { fields: { color }, layout: { style: { width: 40, height: 20 } } });
    }
    root.render(h("group", null, h("group", null, h(Leaf))));
    port.operations.length = 0;
    root.runSync(change);
    expect(scene.visits).toBe(1);
    expect(scene.lastSolves).toBe(0);
    expect(port.operations.map((op) => [op.operation, op.field])).toEqual([["set", "color"]]);
    root.unmount();
  });
  it("G2 remeasures a changed label within a fixed-size parent", () => {
    const { port, scene, root } = setup({ ...options, uiResolution });
    const render = (text: string) =>
      root.render(
        h(
          "group",
          { layout: { style: { width: 120, height: 40 } } },
          h("label", { layout: { scalarText: text } }),
          h("rectangle", { layout: { style: { height: 5 } } }),
        ),
      );
    render("short");
    port.operations.length = 0;
    render("a title which wraps");
    expect(scene.visits).toBe(2);
    expect(scene.lastSolves).toBe(1);
    expect(scene.writes).toBe(4);
    expect(port.root.children[0].children[0].fields.text).toContain("title");
    root.unmount();
  });
  it("repaints text in a fixed box without Yoga and measures it again when the box becomes intrinsic", () => {
    const { port, scene, root } = setup({ ...options, uiResolution });
    const render = (scalarText: string, height?: number) =>
      root.render(
        h(
          "group",
          null,
          h("label", { layout: { scalarText, style: { width: 96, height } } }),
          h("rectangle", { layout: { style: { height: 5 } } }),
        ),
      );
    try {
      render("short", 16);
      const [label, sibling] = port.root.children[0].children;
      const position = sibling.fields.translation;
      const long = "a wrapping caption";
      render(long, 16);
      expect(label.fields.text).toContain("wrapping");
      expect(sibling.fields.translation).toEqual(position);
      expect(scene.lastSolves).toBe(0);
      expect(scene.visits).toBe(1);

      render(long);
      expect(scene.lastSolves).toBe(1);
      expect(sibling.fields.translation).not.toEqual(position);
    } finally {
      root.unmount();
    }
  });
  it("G3 mounts three nodes with equal visit counts at 500 and 5,000 unrelated nodes", () => {
    const counts = [500, 5000].map((n) => {
      const { port, scene, root } = setup({ ...options, uiResolution });
      const other = h(
        "group",
        { layout: { style: { width: 100, height: 80 } } },
        Array.from({ length: n }, (_, i) =>
          h("rectangle", { key: i, layout: { style: { height: 1 } } }),
        ),
      );
      const tree = (show: boolean) =>
        h(
          "group",
          null,
          other,
          h(
            "group",
            { layout: { style: { width: 100, height: 60 } } },
            show ? h("group", null, h("rectangle"), h("rectangle")) : null,
          ),
        );
      root.render(tree(false));
      port.operations.length = 0;
      root.render(tree(true));
      expect(port.operations.filter((op) => op.operation === "create")).toHaveLength(3);
      expect(scene.lastSolves).toBe(1);
      const visits = scene.visits;
      root.unmount();
      return visits;
    });
    expect(counts).toEqual([3, 3]);
  });
});

describe("direct commits", () => {
  it("G4 issues a single native batch before render returns", () => {
    const { port, root } = setup();
    root.render(h("label", { layout: { scalarText: "already visible" } }));
    expect(port.hostCommits).toBe(1);
    expect(port.root.children[0].fields.text).toBe("already visible");
    root.unmount();
  });
  it("G5 paints bitmap text as a Label in the same turn with a pending raster provider", () => {
    const pending = new Promise<never>(() => {});
    const acquire = vi.fn(() => pending);
    const { port, root } = setup({ ...options, textRaster: { acquire, dispose() {} } });
    root.render(
      h("poster", { layout: { textRaster: true, style: { letterSpacing: 2 } } }, "Tracking"),
    );
    expect(port.root.children[0].type).toBe("label");
    expect(port.root.children[0].fields.text).toBe("Tracking");
    expect(port.hostCommits).toBe(1);
    root.unmount();
  });
  it("leaves the native tree intact on a metric error and retries touched nodes", () => {
    const fail = vi
      .fn()
      .mockImplementationOnce(() => {
        throw Error("metrics unavailable");
      })
      .mockReturnValue({ lineHeight: 16, width: () => 32 });
    const { port, root } = setup({ ...options, text: { prepare() {}, metrics: fail } });
    expect(() => root.render(h("group", null, h("rectangle"), h("label", null, "Test")))).toThrow(
      "metrics unavailable",
    );
    expect(port.operations).toHaveLength(0);
    root.render(h("group", null, h("rectangle"), h("label", null, "Retried")));
    expect(port.root.children[0].children[1].fields.text).toBe("Retried");
    root.unmount();
  });
});

it("restores the last committed field after a native setter mutates and throws", async () => {
  const { port, root } = setup();
  const tile = (color: string) => h("rectangle", { fields: { color } });
  root.render(tile("red"));
  const original = port.set.bind(port);
  const setter = vi.spyOn(port, "set").mockImplementation((ref, key, value) => {
    original(ref, key, value);
    if (key === "color" && value === "blue") throw Error("after native write");
  });
  try {
    expect(() => root.render(tile("blue"))).toThrow("after native write");
    await expect(root.whenCommitted()).rejects.toThrow("after native write");
    expect(port.root.children[0].fields.color).toBe("blue");
    root.render(tile("red"));
    await root.whenCommitted();
    expect(port.root.children[0].fields.color).toBe("red");
  } finally {
    setter.mockRestore();
    root.unmount();
  }
});

it("updates decorations, subscriptions and stacking in one tree", () => {
  const { port, root } = setup();
  const old = vi.fn(),
    next = vi.fn();
  const tree = (reverse: boolean, width: number, handler: () => void) =>
    h(
      "group",
      { backgroundFields: { color: "0x112233ff" }, layout: { style: { width, height: 80 } } },
      h("rectangle", {
        key: "edge",
        fields: { id: "edge", color: "0xff00ffff" },
        layout: { decoration: "Right", thickness: 3, style: { zIndex: reverse ? 2 : 0 } },
      }),
      h("poster", {
        key: "poster",
        fields: { id: "image", uri: "pkg:/img.png" },
        events: { loadStatus: handler },
        layout: { decoration: "background", limitImageDecode: true },
      }),
    );
  root.render(tree(false, 100, old));
  const group = port.root.children[0];
  const [background, edge, poster] = group.children;
  expect([
    background.fields.width,
    edge.fields.translation,
    edge.fields.width,
    poster.fields.width,
  ]).toEqual([100, [97, 0], 3, 100]);
  expect(port.operations.findIndex((op) => op.operation === "subscribe")).toBeLessThan(
    port.operations.findIndex((op) => op.field === "uri"),
  );
  expect(poster.fields.loadWidth).toBe(100);
  expect(port.operations.findIndex((op) => op.field === "loadWidth")).toBeLessThan(
    port.operations.findIndex((op) => op.field === "uri"),
  );
  port.operations.length = 0;
  root.render(tree(true, 120, next));
  expect(group.children.map((child) => child.id)).toEqual([background.id, poster.id, edge.id]);
  expect(edge.fields.translation).toEqual([117, 0]);
  expect(background.fields.width).toBe(120);
  port.emit(poster, "loadStatus", "ready");
  expect(next).toHaveBeenCalledOnce();
  expect(old).not.toHaveBeenCalled();
  root.unmount();
  expect(port.nodes.size).toBe(1);
  expect(port.listenerCount).toBe(0);
});

it("a label's colour can change without invalidating measured text", () => {
  const { root, scene, port } = setup();
  const render = (color: string) =>
    root.render(h("label", { layout: { scalarText: "Label", style: { color } } }));
  render("red");
  port.operations.length = 0;
  render("blue");
  expect(scene.lastSolves).toBe(0);
  expect(port.operations.map((op) => op.field)).toEqual(["color"]);
  root.unmount();
});

it("attaches a child mounted under display:none when its screen is first shown", () => {
  const { root, port } = setup();
  const render = (shown: boolean) =>
    root.render(
      h(
        "group",
        { layout: { style: { display: shown ? "flex" : "none", width: 100, height: 50 } } },
        h("label", null, "Home"),
      ),
    );
  render(false);
  expect(port.root.children[0].fields.visible).toBe(false);
  render(true);
  expect(port.root.children[0].fields.visible).toBe(true);
  expect(port.root.children[0].children[0].fields.text).toBe("Home");
  root.unmount();
});

it("counts decoder stops and fences synchronous SDK observations during ancestor retirement", () => {
  const { root, scene, port } = setup();
  const observe = vi.fn();
  root.render(h("group", null, h("video", { events: { state: observe } })));
  const decoder = port.root.children[0].children[0];
  port.emit(decoder, "state", "playing");
  expect(observe).toHaveBeenCalledOnce();
  const set = port.set.bind(port);
  vi.spyOn(port, "set").mockImplementation((ref, key, value) => {
    set(ref, key, value);
    if (ref === decoder && key === "control" && value === "stop")
      port.emit(ref, "state", "stopped");
  });
  root.render(null);
  expect(scene.writes).toBe(1);
  expect(observe).toHaveBeenCalledOnce();
  expect(port.root.children).toHaveLength(0);
  root.unmount();
});
