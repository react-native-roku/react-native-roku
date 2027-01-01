import { createElement as h, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { resetDevWarnings } from "./devWarning";
import { FontResources } from "../layout/FontResources";
import { resolveUiResolution } from "../scene/uiResolution";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { recordedBitmapUri } from "../testing/recordedBitmap.fixture";
import { createNativeRoot } from "./createNativeRoot";
import { Text, View } from "./primitives";
import { NativeInput } from "./NativeInput";

afterEach(() => {
  resetDevWarnings();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const style = {
  fontFamily: "Body",
  fontSize: 24,
  lineHeight: 30,
  width: 144,
  color: "white",
  letterSpacing: -0.8,
  textShadowColor: "#12345680",
  textShadowRadius: 8,
  textShadowOffset: { width: -2, height: 3 },
};
const words = "One two three four five six seven";

function fixture(native: boolean, scale = 1) {
  vi.stubGlobal("__RNR_NATIVE_TEXT__", native);
  const scene = new RecordingSceneGraph();
  const viewport = { width: 1920, height: 1080 };
  const screen = { width: viewport.width * scale, height: viewport.height * scale };
  const resolution = resolveUiResolution(screen, screen)!.resolution;
  const text = new FontResources(
    scene,
    {
      async ready() {},
      metrics(font) {
        const size = Number(scene.nodes.get(font.id)!.fields.size);
        return { lineHeight: size, width: (s) => (Array.from(s).length * size) / 2 };
      },
    },
    {
      defaultFamily: "Body",
      assets: {
        Body: "pkg:/body.ttf",
        BookMedium: "pkg:/medium.ttf",
        BookMediumItalic: "pkg:/medium-italic.ttf",
        BookBold: "pkg:/bold.ttf",
        "BookMediumItalic::tabular-nums": "pkg:/medium-italic-tabular.ttf",
      },
      families: {
        Book: {
          normal: { 500: "BookMedium", 700: "BookBold" },
          italic: { 500: "BookMediumItalic" },
        },
      },
    },
  );
  const lease = async ({ width, height }: { width: number; height: number }) => ({
    image: { uri: "tmp:/text.png", width, height, inset: 0 },
    release() {},
  });
  const acquire = vi.fn(lease),
    acquireInline = vi.fn(lease);
  const root = createNativeRoot(scene, {
    viewport,
    ...(scale !== 1 && { uiResolution: resolution }),
    text,
    // Match this fixture's native half-em advance and one-em line height.
    packagedFontMetrics: Object.fromEntries(
      ["Body", "BookMedium", "BookMediumItalic", "BookBold", "BookMediumItalic::tabular-nums"].map(
        (name) => [
          name,
          {
            units: 2,
            ascent: 2,
            descent: 0,
            gap: 0,
            missing: 1,
            ascii: String.fromCharCode(1).repeat(128),
            ranges: [],
          },
        ],
      ),
    ),
    textRaster: { acquire, acquireInline, dispose() {} },
    input: new NativeInput(),
  });
  return {
    acquire,
    acquireInline,
    scene,
    root,
    async render(child: ReactNode) {
      root.render(child);
      await root.whenCommitted();
    },
    labels: () =>
      [...scene.nodes.values()].filter((n) => n.type === "label" && !recordedBitmapUri(n)),
    dispose() {
      root.unmount();
      text.dispose();
    },
  };
}

it.each([1, 2 / 3])(
  "matches ordinary Label geometry, font and wrapped ellipsis at scale %f",
  async (scale) => {
    const f = fixture(true, scale);
    try {
      for (const ellipsizeMode of ["tail", "head", "middle", "clip"] as const) {
        const layout = vi.fn();
        await f.render(
          h(
            Text,
            { nativeID: "title", style, numberOfLines: 2, ellipsizeMode, onLayout: layout },
            words,
          ),
        );
        const labels = f.scene.root.children.filter((node) => node.type === "label");
        expect(labels).toHaveLength(2);
        const [shadow, main] = labels;
        expect(main.fields.id).toBe("title");
        expect(main.fields.numLines).toBe(2);
        expect(shadow.fields).toEqual({
          ...main.fields,
          id: undefined,
          translation: [-2, 3],
          color: "0x12345680",
        });
        expect(shadow.fields).not.toHaveProperty("id");
        const { textShadowColor, textShadowOffset, textShadowRadius, letterSpacing, ...plain } =
          style;
        const plainLayout = vi.fn();
        await f.render(
          h(
            Text,
            {
              nativeID: "title",
              style: plain,
              numberOfLines: 2,
              ellipsizeMode,
              onLayout: plainLayout,
            },
            words,
          ),
        );
        expect(f.labels()).toHaveLength(1);
        expect(f.labels()[0].fields).toEqual(main.fields);
        expect(layout.mock.calls[0][0].nativeEvent.layout).toEqual({
          x: 0,
          y: 0,
          width: 144,
          height: 60,
        });
        expect(f.acquire).not.toHaveBeenCalled();
      }
    } finally {
      f.dispose();
    }
  },
);

it("keeps nested runs, unregistered families and decorations on their original routes", async () => {
  const f = fixture(true);
  try {
    await f.render(
      h(
        View,
        null,
        h(Text, { style }, "Nested ", h(Text, { style }, "run")),
        h(Text, { style: { ...style, fontFamily: "Missing" } }, "Font"),
        h(Text, { style: { ...style, textDecorationLine: "underline" } }, "Decoration"),
      ),
    );
    expect(f.acquire).toHaveBeenCalledTimes(2);
    expect(f.acquireInline).toHaveBeenCalledTimes(1);
    expect(f.acquireInline.mock.calls[0][0]).toMatchObject({
      runs: [
        { text: "Nested ", style: { letterSpacing: -0.8 } },
        { text: "run", style: { letterSpacing: -0.8 } },
      ],
    });
    expect(f.labels()).toHaveLength(0);
  } finally {
    f.dispose();
  }
});

it("keeps exact mode on the bitmap renderer", async () => {
  const f = fixture(false);
  try {
    await f.render(h(Text, { style }, words));
    expect(f.acquire).toHaveBeenCalledTimes(1);
    expect(f.labels()).toHaveLength(0);
  } finally {
    f.dispose();
  }
});

it.each([false, true])(
  "reports each visible approximation once in development (%s)",
  async (dev) => {
    vi.stubGlobal("__DEV__", dev);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = fixture(true);
    try {
      await f.render(h(View, null, h(Text, { style }, "One"), h(Text, { style }, "Two")));
      expect(warn.mock.calls.map(([code]) => code)).toEqual(
        dev ? ["C04_LETTER_SPACING", "C04_TEXT_SHADOW"] : [],
      );
      expect(f.labels()).toHaveLength(4);
      await f.render(
        h(Text, { style: { textShadowRadius: 5, textShadowColor: "transparent" } }, "One"),
      );
      expect(f.labels()).toHaveLength(1);
      expect(warn).toHaveBeenCalledTimes(dev ? 2 : 0);
    } finally {
      f.dispose();
    }
  },
);

it.each([true, false])("preserves the valid shadow axis (native %s)", async (native) => {
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const f = fixture(native);
  try {
    const textShadowOffset = Object.freeze({ width: Infinity, height: -3 });
    for (const textShadowRadius of [-2, Number.NaN]) {
      const paint = { ...style, letterSpacing: 0, textShadowRadius, textShadowOffset };
      await f.render(h(Text, { style: paint }, "Title"));
      if (native) {
        const labels = f.scene.root.children.filter((node) => node.type === "label");
        expect(labels).toHaveLength(2);
        expect(labels[0].fields.translation).toEqual([0, -3]);
      } else {
        expect(f.acquire.mock.calls[0][0]).toMatchObject({
          style: { textShadowRadius: 0, textShadowOffset: { width: 0, height: -3 } },
        });
      }
    }
    expect(warn.mock.calls.filter(([code]) => code === "C04_TEXT_SHADOW")).toHaveLength(1);
  } finally {
    f.dispose();
  }
});

it("keeps shadow order and updates both copies without duplicating focus or retaining removed labels", async () => {
  const f = fixture(true);
  const line = (id: string, value: string, offset: number) =>
    h(
      Text,
      {
        key: id,
        nativeID: id,
        onPress: () => {},
        style: { ...style, textShadowOffset: { width: 0, height: offset } },
      },
      value,
    );
  try {
    await f.render(h(View, { nativeID: "group" }, line("a", "First", 2), line("b", "Second", 1)));
    await f.render(h(View, { nativeID: "group" }, line("b", "Changed", 4), line("a", "First", 2)));
    const group = f.scene.root.children.find((n) => n.fields.id === "group")!;
    expect(group.children.map((n) => n.fields.text)).toEqual([
      "Changed",
      "Changed",
      "First",
      "First",
    ]);
    expect(group.children.map((n) => n.fields.focusable)).toEqual([
      undefined,
      true,
      undefined,
      true,
    ]);
    expect(group.children[0].fields.translation).toEqual([0, 4]);
    await f.render(line("b", "Changed", 0));
    expect(f.labels()).toHaveLength(1);
    await f.render(null);
    expect(f.labels()).toHaveLength(0);
  } finally {
    f.dispose();
  }
});

it.each([1, 2 / 3])(
  "keeps a transformed text shadow inside the authored clip at scale %f",
  async (scale) => {
    const f = fixture(true, scale);
    try {
      await f.render(
        h(Text, { style: { ...style, overflow: "hidden", transform: [{ scale: 2 }] } }, "Clipped"),
      );
      const [shadow, main] = f.scene.root.children.filter((n) => n.type === "label");
      const [x, y] = main.fields.translation as number[];
      expect(shadow.fields.translation).toEqual([x - 4, y + 6]);
      const [left, top, width, height] = main.fields.clippingRect as number[];
      const [sx, sy] = main.fields.scale as number[];
      expect(shadow.fields.clippingRect).toEqual([left + 4 / sx, top - 6 / sy, width, height]);
    } finally {
      f.dispose();
    }
  },
);

it.each([1, 2 / 3])(
  "uses the physical slant, weight, variant and transformed glyphs at scale %f",
  async (scale) => {
    const f = fixture(true, scale);
    try {
      const italic = {
        ...style,
        fontFamily: "BookMedium",
        fontWeight: "400",
        fontStyle: "italic",
        fontVariant: ["tabular-nums"],
        textTransform: "uppercase",
      };
      await f.render(h(Text, { style: italic, numberOfLines: 1 }, "play 12"));
      const labels = f.labels();
      expect(labels).toHaveLength(2);
      for (const node of labels) {
        const font = node.fields.font as { id: number };
        expect(f.scene.nodes.get(font.id)?.fields.uri).toBe("pkg:/medium-italic-tabular.ttf");
        expect(node.fields.text).toBe("PLAY 12");
      }
      await f.render(
        h(Text, { style: { ...style, fontFamily: "Book", fontWeight: "bold" } }, "Heavy"),
      );
      const main = f.labels().find((node) => node.fields.text === "Heavy")!;
      expect(f.scene.nodes.get((main.fields.font as { id: number }).id)?.fields.uri).toBe(
        "pkg:/bold.ttf",
      );
    } finally {
      f.dispose();
    }
  },
);

it("preserves the exact route for an unconfirmed slant and configured physical faces, with a single development warning per feature", async () => {
  vi.stubGlobal("__DEV__", true);
  vi.stubGlobal("__RNR_EXACT_TEXT_FACES__", ["BookMedium", "BookMediumItalic"]);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const f = fixture(true);
  try {
    await f.render(
      h(
        View,
        null,
        h(Text, { style: { ...style, fontFamily: "BookMedium", fontStyle: "italic" } }, "Tagline"),
        h(Text, { style: { ...style, fontFamily: "Book", fontWeight: "500" } }, "Synopsis"),
        h(
          Text,
          { style: { ...style, fontFamily: "Body", fontStyle: "italic" } },
          "Undeclared slant",
        ),
        h(Text, { style: { ...style, fontFamily: "Body", fontStyle: "italic" } }, "Another slant"),
      ),
    );
    expect(f.acquire).toHaveBeenCalledTimes(4);
    expect(f.labels()).toHaveLength(0);
    expect(warn.mock.calls.filter(([code]) => code === "C04_NATIVE_TEXT_FACE")).toHaveLength(1);
    expect(warn.mock.calls.filter(([code]) => code === "C04_NATIVE_TEXT_ITALIC")).toHaveLength(1);
    await f.render(
      h(Text, { style: { fontFamily: "BookMedium", fontSize: 15 } }, "Ordinary Label"),
    );
    expect(f.labels()).toHaveLength(1);
  } finally {
    f.dispose();
  }
});

it("keeps missing variant files and active decorations on their established routes", async () => {
  const f = fixture(true);
  try {
    await f.render(
      h(
        View,
        null,
        h(
          Text,
          { style: { ...style, fontFamily: "BookBold", fontVariant: ["tabular-nums"] } },
          "Missing tabular file",
        ),
        h(Text, { style: { ...style, fontVariant: ["small-caps"] } }, "Unsupported variant"),
        h(
          Text,
          {
            style: {
              ...style,
              textDecorationLine: "line-through",
              textDecorationStyle: "dashed",
              textDecorationColor: "blue",
            },
          },
          "Struck through",
        ),
      ),
    );
    expect(f.acquire).toHaveBeenCalledTimes(3);
    expect(f.labels()).toHaveLength(0);
  } finally {
    f.dispose();
  }
});

it.each([1, 2 / 3])(
  "reuses the same native drawing Font after a screen remount at %f",
  async (scale) => {
    const f = fixture(true, scale);
    const screen = (title: string) =>
      h(View, { key: title }, h(Text, { nativeID: "title", style: { fontSize: 24 } }, title));
    try {
      await f.render(screen("First screen"));
      const font = f.labels()[0].fields.font;
      expect(font).toMatchObject({ type: "font" });
      await f.render(null);
      expect(f.labels()).toHaveLength(0);
      const before = f.scene.operations.length;

      await f.render(screen("Next screen"));
      expect(f.labels()[0].fields.font).toBe(font);
      expect(
        f.scene.operations
          .slice(before)
          .filter(({ operation, value }) => operation === "create" && value === "font"),
      ).toHaveLength(0);
    } finally {
      f.dispose();
    }
    expect(f.scene.nodes.size).toBe(1);
  },
);
