import { afterEach, describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import {
  FontResources,
  type FontCancellation,
  type FontEngine,
  type FontResourcesOptions,
} from "./FontResources";
import { fontFaceFamily, nearestFontWeight } from "./fontFaces.mjs";

const options = {
  assets: { Inter: "pkg:/fonts/Inter.ttf" },
  defaultFamily: "Inter",
};
const metrics = { lineHeight: 20, width: (text: string) => text.length * 8 };
afterEach(() => vi.useRealTimers());

describe("font resource ownership", () => {
  describe("font size fallback", () => {
    const warnings = developmentWarnings();
    it.each([
      { fontSize: 0, size: 1 },
      { fontSize: -4, size: 1 },
      { fontSize: NaN, size: 14 },
      { fontSize: Infinity, size: 14 },
      { fontSize: Number.MAX_VALUE, size: 14 },
      { fontSize: " ", size: 14 },
      { fontSize: "0", size: 1 },
      { fontSize: "18", size: 18 },
    ])("shares a prepared $size point resource for $fontSize", async ({ fontSize, size }) => {
      const scene = new RecordingSceneGraph();
      const fonts = new FontResources(
        scene,
        { ready: async () => {}, metrics: () => metrics },
        options,
      );
      try {
        await fonts.prepare({ fontSize });
        const font = fonts.font({ fontSize });
        expect(scene.nodes.get(font.id)?.fields.size).toBe(size);
        expect(fonts.font({ fontSize: size })).toBe(font);
        expect(warnings.count("C04_FONT_SIZE")).toBe(1);
      } finally {
        fonts.dispose();
      }
    });
  });

  it("keeps prepared and newly sized fonts on the captured physical asset map", async () => {
    const scene = new RecordingSceneGraph(),
      assets = { Inter: "pkg:/original.ttf" };
    const fonts = new FontResources(
      scene,
      { ready: async () => {}, metrics: () => metrics },
      { assets, defaultFamily: "Inter" },
    );
    try {
      await fonts.prepare({ fontSize: 20 });
      const first = fonts.font({ fontSize: 20 });
      assets.Inter = "pkg:/replacement.ttf";
      expect(fonts.fontAsset({ fontSize: 20 })).toBe("pkg:/original.ttf");
      await fonts.prepare({ fontSize: 22 });
      expect(scene.nodes.get(first.id)?.fields.uri).toBe("pkg:/original.ttf");
      expect(scene.nodes.get(fonts.font({ fontSize: 22 }).id)?.fields.uri).toBe(
        "pkg:/original.ttf",
      );
    } finally {
      fonts.dispose();
    }
    expect(scene.nodes.size).toBe(1);
  });

  it("keeps an in-flight font's declared asset identical to the URI submitted before readiness", async () => {
    const scene = new RecordingSceneGraph(),
      assets: Record<string, string> = { Inter: "pkg:/original.ttf" };
    let finish!: () => void;
    const fonts = new FontResources(
      scene,
      {
        ready: () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
        metrics: () => metrics,
      },
      { assets, defaultFamily: "Inter" },
    );
    try {
      const preparation = fonts.prepare({ fontSize: 20 });
      await Promise.resolve();
      delete assets.Inter;
      finish();
      await preparation;
      expect(fonts.fontAsset({ fontSize: 20 })).toBe("pkg:/original.ttf");
      expect(scene.nodes.get(fonts.font({ fontSize: 20 }).id)?.fields.uri).toBe(
        "pkg:/original.ttf",
      );
    } finally {
      fonts.dispose();
    }
    expect(scene.nodes.size).toBe(1);
  });
  it("selects real configured weight/style faces before applying a numeric variant", async () => {
    const scene = new RecordingSceneGraph();
    const fonts = new FontResources(
      scene,
      { ready: async () => undefined, metrics: () => metrics },
      {
        defaultFamily: "Body",
        assets: {
          Regular: "pkg:/regular.ttf",
          Medium: "pkg:/medium.ttf",
          Bold: "pkg:/bold.ttf",
          BoldItalic: "pkg:/bold-italic.ttf",
          "BoldItalic::tabular-nums": "pkg:/bold-italic-tabular.ttf",
        },
        families: {
          Body: {
            normal: { 400: "Regular", 500: "Medium", 700: "Bold" },
            italic: { 700: "BoldItalic" },
          },
        },
      },
    );
    try {
      await fonts.prepare({});
      await fonts.prepare({ fontWeight: 500 });
      await fonts.prepare({ fontWeight: "bold" });
      const italic = { fontWeight: "700", fontStyle: "italic", fontVariant: ["tabular-nums"] };
      await fonts.prepare(italic);
      expect(fonts.fontAsset({})).toBe("pkg:/regular.ttf");
      expect(fonts.fontAsset({ fontWeight: "500" })).toBe("pkg:/medium.ttf");
      expect(fonts.fontAsset({ fontWeight: 700 })).toBe("pkg:/bold.ttf");
      expect(fonts.fontAsset(italic)).toBe("pkg:/bold-italic-tabular.ttf");
      expect(fonts.font({ fontFamily: fonts.fontFamily(italic) })).toBe(fonts.font(italic));
      expect(fonts.font({ fontWeight: "normal" })).toBe(fonts.font({}));
      expect(fonts.font({ fontFamily: "Bold", fontWeight: 700 })).toBe(
        fonts.font({ fontWeight: "bold" }),
      );
      expect(fonts.font({ fontFamily: "Bold", fontWeight: 400 })).toBe(
        fonts.font({ fontWeight: 700 }),
      );
      expect(fonts.fontAsset({ fontFamily: "Bold", fontWeight: 400, fontStyle: "italic" })).toBe(
        "pkg:/bold-italic.ttf",
      );
      expect(
        fonts.fontAsset({ fontFamily: "BoldItalic", fontWeight: 400, fontStyle: "italic" }),
      ).toBe("pkg:/bold-italic.ttf");
      await fonts.prepare({ fontFamily: "Bold", fontWeight: 400, fontStyle: "italic" });
      expect(fonts.font({ fontFamily: "Bold", fontWeight: 400, fontStyle: "italic" })).toBe(
        fonts.font({ fontWeight: 700, fontStyle: "italic" }),
      );
    } finally {
      fonts.dispose();
    }
    expect(scene.nodes.size).toBe(1);
  });

  it("rejects unavailable faces and invalid group configuration before native allocation", () => {
    const scene = new RecordingSceneGraph(),
      engine = { ready: async () => undefined, metrics: () => metrics };
    for (const families of [
      { Body: { normal: { 400: "Missing" } } },
      { Body: { normal: { 450: "Inter" } } },
      { Body: { normal: { 400: "Inter" }, oblique: { 700: "Inter" } } },
      { Inter: { normal: { 400: "Inter" } } },
    ])
      expect(
        () =>
          new FontResources(scene, engine, {
            ...options,
            families: families as unknown as FontResourcesOptions["families"],
          }),
      ).toThrow(/C04_FONT_FACE_CONFIG/);
    const families = { Body: { normal: { 400: "Inter" } } };
    const fonts = new FontResources(scene, engine, { ...options, defaultFamily: "Body", families });
    try {
      // A missing weight or italic draws with the nearest real face.
      expect(fonts.fontAsset({ fontWeight: 700 })).toBe("pkg:/fonts/Inter.ttf");
      expect(fonts.fontAsset({ fontStyle: "italic" })).toBe("pkg:/fonts/Inter.ttf");
      // A weight or style React Native does not know draws the nearest real face.
      expect(fonts.fontAsset({ fontWeight: "bolder" as never })).toBe("pkg:/fonts/Inter.ttf");
      expect(fonts.fontAsset({ fontStyle: "oblique" as never })).toBe("pkg:/fonts/Inter.ttf");
      expect(scene.nodes.size).toBe(1);
    } finally {
      fonts.dispose();
    }
  });

  it("refuses conflicting italic mappings for a physical alias before allocation", () => {
    const scene = new RecordingSceneGraph();
    const fonts = new FontResources(
      scene,
      { ready: async () => undefined, metrics: () => metrics },
      {
        defaultFamily: "Body",
        assets: { Regular: "regular.ttf", Italic: "italic.ttf", OtherItalic: "other-italic.ttf" },
        families: {
          Body: { normal: { 400: "Regular" }, italic: { 400: "Italic" } },
          Other: { normal: { 400: "Regular" }, italic: { 400: "OtherItalic" } },
        },
      },
    );
    try {
      expect(() => fonts.prepare({ fontFamily: "Regular", fontStyle: "italic" })).toThrow(
        /ambiguous italic/,
      );
      expect(scene.nodes.size).toBe(1);
    } finally {
      fonts.dispose();
    }
  });

  it("snapshots face declarations and finds a physical file's other weights in its family", async () => {
    const scene = new RecordingSceneGraph(),
      families = { Body: { normal: { 400: "Inter", 700: "Bold" } } };
    const fonts = new FontResources(
      scene,
      { ready: async () => undefined, metrics: () => metrics },
      {
        ...options,
        defaultFamily: "Body",
        assets: { ...options.assets, Bold: "pkg:/bold.ttf" },
        families,
      },
    );
    try {
      families.Body.normal[700] = "Inter";
      await fonts.prepare({ fontWeight: 700 });
      expect(fonts.fontAsset({ fontWeight: 700 })).toBe("pkg:/bold.ttf");
      expect(fonts.fontAsset({ fontFamily: "Inter", fontWeight: 700 })).toBe("pkg:/bold.ttf");
    } finally {
      fonts.dispose();
    }
    expect(scene.nodes.size).toBe(1);
  });
  it("selects the same explicit tabular face for metrics, native labels and raster identity", async () => {
    const scene = new RecordingSceneGraph();
    const fonts = new FontResources(
      scene,
      {
        ready: async () => undefined,
        metrics: () => metrics,
      },
      {
        ...options,
        assets: { ...options.assets, "Inter::tabular-nums": "pkg:/fonts/Inter-tabular.ttf" },
      },
    );
    const style = { fontSize: 24, fontVariant: ["tabular-nums"] };
    try {
      await fonts.prepare({ fontSize: 24 });
      await fonts.prepare(style);
      expect(fonts.font(style)).not.toBe(fonts.font({ fontSize: 24 }));
      expect(fonts.fontAsset(style)).toBe("pkg:/fonts/Inter-tabular.ttf");
      expect(fonts.fontFamily(style)).toBe("Inter::tabular-nums");
      for (const fontVariant of ["tabular-nums", "  tabular-nums   tabular-nums "]) {
        const asText = { ...style, fontVariant };
        expect(fonts.prepare(asText)).toBeUndefined();
        expect(fonts.font(asText)).toBe(fonts.font(style));
        expect(fonts.fontAsset(asText)).toBe(fonts.fontAsset(style));
      }
      expect(fonts.fontFamily({ fontVariant: "   " })).toBe("Inter");
      expect(fonts.fontFamily({ fontVariant: "tabular-nums small-caps" })).toBe("Inter");
      // Rasterization carries the resolved family key after metrics preparation.
      expect(fonts.font({ fontFamily: fonts.fontFamily(style), fontSize: 24 })).toBe(
        fonts.font(style),
      );
      expect(
        fonts.prepare({ ...style, fontVariant: ["tabular-nums", "tabular-nums"] }),
      ).toBeUndefined();
    } finally {
      fonts.dispose();
    }
    expect(scene.nodes.size).toBe(1);
  });

  describe("variant diagnostics", () => {
    const warnings = developmentWarnings();
    it("uses the default face without coercing malformed family, style or weight", async () => {
      const fonts = new FontResources(
        new RecordingSceneGraph(),
        { ready: async () => {}, metrics: () => metrics },
        options,
      );
      const bad = Object.create(null);
      const style = Object.freeze({ fontFamily: bad, fontWeight: bad, fontStyle: bad });
      try {
        await fonts.prepare(style);
        expect(fonts.fontFamily(style)).toBe("Inter");
        expect(fonts.font(style)).toBe(fonts.font({}));
        expect(warnings.count("C04_FONT_ASSET")).toBe(1);
        expect(warnings.count("C04_FONT_WEIGHT")).toBe(1);
        expect(warnings.count("C04_FONT_STYLE")).toBe(1);
      } finally {
        fonts.dispose();
      }
    });

    it("keeps unsupported variants on the plain face without serializing them", () => {
      const fonts = new FontResources(
        new RecordingSceneGraph(),
        { ready: async () => undefined, metrics: () => metrics },
        options,
      );
      const cyclic: unknown[] = [];
      cyclic.push(cyclic);
      try {
        for (const fontVariant of [cyclic, ["small-caps"], { toJSON: () => "private" }])
          expect(fonts.fontFamily({ fontVariant })).toBe("Inter");
        expect(warnings.count("C04_FONT_VARIANT")).toBe(1);
        expect(fonts.fontFamily({ fontVariant: "tabular-nums" })).toBe("Inter");
        expect(warnings.count("C04_FONT_VARIANT_ASSET")).toBe(1);
        expect(warnings.all().join(" ")).not.toContain("private");
      } finally {
        fonts.dispose();
      }
    });
  });

  it("draws the plain face for font variants it has no file for", () => {
    const scene = new RecordingSceneGraph();
    const fonts = new FontResources(
      scene,
      { ready: async () => undefined, metrics: () => metrics },
      options,
    );
    try {
      // A variant without a packaged file, or a variant Roku lacks, draws the plain face.
      const plain = fonts.fontAsset({});
      expect(fonts.fontAsset({ fontVariant: ["tabular-nums"] })).toBe(plain);
      expect(fonts.fontAsset({ fontVariant: ["small-caps"] })).toBe(plain);
      expect(fonts.fontAsset({ fontVariant: "tabular-nums" })).toBe(plain);
      expect(() => fonts.prepare({ fontVariant: ["small-caps"] })).not.toThrow();
    } finally {
      fonts.dispose();
    }
  });
  it("deduplicates readiness, shares the measured font, and releases resources once", async () => {
    const scene = new RecordingSceneGraph();
    let ready!: () => void;
    const engine: FontEngine = {
      ready: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            ready = resolve;
          }),
      ),
      metrics: () => metrics,
    };
    const fonts = new FontResources(scene, engine, options);
    const first = fonts.prepare({ fontSize: 20 });
    expect(fonts.prepare({ fontSize: 20 })).toBe(first);
    expect(() => fonts.metrics({ fontSize: 20 })).toThrow(/before readiness/);
    await Promise.resolve();
    ready();
    await first;
    expect(engine.ready).toHaveBeenCalledTimes(1);
    expect(fonts.prepare({ fontSize: 20 })).toBeUndefined();
    expect(fonts.metrics({ fontSize: 20 }).lineHeight).toBe(20);
    expect(fonts.font({ fontSize: 20 }).type).toBe("font");
    fonts.dispose();
    fonts.dispose();
    expect(scene.nodes.size).toBe(1);
    expect(() => fonts.prepare({})).toThrow(/disposed/);
  });

  it("ends a stalled readiness wait at its deadline and cancels the host poll", async () => {
    vi.useFakeTimers();
    const scene = new RecordingSceneGraph();
    let observed!: FontCancellation;
    const fonts = new FontResources(
      scene,
      {
        ready: (_ref, signal) => {
          observed = signal;
          return new Promise(() => undefined);
        },
        metrics: () => metrics,
      },
      { ...options, timeoutMs: 100 },
    );
    const preparation = fonts.prepare({});
    const assertion = expect(preparation).rejects.toThrow(/did not become measurable/);
    await vi.advanceTimersByTimeAsync(101);
    await assertion;
    expect(observed.aborted).toBe(true);
    expect(scene.nodes.size).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    fonts.dispose();
  });

  it("lets queued readiness complete when the deadline is delivered in the same turn", async () => {
    vi.useFakeTimers();
    const scene = new RecordingSceneGraph();
    let ready!: () => void;
    const fonts = new FontResources(
      scene,
      {
        ready: () =>
          new Promise<void>((resolve) => {
            ready = resolve;
          }),
        metrics: () => metrics,
      },
      { ...options, timeoutMs: 100 },
    );
    try {
      const outcome = Promise.resolve(fonts.prepare({})).then(
        () => "ready",
        () => "timed out",
      );
      await Promise.resolve();
      // Model the Roku delivering its timer callbacks before promise work.
      vi.advanceTimersByTime(100);
      ready();
      expect(await outcome).toBe("ready");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      fonts.dispose();
    }
  });

  it("cancels outstanding preparation during unmount without a late native allocation", async () => {
    const scene = new RecordingSceneGraph();
    let finish!: () => void;
    const fonts = new FontResources(
      scene,
      {
        ready: () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
        metrics: () => metrics,
      },
      options,
    );
    const preparation = fonts.prepare({});
    await Promise.resolve();
    fonts.dispose();
    await expect(preparation).rejects.toThrow(/disposed/);
    finish();
    await Promise.resolve();
    expect(scene.nodes.size).toBe(1);
  });

  it("rejects invalid metrics and resource-budget growth, and draws a missing family in the default", async () => {
    const scene = new RecordingSceneGraph();
    const fonts = new FontResources(
      scene,
      {
        ready: async () => undefined,
        metrics: () => ({ ...metrics, lineHeight: 0 }),
      },
      { ...options, maximumFonts: 1 },
    );
    // A family the build did not package draws in the default family.
    expect(fonts.fontAsset({ fontFamily: "Missing" })).toBe(fonts.fontAsset({}));
    await expect(fonts.prepare({ fontSize: 15 })).rejects.toThrow(/invalid metrics/);
    expect(scene.nodes.size).toBe(1);
    expect(() => fonts.prepare({ fontSize: 16 })).toThrow(/budget/);
    fonts.dispose();
  });
});

describe("font face matching", () => {
  it("picks the nearest declared weight in CSS order", () => {
    const declared = ["300", "400", "700"];
    expect(nearestFontWeight("500", declared)).toBe("400");
    expect(nearestFontWeight("600", declared)).toBe("700");
    expect(nearestFontWeight("900", declared)).toBe("700");
    expect(nearestFontWeight("200", declared)).toBe("300");
    expect(nearestFontWeight("100", ["700"])).toBe("700");
    expect(nearestFontWeight("500", ["300", "600"])).toBe("300");
    expect(nearestFontWeight("400", [])).toBeUndefined();
  });

  it("draws a physical family with no declared family in its own face", () => {
    const scene = new RecordingSceneGraph();
    const fonts = new FontResources(
      scene,
      { ready: async () => undefined, metrics: () => metrics },
      options,
    );
    try {
      expect(fonts.fontAsset({ fontWeight: "600" })).toBe("pkg:/fonts/Inter.ttf");
      expect(fonts.fontAsset({ fontWeight: "bold", fontStyle: "italic" })).toBe(
        "pkg:/fonts/Inter.ttf",
      );
    } finally {
      fonts.dispose();
    }
  });
});

describe("system font names", () => {
  // React Navigation's default theme asks for "sans-serif" and "sans-serif-medium"
  // on every platform but iOS and web, and iOS code asks for "System".
  const assets = {
    Inter_400: "pkg:/400.ttf",
    Inter_500: "pkg:/500.ttf",
    Inter_700: "pkg:/700.ttf",
    Inter_400i: "pkg:/400i.ttf",
  };
  const families = {
    Inter: {
      normal: { 400: "Inter_400", 500: "Inter_500", 700: "Inter_700" },
      italic: { 400: "Inter_400i" },
    },
  };
  const create = (extra: Partial<FontResourcesOptions> = {}) =>
    new FontResources(
      new RecordingSceneGraph(),
      { ready: async () => undefined, metrics: () => metrics },
      { assets, families, defaultFamily: "Inter", ...extra },
    );

  it("draws generic system families in the app's default family", () => {
    const fonts = create();
    try {
      expect(fonts.fontAsset({ fontFamily: "sans-serif" })).toBe("pkg:/400.ttf");
      expect(fonts.fontAsset({ fontFamily: "sans-serif", fontWeight: "600" })).toBe("pkg:/700.ttf");
      expect(fonts.fontAsset({ fontFamily: "System", fontWeight: "700" })).toBe("pkg:/700.ttf");
      expect(fonts.fontAsset({ fontFamily: "system-ui", fontStyle: "italic" })).toBe(
        "pkg:/400i.ttf",
      );
    } finally {
      fonts.dispose();
    }
  });

  it("takes the weight from Android's suffixed names unless the style sets one", () => {
    const fonts = create();
    try {
      expect(fonts.fontAsset({ fontFamily: "sans-serif-medium", fontWeight: "normal" })).toBe(
        "pkg:/500.ttf",
      );
      expect(fonts.fontAsset({ fontFamily: "sans-serif-medium" })).toBe("pkg:/500.ttf");
      expect(fonts.fontAsset({ fontFamily: "sans-serif-light" })).toBe("pkg:/400.ttf");
      expect(fonts.fontAsset({ fontFamily: "sans-serif-black" })).toBe("pkg:/700.ttf");
      expect(fonts.fontAsset({ fontFamily: "sans-serif-medium", fontWeight: "bold" })).toBe(
        "pkg:/700.ttf",
      );
      expect(fonts.fontFamily({ fontFamily: "sans-serif-condensed" })).toBe("Inter_400");
    } finally {
      fonts.dispose();
    }
  });

  it("keeps a family the app declares under a system name, and draws other unknown names in the default", () => {
    const fonts = create({
      families: { ...families, "sans-serif": { normal: { 400: "Inter_700" } } },
    });
    try {
      expect(fonts.fontAsset({ fontFamily: "sans-serif" })).toBe("pkg:/700.ttf");
      // Another unknown name draws in the app's default family.
      expect(fonts.fontAsset({ fontFamily: "Helvetica" })).toBe(fonts.fontAsset({}));
      expect(fonts.fontAsset({ fontFamily: "monospace" })).toBe(fonts.fontAsset({}));
    } finally {
      fonts.dispose();
    }
  });

  it("draws system names in a default family that is a single font file", () => {
    const fonts = create({ families: {}, defaultFamily: "Inter_400" });
    try {
      expect(fonts.fontAsset({ fontFamily: "sans-serif" })).toBe("pkg:/400.ttf");
      expect(fonts.fontAsset({ fontFamily: "System", fontWeight: "bold" })).toBe("pkg:/400.ttf");
    } finally {
      fonts.dispose();
    }
  });
});

describe("explicit font files", () => {
  const families = {
    Inter: {
      normal: { 400: "Inter_400", 700: "Inter_700" },
      italic: { 400: "Inter_400i" },
    },
  };
  const assets = {
    Inter_400: "pkg:/400.ttf",
    Inter_700: "pkg:/700.ttf",
    Inter_400i: "pkg:/400i.ttf",
  };
  it("resolves a named file's weight in its family, and its other slant nearest its own weight", () => {
    expect(fontFaceFamily("Inter_400", { fontWeight: "bold" }, assets, families)).toBe("Inter_700");
    expect(fontFaceFamily("Inter_700", { fontWeight: "300" }, assets, families)).toBe("Inter_400");
    expect(fontFaceFamily("Inter_700", { fontWeight: "bold" }, assets, families)).toBe("Inter_700");
    expect(
      fontFaceFamily("Inter_700", { fontStyle: "italic", fontWeight: "normal" }, assets, families),
    ).toBe("Inter_400i");
    // A named file at the default weight is the file itself, italic or not.
    expect(fontFaceFamily("Inter_400i", { fontStyle: "normal" }, assets, families)).toBe(
      "Inter_400i",
    );
  });
});
