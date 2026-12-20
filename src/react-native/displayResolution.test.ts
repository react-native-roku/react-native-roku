import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { resetDevWarnings } from "./devWarning";
import { TextRasterCache } from "../graphics/TextRasterCache";
import type { TextRasterSpec } from "../graphics/textRaster.types";
import { FontResources } from "../layout/FontResources";
import { affineBounds, identityAffine, sceneWorld, type Affine } from "../layout/affine";
import type { SceneNodeRef, SceneValue } from "../scene/sceneGraph.types";
import { resolveUiResolution } from "../scene/uiResolution";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Dimensions, PixelRatio } from "./environment";
import { Image } from "./image";
import { Text, View } from "./primitives";

const window = { width: 1920, height: 1080 };
const asset = { uri: "pkg:/images/avatar.png", width: 256, height: 256 };
const textValue = "The profile";

it("updates a retained Label when its ancestor magnifies and returns at 720p", async () => {
  const scene = new RecordingSceneGraph();
  const screen = { width: 1280, height: 720 };
  const uiResolution = resolveUiResolution(screen, screen)!.resolution;
  const text = new FontResources(
    scene,
    {
      async ready() {},
      metrics: (font) => {
        const size = Number(scene.nodes.get(font.id)?.fields.size);
        return { lineHeight: size, width: (value) => value.length * size * 0.5 };
      },
    },
    { defaultFamily: "Face", assets: { Face: "pkg:/fonts/Face.ttf" } },
  );
  const root = createNativeRoot(scene, { viewport: window, uiResolution, text });
  const render = async (scale: number) => {
    root.render(
      createElement(
        View,
        { style: { transform: [{ scale }], transformOrigin: "left top" } },
        createElement(
          Text,
          {
            nativeID: "scaled",
            numberOfLines: 1,
            style: { width: 275, height: 32, fontSize: 18, lineHeight: 32 },
          },
          "Library audio",
        ),
      ),
    );
    await root.whenCommitted();
    const label = [...scene.nodes.values()].find((node) => node.fields.id === "scaled")!;
    const font = label.fields.font as SceneNodeRef;
    expect(scene.nodes.get(font.id)?.fields.size).toBe(12 * scale);
    expect(label.fields.scale).toEqual([
      1 / (uiResolution.scale * scale),
      1 / (uiResolution.scale * scale),
    ]);
    return label;
  };
  try {
    const label = await render(1);
    expect(await render(2)).toBe(label);
    expect(await render(1)).toBe(label);
  } finally {
    root.unmount();
    text.dispose();
  }
});

function fixture(width: number, height: number, enabled = true, nestedAvatar = false) {
  const scene = new RecordingSceneGraph();
  const { scale, resolution } = resolveUiResolution({ width, height }, { width, height })!;
  if (enabled && scale !== 1) scene.batch(() => scene.set(scene.root, "scale", [scale, scale]));
  const errors = vi.fn();
  const measureWidths = vi.fn((font: SceneNodeRef, value: string) => {
    const size = Number(scene.nodes.get(font.id)?.fields.size);
    return value.length * Math.ceil(size / 2);
  });
  const text = new FontResources(
    scene,
    {
      async ready() {},
      metrics: (font) => ({
        lineHeight: Number(scene.nodes.get(font.id)?.fields.size) * 1.15,
        width: (value) => measureWidths(font, value),
      }),
    },
    { defaultFamily: "Inter", assets: { Inter: "pkg:/fonts/Inter.ttf" } },
  );
  const specs: TextRasterSpec[] = [];
  const raster = new TextRasterCache({
    async draw(runs) {
      specs.push(...runs);
      return "tmp:/text.png";
    },
    async write(name) {
      return `tmp:/${name}`;
    },
    async delete() {},
    async mask() {
      throw Error("Expected direct drawing");
    },
    dispose() {},
  });
  const masks = new Map<string, { width: number; height: number; pixels: Uint8Array }>();
  const acquirePixels = raster.acquirePixels.bind(raster);
  raster.acquirePixels = async (request) => {
    const lease = await acquirePixels(request);
    masks.set(lease.image.uri, {
      width: request.width,
      height: request.height,
      pixels: typeof request.pixels === "function" ? request.pixels() : request.pixels,
    });
    return lease;
  };
  const root = createNativeRoot(scene, {
    viewport: window,
    ...(enabled && scale !== 1 && { uiResolution: resolution }),
    text,
    textRaster: raster,
    graphics: { effects: true, composedMasks: true },
    onError: errors,
  });
  function world(node: RecordedSceneNode): Affine {
    return sceneWorld(node.parent ? world(node.parent) : identityAffine, node.fields);
  }
  function box(node: RecordedSceneNode) {
    return affineBounds(world(node), Number(node.fields.width), Number(node.fields.height));
  }
  function byID(id: string) {
    const node = [...scene.nodes.values()].find((node) => node.fields.id === id);
    if (!node) throw Error(`Missing native node ${id}`);
    return node;
  }
  let mounted = false;
  async function render(left = 11.4, settleMask = true) {
    root.render(
      createElement(
        View,
        {
          nativeID: "clip",
          style: {
            left,
            top: 20.2,
            ...(nestedAvatar
              ? { width: 240, height: 340, borderRadius: 28 }
              : { width: 180.3, height: 120.1 }),
            overflow: "hidden",
          },
        },
        createElement(View, {
          nativeID: "front",
          style: { position: "absolute", inset: 0, zIndex: 4 },
        }),
        createElement(
          View,
          {
            nativeID: "avatar",
            style: {
              backgroundColor: "blue",
              ...(nestedAvatar
                ? { width: 180, height: 180, borderRadius: 90 }
                : { width: 71.4, height: 71.4, borderRadius: 16 }),
              overflow: "hidden",
            },
          },
          createElement(Image, { source: asset, style: { width: "100%", height: "100%" } }),
        ),
        createElement(View, {
          nativeID: "ring",
          style: {
            position: "absolute",
            inset: 0,
            zIndex: 1,
            borderRadius: 16,
            borderColor: "white",
            borderWidth: 2,
          },
        }),
        createElement(
          Text,
          { nativeID: "caption", numberOfLines: 1, style: { fontSize: 19, lineHeight: 25 } },
          textValue,
        ),
        createElement(Text, {
          style: { fontSize: 19, lineHeight: 25, letterSpacing: 1 },
          children: "caption bitmap",
        }),
      ),
    );
    await root.whenCommitted();
    const avatar = byID("avatar");
    const mask = avatar.children.find((node) => node.type === "maskGroup")!;
    // The native decode notification follows the node-local raster reply.
    await vi.waitFor(() => expect(masks.has(String(mask.fields.maskUri))).toBe(true));
    const displayed = masks.get(String(mask.fields.maskUri))!;
    if (!mounted) expect(mask.children[0].fields.visible).toBe(false);
    mounted = true;
    if (settleMask) {
      scene.emit(mask, "maskBitmapWidth", displayed.width);
      scene.emit(mask, "maskBitmapHeight", displayed.height);
      await vi.waitFor(() => expect(mask.children[0].fields.visible).toBe(true));
    }
    expect(errors).not.toHaveBeenCalled();
    return mask;
  }
  return {
    scene,
    render,
    world,
    box,
    byID,
    masks,
    specs,
    resolution,
    measureWidths,
    errors,
    dispose() {
      root.unmount();
      text.dispose();
      raster.dispose();
    },
  };
}

it.each([
  [1920, 1080],
  [1280, 720],
])("shows the avatar only after both rounded clips decode at %ix%i", async (width, height) => {
  const f = fixture(width, height, true, true);
  try {
    const inside = await f.render(11.4, false);
    const outside = f.byID("clip").children.find((node) => node.type === "maskGroup")!;
    const poster = [...f.scene.nodes.values()].find((node) => node.fields.uri === asset.uri)!;
    const masked = (node: RecordedSceneNode) => {
      for (let current: RecordedSceneNode | null = node; current; current = current.parent)
        if (current.fields.visible === false) return true;
      return false;
    };
    const ready = async (mask: RecordedSceneNode) => {
      await vi.waitFor(() => expect(f.masks.has(String(mask.fields.maskUri))).toBe(true));
      const raster = f.masks.get(String(mask.fields.maskUri))!;
      expect(raster.pixels[3]).toBe(0);
      const center = Math.floor(raster.height / 2) * raster.width + Math.floor(raster.width / 2);
      expect(raster.pixels[center * 4 + 3]).toBe(255);
      f.scene.emit(mask, "maskBitmapWidth", raster.width);
      f.scene.emit(mask, "maskBitmapHeight", raster.height);
    };
    expect(poster.type).toBe("poster");
    f.scene.emit(poster, "bitmapWidth", asset.width);
    f.scene.emit(poster, "bitmapHeight", asset.height);
    f.scene.emit(poster, "loadStatus", "ready");

    expect(masked(poster)).toBe(true);
    await ready(outside);
    await vi.waitFor(() => expect(outside.children[0].fields.visible).toBe(true));
    expect(masked(poster)).toBe(true);
    await ready(inside);
    await vi.waitFor(() => expect(masked(poster)).toBe(false));
    expect(inside.fields.maskUri).toBeTruthy();
    expect(outside.fields.maskUri).toBeTruthy();
  } finally {
    f.dispose();
  }
});

it.each([
  [1280, 720],
  [1920, 1080],
  [3840, 2160],
])("keeps logical layout, clipping and paint order on a %i×%i UI", async (width, height) => {
  const f = fixture(width, height);
  const scale = width / window.width;
  try {
    const mask = await f.render();
    expect(Dimensions.get("window")).toEqual({ ...window, scale, fontScale: 1 });
    expect(Dimensions.get("screen")).toEqual(Dimensions.get("window"));
    expect(PixelRatio.get()).toBe(scale);
    expect(PixelRatio.getPixelSizeForLayoutSize(71.4)).toBe(Math.round(71.4 * scale));

    const clip = f.byID("clip");
    const avatar = f.byID("avatar");
    const ring = f.byID("ring");
    const drawingOrder = clip.children.map((child) => child.fields.id);
    expect(drawingOrder.indexOf("ring")).toBeGreaterThan(drawingOrder.indexOf("avatar"));
    expect(drawingOrder.at(-1)).toBe("front");
    const border = ring.children[0];
    const surface = avatar.children[0];
    const content = process.env.RNR_TEST_ENGINE === "direct" ? mask : mask.children[0];
    const photo = content.children[0].children[0];
    expect(photo.type).toBe("poster");
    expect(photo.fields.uri).toBe(asset.uri);
    expect(surface.fields.color).toBe("0x0000FFFF");
    expect(border.fields.color).toBe("0x00000000");
    const ringEffect = border.fields.effect as RecordedSceneNode;
    expect(f.scene.nodes.get(ringEffect.id)).toBe(ringEffect);
    expect(ringEffect.fields.borderColor).toBe("0xFFFFFFFF");
    expect(f.box(photo)).toEqual(f.box(surface));
    const [x, y, w, h] = clip.fields.clippingRect as number[];
    expect([x, y]).toEqual([0, 0]);
    const clipWorld = f.world(clip);
    const clipBounds = affineBounds(clipWorld, w, h);
    const raster = f.masks.get(String(mask.fields.maskUri))!;
    expect(raster.pixels[3]).toBe(0);
    expect(
      raster.pixels[
        (Math.floor(raster.width / 2) * raster.width + Math.floor(raster.width / 2)) * 4 + 3
      ],
    ).toBe(255);
    expect(f.world(mask)).toEqual(f.world(avatar));
    if (scale !== 1) {
      for (const box of [f.box(photo), f.box(border), clipBounds]) {
        for (const edge of [box.x, box.y, box.x + box.width, box.y + box.height])
          expect(edge).toBeCloseTo(Math.round(edge), 8);
      }
      expect(raster.width).toBeCloseTo(f.box(photo).width, 8);
      expect(raster.height).toBeCloseTo(f.box(photo).height, 8);
      expect(photo.fields.loadWidth).toBe(raster.width);
      expect(photo.fields.loadHeight).toBe(raster.height);
      const before = f.box(photo);
      await f.render(13.2);
      const after = f.box(photo);
      expect(after.x).not.toBe(before.x);
      expect(after.x).toBeCloseTo(Math.round(after.x), 8);
    }

    const label = f.byID("caption");
    const font = label.fields.font as SceneNodeRef;
    if (process.env.RNR_TEST_ENGINE === "direct") {
      expect(f.measureWidths).not.toHaveBeenCalled();
      expect(label.fields.text).toBe(textValue);
    } else expect(f.measureWidths).toHaveBeenCalledWith(font, textValue);
    expect(f.scene.nodes.get(font.id)?.fields.size).toBe(Math.round(19 * scale));
    expect(f.world(label)[0]).toBeCloseTo(1);
    expect(f.world(label)[3]).toBeCloseTo(1);
    const spec = f.specs.at(-1)!;
    expect(spec.layoutSize).toBe(Math.round(19 * scale));
    if (scale !== 1) expect(spec.fontSize).toBe(spec.layoutSize);
  } finally {
    f.dispose();
  }
});

it("leaves the FHD native fields and draw requests unchanged", async () => {
  const record = async (enabled: boolean) => {
    const f = fixture(1920, 1080, enabled);
    try {
      await f.render();
      return {
        fields: [...f.scene.nodes.values()].map((node) => ({
          type: node.type,
          fields: JSON.parse(
            JSON.stringify(node.fields, (_key, value) =>
              value && typeof value === "object" && "id" in value && "type" in value
                ? { id: value.id, type: value.type }
                : value,
            ),
          ),
        })),
        specs: f.specs,
      };
    } finally {
      f.dispose();
    }
  };
  // Generated IDs vary with the root's lifetime. Compare their authored and
  // geometric fields after normalizing those IDs only.
  const normalize = (value: Awaited<ReturnType<typeof record>>) => ({
    ...value,
    fields: value.fields.map(({ type, fields }) => {
      const { id, ...rest } = fields;
      return { type, fields: { ...rest, ...(id && !id.startsWith("_roku-") && { id }) } };
    }),
  });
  expect(normalize(await record(true))).toEqual(normalize(await record(false)));
});

it("reveals the avatar behind the rectangular clip if firmware never opens the mask", async () => {
  resetDevWarnings();
  vi.useFakeTimers();
  vi.stubGlobal("__DEV__", true);
  const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
  const f = fixture(1280, 720);
  const writes: { at: number; uri: SceneValue }[] = [];
  const set = f.scene.set.bind(f.scene);
  const fields = vi.spyOn(f.scene, "set").mockImplementation((ref, field, value) => {
    set(ref, field, value);
    if (ref.type === "maskGroup" && field === "maskUri")
      writes.push({ at: Date.now(), uri: value });
  });
  const advance = (at: number) => vi.advanceTimersByTimeAsync(Math.max(at - Date.now(), 0));
  const settle = { interval: 1, timeout: 100 };
  const attempts = () => writes.filter(({ uri }) => !!uri);
  const clipWarnings = () => warnings.mock.calls.filter(([code]) => code === "C03_ROUNDED_CLIP");
  const tickDeadline = async (attempt: number) => {
    // The 720p decode deadline starts at issuance. The clear and React
    // commit between attempts do not consume the second deadline.
    const end = attempts()[attempt]!.at + 1500;
    await advance(end - 1);
    expect(mask.children[0].fields.visible).toBe(false);
    await advance(end);
  };
  let mask: RecordedSceneNode;
  try {
    mask = await f.render(11.4, false);
    expect(mask.fields.maskUri).toBeTruthy();
    expect(attempts()).toHaveLength(1);
    await tickDeadline(0);

    if (process.env.RNR_TEST_ENGINE === "direct") {
      await vi.waitFor(() => expect(attempts()).toHaveLength(2), settle);
      const second = writes.indexOf(attempts()[1]!);
      expect(writes.slice(1, second).some(({ uri }) => !uri)).toBe(true);
      expect(clipWarnings()).toHaveLength(0);
      await tickDeadline(1);
    }
    await vi.waitFor(() => expect(mask.children[0].fields.visible).toBe(true), settle);
    expect(mask.fields.maskUri).toBeFalsy();
    expect(f.byID("avatar").fields.clippingRect).toEqual([0, 0, 70.5, 72]);
    expect(f.errors).not.toHaveBeenCalled();
    expect(clipWarnings()).toHaveLength(1);
  } finally {
    f.dispose();
    fields.mockRestore();
    warnings.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it.each([1280, 1920, 3840])(
  "keeps a measured word on its line at %i pixels wide",
  async (width) => {
    const scene = new RecordingSceneGraph();
    const { scale, resolution } = resolveUiResolution(
      { width, height: (width * 9) / 16 },
      { width, height: (width * 9) / 16 },
    )!;
    const text = new FontResources(
      scene,
      {
        async ready() {},
        metrics(font) {
          const size = Number(scene.nodes.get(font.id)!.fields.size);
          return { lineHeight: size, width: (value) => value.length * 0.62 * size };
        },
      },
      { defaultFamily: "Body", assets: { Body: "pkg:/fonts/body.ttf" } },
    );
    const root = createNativeRoot(scene, {
      viewport: window,
      ...(scale !== 1 && { uiResolution: resolution }),
      text,
    });
    try {
      root.render(
        createElement(
          View,
          { style: { width: 960, height: 540, transform: [{ scale: 2 }] } },
          createElement(
            Text,
            { nativeID: "year", style: { fontSize: 14, alignSelf: "flex-start" } },
            "2017",
          ),
          createElement(
            Text,
            { nativeID: "limited", numberOfLines: 1, style: { fontSize: 14, width: 16 } },
            "2017",
          ),
        ),
      );
      await root.whenCommitted();
      const nodes = [...scene.nodes.values()];
      const year = nodes.find((n) => n.fields.id === "year")!;
      const limited = nodes.find((n) => n.fields.id === "limited")!;
      expect(year.fields.text).toBe("2017");
      expect(year.fields.numLines).toBe(1);
      expect(limited.fields.text).toMatch(/…$/);
      if (scale !== 1) {
        const font = scene.nodes.get((year.fields.font as SceneNodeRef).id)!;
        expect(Number(year.fields.width)).toBeGreaterThanOrEqual(
          4 * 0.62 * Number(font.fields.size) - 1e-5,
        );
      }
    } finally {
      root.unmount();
      text.dispose();
    }
  },
);

it.each([
  { scale: 1, fontSize: 15, text: "Look out", nativeWidth: 59 },
  { scale: 2 / 3, fontSize: 18, text: "See Veil", nativeWidth: 43 },
])(
  "fits an intrinsic Label with near-integral Inter advances at density $scale",
  async ({ scale, fontSize, text, nativeWidth }) => {
    const scene = new RecordingSceneGraph();
    const screen = { width: window.width * scale, height: window.height * scale };
    const { resolution } = resolveUiResolution(screen, screen)!;
    const fonts = new FontResources(
      scene,
      {
        async ready() {},
        metrics: () => ({
          lineHeight: 25 * scale,
          width: (value) => (value === text ? nativeWidth : value.length * 6),
        }),
      },
      { defaultFamily: "Inter", assets: { Inter: "pkg:/Inter.ttf" } },
    );
    const advances = new Uint16Array(128);
    for (const [symbol, advance] of Object.entries({
      " ": 576,
      L: 1158,
      o: 1228,
      k: 1124,
      u: 1211,
      t: 670,
      S: 1314,
      e: 1194,
      V: 1413,
      i: 496,
      l: 496,
    }))
      advances[symbol.charCodeAt(0)] = advance;
    const width = (nativeWidth + 1) / scale;
    const root = createNativeRoot(scene, {
      viewport: window,
      uiResolution: resolution,
      text: fonts,
      packagedFontMetrics: {
        Inter: {
          units: 2048,
          ascent: 1984,
          descent: -494,
          gap: 0,
          missing: 1344,
          ascii: String.fromCharCode(...advances),
          ranges: [],
        },
      },
    });
    try {
      root.render(
        createElement(
          View,
          { style: { width, alignItems: "flex-start", overflow: "hidden" } },
          createElement(Text, {
            nativeID: "caption",
            numberOfLines: 1,
            style: { maxWidth: width, fontSize, lineHeight: 25 },
            children: text,
          }),
        ),
      );
      await root.whenCommitted();
      const caption = [...scene.nodes.values()].find((node) => node.fields.id === "caption")!;
      expect(caption.fields.text).toBe(text);
      expect(Number(caption.fields.width)).toBeGreaterThanOrEqual(nativeWidth);
      expect(Number(caption.fields.width)).toBeLessThanOrEqual(nativeWidth + 1);
    } finally {
      root.unmount();
      fonts.dispose();
    }
  },
);
