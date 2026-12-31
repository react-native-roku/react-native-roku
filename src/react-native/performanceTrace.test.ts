import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TextRasterCache } from "../graphics/TextRasterCache";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";

beforeEach(() => vi.stubGlobal("__RNR_PERF_TRACE__", true));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fixture() {
  const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const replies: (() => void)[] = [];
  const textRaster = new TextRasterCache({
    draw: (_spec, name) => new Promise((resolve) => replies.push(() => resolve(`tmp:/${name}`))),
    async mask() {
      throw Error("Expected a native draw");
    },
    async write() {
      throw Error("Expected a native draw");
    },
    async delete() {},
    dispose() {},
  });
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 300, height: 200 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (text) => text.length * 8 }),
    },
    textRaster,
  });
  return {
    root,
    scene,
    input,
    replies,
    marks: (name: string) =>
      consoleLog.mock.calls
        .map(([line]) => String(line))
        .filter((line) => line.startsWith(`RNR_T ${name} `)),
    close() {
      root.unmount();
      input.dispose();
    },
  };
}

function screen(hidden = false) {
  const tracked = { width: 170, height: 30, fontSize: 20, letterSpacing: 1 } as const;
  return h(
    View,
    { nativeID: "home", style: { display: hidden ? "none" : "flex" } },
    h(Text, { nativeID: "summary", style: tracked }, "First line"),
    h(Text, { nativeID: "credits", style: tracked }, "Second line"),
  );
}

it("reports owner and settlement after the last visible raster is issued", async () => {
  const f = fixture();
  try {
    f.root.render(screen());
    await vi.waitFor(() => expect(f.replies).toHaveLength(2));
    expect(f.marks("raster-reserved")).toEqual([
      expect.stringMatching(/id=text-1.png owner=home\/summary /),
      expect.stringMatching(/id=text-2.png owner=home\/credits /),
    ]);
    expect(f.marks("screen-pending").at(-1)).toContain("pending=2");
    expect(f.marks("settled")).toHaveLength(0);

    f.replies[0]();
    await vi.waitFor(() => expect(f.marks("raster-ended")).toHaveLength(1));
    expect(f.marks("settled")).toHaveLength(0);

    f.replies[1]();
    await f.root.whenCommitted();
    await vi.waitFor(() => expect(f.marks("settled").at(-1)).toContain("source=slot pending=0"));
    expect(f.marks("raster-ended")).toEqual([
      expect.stringMatching(/id=text-1.png status=ready /),
      expect.stringMatching(/id=text-2.png status=ready /),
    ]);
  } finally {
    f.close();
  }
});

it("excludes covered raster owners from settlement and counts them on reveal", async () => {
  const f = fixture();
  try {
    f.root.render(screen());
    await vi.waitFor(() => expect(f.replies).toHaveLength(2));
    f.root.render(screen(true));
    await f.root.whenCommitted();
    expect(f.marks("settled").at(-1)).toContain("source=commit pending=0");

    f.root.render(screen());
    await f.root.whenCommitted();
    expect(f.marks("screen-pending").at(-1)).toContain("source=commit pending=2");
    for (const reply of f.replies) reply();
    await vi.waitFor(() => expect(f.marks("settled").at(-1)).toContain("source=slot pending=0"));
  } finally {
    f.close();
  }
});

it("reports focus issuance separately from the native acknowledgement", async () => {
  const f = fixture();
  try {
    f.root.render(
      h(Pressable, {
        nativeID: "play",
        hasTVPreferredFocus: true,
        style: { width: 100, height: 30 },
      }),
    );
    await f.root.whenCommitted();
    const node = [...f.scene.nodes.values()].find((entry) => entry.fields.id === "play")!;
    expect(
      f.scene.operations.find(({ field, node: id }) => field === "gainFocus" && id === node.id),
    ).toBeDefined();
    expect(f.marks("focus-issued")).toEqual([expect.stringContaining("id=play via=js")]);
    expect(f.marks("focus-acknowledged")).toHaveLength(0);
    f.scene.emit(node, "focusedChild", "play");
    expect(f.input.focusedID).toBe("play");
    expect(f.marks("focus-acknowledged")).toEqual([
      expect.stringContaining("id=play via=observation"),
    ]);
  } finally {
    f.close();
  }
});

it("distinguishes a covered screen reveal from an ordinary mount without logging app data", () => {
  const f = fixture();
  try {
    const view = (hidden: boolean, count: number) =>
      h(
        View,
        { style: { width: 300, height: 200, display: hidden ? "none" : "flex" } },
        Array.from({ length: count }, (_, index) =>
          h(View, { key: index, nativeID: "item-" + index, style: { width: 20, height: 20 } }),
        ),
      );
    f.root.render(view(false, 1));
    f.root.render(view(true, 2));
    expect(f.marks("direct-reveal")).toHaveLength(0);
    f.root.render(view(false, 2));
    expect(f.marks("direct-reveal")).toEqual([
      expect.stringMatching(
        /^RNR_T direct-reveal held=\d+ removals=0 pending=true collection=false ready=false \d+$/,
      ),
    ]);
    expect(f.marks("direct-structure-done").length).toBeGreaterThan(0);
  } finally {
    f.close();
  }
});
