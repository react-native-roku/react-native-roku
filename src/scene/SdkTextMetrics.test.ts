import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createDirectRoot } from "../direct/root";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text, View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { SceneNodeRef } from "./sceneGraph.types";
import type { SdkSceneGraph } from "./SdkSceneGraph";

const sdk = vi.hoisted(() => ({
  ready: vi.fn(),
  height: vi.fn((_font?: SceneNodeRef) => 16),
  width: vi.fn((_font?: SceneNodeRef) => 120),
}));
vi.mock("@roku-sdk/runtime/font", () => ({
  whenFontReady: sdk.ready,
  getFontMeasure: () => ({ getOneLineHeight: sdk.height, getOneLineWidth: sdk.width }),
}));
import { SdkTextMetrics } from "./SdkTextMetrics";

const warnings = developmentWarnings();

beforeEach(() => {
  sdk.ready.mockReset();
  sdk.height.mockReset().mockReturnValue(16);
  sdk.width.mockReset().mockReturnValue(120);
});

afterEach(() => vi.useRealTimers());

function setup(timeoutMs?: number) {
  const scene = Object.assign(new RecordingSceneGraph(), {
    native: (node: SceneNodeRef) => ({ r: node }),
  });
  const fonts = new SdkTextMetrics(scene as unknown as SdkSceneGraph, {
    assets: { Inter: "pkg:/fonts/font.ttf" },
    defaultFamily: "Inter",
    timeoutMs,
  });
  return { scene, fonts };
}

it.each([1, 2 / 3])(
  "keeps the authored italic face when its first drawing font is delayed at density %f",
  async (scale) => {
    vi.useFakeTimers();
    const scene = Object.assign(new RecordingSceneGraph(), {
      native: (node: SceneNodeRef) => ({ r: node }),
    });
    const uprightUri = "pkg:/regular.ttf";
    const italicUri = "pkg:/italic.ttf";
    const fonts = new SdkTextMetrics(scene as unknown as SdkSceneGraph, {
      defaultFamily: "Body",
      assets: { Upright: uprightUri, Italic: italicUri },
      families: { Body: { normal: { 400: "Upright" }, italic: { 400: "Italic" } } },
    });
    const caption = (id: string) =>
      [...scene.nodes.values()].find((node) => node.fields.id === id)!;
    const fontUri = (font: SceneNodeRef | undefined) =>
      font && scene.nodes.get(font.id)?.fields.uri;
    const loading = () => new TypeError("Font is not yet loaded; check its loadStatus");
    let italicReady = false;
    setTimeout(() => {
      italicReady = true;
    }, 12);
    sdk.height.mockImplementation((font) => {
      if (fontUri(font) === italicUri && !italicReady) throw loading();
      return 18;
    });
    const set = scene.set.bind(scene);
    scene.set = (ref, key, value) => {
      if (
        ref.type === "label" &&
        scene.nodes.get(ref.id)?.fields.opacity !== 0 &&
        key === "font" &&
        typeof value === "object" &&
        value &&
        "id" in value &&
        fontUri(value as SceneNodeRef) === italicUri &&
        !italicReady
      )
        throw loading();
      set(ref, key, value);
    };
    const face = {
      units: 100,
      ascent: 75,
      descent: -25,
      gap: 0,
      missing: 50,
      ascii: String.fromCharCode(50).repeat(128),
      ranges: [],
    };
    const root = createNativeRoot(scene, {
      viewport: { width: 1920, height: 1080 },
      ...(scale !== 1 && {
        uiResolution: {
          width: 1280,
          height: 720,
          scale,
          pixelScale: [scale, scale] as const,
          offset: [0, 0] as const,
        },
      }),
      text: fonts,
      packagedFontMetrics: { Upright: face, Italic: face },
    });
    try {
      root.render(
        h(
          View,
          null,
          h(Text, { nativeID: "upright", style: { fontSize: 15 } }, "Upright"),
          h(Text, { nativeID: "italic", style: { fontSize: 15, fontStyle: "italic" } }, "Italic"),
        ),
      );
      await vi.advanceTimersByTimeAsync(100);
      await root.whenCommitted();

      expect(fontUri(caption("italic").fields.font as SceneNodeRef)).toBe(italicUri);
      expect(fontUri(caption("upright").fields.font as SceneNodeRef)).toBe(uprightUri);
      if (process.env.RNR_TEST_ENGINE === "direct") expect(sdk.height).not.toHaveBeenCalled();
    } finally {
      root.unmount();
      fonts.dispose();
    }
  },
);

it("recovers a delayed 20 pt drawing Font on the same magnified Label", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { scene, fonts } = setup();
  const set = scene.set.bind(scene);
  let delayed = false;
  scene.set = (node, field, value) => {
    if (!delayed && node.type === "font" && field === "size" && value === 20) {
      delayed = true;
      throw new TypeError("Font is not yet loaded");
    }
    set(node, field, value);
  };
  const root = createDirectRoot(scene, {
    text: fonts,
    viewport: { width: 1920, height: 1080 },
    uiResolution: { width: 1920, height: 1080, scale: 1, pixelScale: [1, 1], offset: [0, 0] },
    packagedFontMetrics: {
      Inter: {
        units: 100,
        ascent: 90,
        descent: -30,
        gap: 0,
        missing: 50,
        ascii: String.fromCharCode(50).repeat(128),
        ranges: [],
      },
    },
  });
  const caption = "S3 E3 · The Book of Demi";
  try {
    root.render(
      h(
        View,
        { style: { width: 600, transform: [{ scale: 2 }], transformOrigin: [0, 0] } },
        h(
          Text,
          { nativeID: "caption", numberOfLines: 1, style: { fontSize: 10, width: 300 } },
          caption,
        ),
      ),
    );
    await root.whenCommitted();
    const label = [...scene.nodes.values()].find((node) => node.fields.id === "caption")!;
    expect(delayed).toBe(true);
    expect(label.fields).toMatchObject({ font: "font:SmallestSystemFont", text: caption });
    expect(label.fields.visible).not.toBe(false);
    const width = label.fields.width;
    await vi.advanceTimersByTimeAsync(16);
    await root.whenCommitted();
    expect(scene.nodes.get(label.id)).toBe(label);
    const font = label.fields.font as SceneNodeRef;
    expect(scene.nodes.get(font.id)?.fields).toMatchObject({ size: 20 });
    expect(label.fields).toMatchObject({ width, text: caption });
  } finally {
    root.unmount();
    fonts.dispose();
  }
});

it("attaches an invisible label for native font loading and retires it before using metrics", async () => {
  const { scene, fonts } = setup();
  sdk.height.mockImplementationOnce((font?: SceneNodeRef) => {
    expect(scene.root.children.filter((node) => node.type === "label")).toEqual([
      expect.objectContaining({ fields: { opacity: 0, text: "", font } }),
    ]);
    return 16;
  });
  const style = { fontSize: 12 };
  try {
    await Promise.all([fonts.prepare(style), fonts.prepare(style)]);
    expect(
      scene.operations.filter(
        ({ operation, value }) => operation === "create" && value === "label",
      ),
    ).toHaveLength(1);
    expect(scene.root.children).toEqual([fonts.font(style)]);
    const metrics = fonts.metrics(style);
    expect(metrics.lineHeight).toBe(16);
    expect(metrics.width("Measured typography")).toBe(120);
  } finally {
    fonts.dispose();
  }
  expect(scene.root.children).toEqual([]);
});

it("retires the probe and stops polling when a font times out", async () => {
  vi.useFakeTimers();
  const { scene, fonts } = setup(100);
  sdk.height.mockImplementation(() => {
    throw new Error("Font is unmeasurable");
  });
  try {
    const error = Promise.resolve(fonts.prepare({ fontSize: 12 })).catch(
      (failure: unknown) => failure,
    );
    await vi.advanceTimersByTimeAsync(101);
    expect(await error).toEqual(
      expect.objectContaining({ message: expect.stringContaining("did not become measurable") }),
    );
    expect(scene.root.children).toEqual([]);
    expect(scene.nodes.size).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    fonts.dispose();
  }
});

it("skips a stalled SDK readiness promise when direct font measurement succeeds", async () => {
  vi.useFakeTimers();
  const { scene, fonts } = setup(100);
  sdk.ready.mockImplementation(() => new Promise(() => {}));
  try {
    const result = Promise.resolve(fonts.prepare({ fontSize: 12 })).then(
      () => "ready",
      () => "timed out",
    );
    await vi.advanceTimersByTimeAsync(101);
    expect(await result).toBe("ready");
    expect(scene.root.children.map((node) => node.type)).toEqual(["font"]);
  } finally {
    fonts.dispose();
  }
});

const oldFontError = { message: "TypeError", stack: "Font is not yet loaded" };
const newFontError = new TypeError("Font is not loaded; check its loadStatus (loading or failed)");
const invalidFontError = {
  message: "TypeError",
  stack: "TypeError: Invalid Font host object (retired)\n    at getOneLineHeight (native)",
};

it.each([oldFontError, newFontError, invalidFontError])(
  "retries a native readiness error: $message",
  async (error) => {
    vi.useFakeTimers();
    const { scene, fonts } = setup(100);
    sdk.height.mockImplementationOnce(() => {
      throw error;
    });
    try {
      const prepared = fonts.prepare({ fontSize: 12 });
      await vi.advanceTimersByTimeAsync(17);
      await prepared;
      expect(sdk.height).toHaveBeenCalledTimes(3);
      expect(scene.root.children.map((node) => node.type)).toEqual(["font"]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      fonts.dispose();
    }
  },
);

it("warns once for an unknown readiness error and can prepare the same font after timeout", async () => {
  vi.useFakeTimers();
  const { scene, fonts } = setup(100);
  const failure = new TypeError("Cannot access node");
  sdk.height.mockImplementation(() => {
    throw failure;
  });
  try {
    const style = { fontSize: 12 };
    const pending = Promise.resolve(fonts.prepare(style)).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(101);
    expect(await pending).toMatchObject({ code: "C04_FONT_TIMEOUT" });
    expect(sdk.height.mock.calls.length).toBeGreaterThan(1);
    expect(warnings.count("C04_FONT_PROBE")).toBe(1);
    expect(warnings.all()[0]).toContain(failure.message);
    expect(scene.root.children).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(fonts.recoverReadiness(failure)).toBe(false);
    sdk.height.mockReturnValue(16);
    await fonts.prepare(style);
    expect(fonts.metrics(style).lineHeight).toBe(16);
  } finally {
    fonts.dispose();
  }
});

it("replaces a retained native font that cannot be measured after resume", async () => {
  vi.useFakeTimers();
  const { scene, fonts } = setup(100);
  const style = { fontSize: 12 };
  try {
    const initial = fonts.prepare(style);
    await vi.advanceTimersByTimeAsync(1);
    await initial;
    const font = fonts.font(style);
    fonts.invalidatePreparedFonts();
    sdk.height.mockImplementation((ref) => {
      if (ref === font) throw new Error("Font is not yet loaded");
      return 16;
    });
    const resumed = fonts.prepare(style);
    expect(resumed).toBeInstanceOf(Promise);
    expect(fonts.prepare(style)).toBe(resumed);
    expect(() => fonts.metrics(style)).toThrow("before readiness");
    const outcome = Promise.resolve(resumed).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(101);
    expect(await outcome).toBeUndefined();
    const freshFont = fonts.font(style);
    expect(freshFont).not.toBe(font);
    expect(fonts.metrics(style).lineHeight).toBe(16);
    expect(scene.root.children).toEqual([freshFont]);
    expect(
      scene.operations.filter(
        ({ operation, value }) => operation === "create" && value === "label",
      ),
    ).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    fonts.dispose();
  }
});

it("recognizes the SDK's plain font error without classifying unrelated type errors", async () => {
  const { fonts } = setup(100);
  try {
    await fonts.prepare({ fontSize: 12 });
    const first = fonts.font({ fontSize: 12 });
    expect(fonts.recoverReadiness({ message: "TypeError", stack: "Cannot access node" })).toBe(
      false,
    );
    expect(fonts.font({ fontSize: 12 })).toBe(first);
    expect(fonts.recoverReadiness({ message: "TypeError", stack: "Font is not yet loaded" })).toBe(
      true,
    );
    await fonts.prepare({ fontSize: 12 });
    expect(fonts.font({ fontSize: 12 })).not.toBe(first);
  } finally {
    fonts.dispose();
  }
});

it("lays text out again after resume instead of reusing an invalidated font", async () => {
  const { scene, fonts } = setup();
  const errors = vi.fn();
  const root = createNativeRoot(scene, {
    text: fonts,
    viewport: { width: 640, height: 360 },
    onError: errors,
  });
  const style = { fontSize: 12 };
  const label = (id: string) =>
    [...scene.nodes.values()].find((node) => node.fields.id === id)!.fields;
  const render = async (title: string) => {
    root.render(
      h(
        View,
        null,
        h(Text, { nativeID: "title", style: { ...style, width: 150, height: 40 } }, title),
        h(Text, { nativeID: "fixed", style: { ...style, width: 150, height: 40 } }, "Fixed"),
      ),
    );
    await root.whenCommitted();
  };
  try {
    await render("One");
    const first = fonts.font(style);
    // A text-only change reuses the committed placement after checking the font.
    await render("Two");
    expect(label("title").text).toBe("Two");

    fonts.invalidatePreparedFonts();
    expect(fonts.preparedFieldFont(style)).toBeUndefined();
    expect(fonts.readRetainedFontLineHeight(first)).toBeNaN();
    await render("Three");
    const replacement = fonts.font(style);
    expect(replacement).not.toBe(first);
    expect(label("title")).toMatchObject({ text: "Three", font: replacement });
    expect(label("fixed").font).toBe(replacement);
    expect(fonts.readRetainedFontLineHeight(first)).toBeNaN();
    expect(fonts.readRetainedFontLineHeight(replacement)).toBe(16);
    expect(errors).not.toHaveBeenCalled();
  } finally {
    root.unmount();
  }
});

async function expectPreparedFontRecovery(operation: "height" | "width", error: unknown) {
  const { scene, fonts } = setup();
  const errors = vi.fn();
  const root = createNativeRoot(scene, {
    text: fonts,
    viewport: { width: 640, height: 360 },
    onError: errors,
  });
  const style = { fontSize: 12 };
  const render = async (title: string) => {
    root.render(
      h(Text, { nativeID: "title", style: { ...style, alignSelf: "flex-start" } }, title),
    );
    await root.whenCommitted();
  };
  const label = () => [...scene.nodes.values()].find((node) => node.fields.id === "title")!.fields;
  try {
    await render("One");
    const lost = fonts.font(style);
    // Native video can drop the font without a suspend; the SDK then throws
    // its plain font error for every measurement of that font.
    sdk[operation].mockImplementation((font) => {
      if (font === lost) throw error;
      return operation === "height" ? 16 : 120;
    });
    await render("Two");
    expect(errors).not.toHaveBeenCalled();
    const replacement = fonts.font(style);
    expect(replacement).not.toBe(lost);
    expect(label()).toMatchObject({ text: "Two", font: replacement });
  } finally {
    root.unmount();
  }
}

async function expectUnrelatedWidthError() {
  const { scene, fonts } = setup();
  const onError = vi.fn(() => true);
  const root = createNativeRoot(scene, {
    text: fonts,
    viewport: { width: 640, height: 360 },
    onError,
  });
  const failure = new TypeError("Cannot access native font width");
  try {
    root.render(h(Text, { style: { fontSize: 12, alignSelf: "flex-start" } }, "One"));
    await root.whenCommitted();
    const font = fonts.font({ fontSize: 12 });
    sdk.width.mockImplementationOnce(() => {
      throw failure;
    });
    await expect(async () => {
      root.render(h(Text, { style: { fontSize: 12, alignSelf: "flex-start" } }, "Two"));
      await root.whenCommitted();
    }).rejects.toBe(failure);
    expect(onError).toHaveBeenCalledWith(failure, "uncaught");
    expect(fonts.font({ fontSize: 12 })).toBe(font);
  } finally {
    root.unmount();
  }
}

it("recovers a commit when Roku drops a prepared font during layout", async () => {
  for (const [operation, error] of [
    ["height", newFontError],
    ["width", oldFontError],
    ["width", invalidFontError],
  ] as const) {
    try {
      await expectPreparedFontRecovery(operation, error);
    } finally {
      sdk[operation].mockReset().mockReturnValue(operation === "height" ? 16 : 120);
    }
  }
  await expectUnrelatedWidthError();
});

it("renews shared drawing fonts on SDK invalidation without querying native readiness or glyph metrics", async () => {
  const { scene, fonts } = setup();
  const heights = sdk.height.mock.calls.length,
    widths = sdk.width.mock.calls.length;
  const root = createDirectRoot(scene, {
    text: fonts,
    viewport: { width: 640, height: 360 },
    packagedFontMetrics: {
      Inter: {
        units: 1000,
        ascent: 900,
        descent: -200,
        gap: 100,
        missing: 500,
        ascii: String.fromCharCode(500).repeat(128),
        ranges: [],
      },
    },
  });
  const byId = (id: string) => [...scene.nodes.values()].find((node) => node.fields.id === id)!;
  try {
    root.render(
      h(
        View,
        null,
        h(Text, { nativeID: "one", style: { fontSize: 12 } }, "One"),
        h(Text, { nativeID: "two", style: { fontSize: 12 } }, "Two"),
      ),
    );
    const first = byId("one").fields.font as SceneNodeRef;
    expect(first).toBe(byId("two").fields.font);
    expect(scene.nodes.get(first.id)?.fields).toMatchObject({
      uri: "pkg:/fonts/font.ttf",
      size: 12,
    });
    fonts.invalidatePreparedFonts();
    await root.whenCommitted();
    const next = byId("one").fields.font as SceneNodeRef;
    expect(next).not.toBe(first);
    expect(next).toBe(byId("two").fields.font);
    expect(scene.nodes.has(first.id)).toBe(false);
    expect(byId("two").fields.text).toBe("Two");
    // Even if firmware rejects every future native width query, the next text
    // edit uses packaged metrics and the retained drawing handle.
    const previousWidth = sdk.width.getMockImplementation();
    sdk.width.mockImplementation(() => {
      throw new Error("Invalid Font host object");
    });
    try {
      root.render(h(View, null, h(Text, { nativeID: "one", style: { fontSize: 12 } }, "Changed")));
      expect(byId("one").fields.text).toBe("Changed");
      expect(byId("one").fields.font).toBe(next);
    } finally {
      if (previousWidth) sdk.width.mockImplementation(previousWidth);
      else sdk.width.mockReset().mockReturnValue(120);
    }
    expect(sdk.height.mock.calls.length).toBe(heights);
    expect(sdk.width.mock.calls.length).toBe(widths);
  } finally {
    root.unmount();
    fonts.dispose();
  }
  expect(scene.nodes.size).toBe(1);
});
