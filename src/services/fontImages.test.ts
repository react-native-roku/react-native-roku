import { expect, it, vi } from "vitest";
import vectorIconsFactory from "../../legacy/builtInModules/RNVectorIcons";
import { bindNativeEnvironment } from "../react-native/environment";
import { TurboModuleRegistry } from "../react-native/nativeModules";
import { createFontImages } from "./fontImages";
import { registerNativeModule } from "./nativeModuleRegistry";
import { vectorIconModule } from "../../legacy/services/vectorIconModule";

// The build registers this when react-native-vector-icons is installed.
registerNativeModule("RNVectorIcons", vectorIconsFactory);

it("exposes the published RNVectorIcons probe and gives it cached square native images", async () => {
  const prepare = vi.fn(async () => {});
  const draw = vi.fn(async (_runs, name) => "tmp:/react-native-roku-text-test/" + name);
  const fontImages = createFontImages(
    {
      hasFont: (family) => family === "Ionicons",
      fontFamily: () => "Ionicons",
      prepare,
      metrics: () => ({ lineHeight: 36, width: () => 24 }),
    },
    draw,
  );
  const release = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    services: {
      fontImages,
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "",
      randomBytes: (length) => new Uint8Array(length),
    },
  });
  try {
    const native = TurboModuleRegistry.get("RNVectorIcons") as typeof vectorIconModule;
    expect(native).toBe(vectorIconModule);
    expect(TurboModuleRegistry.get("MobileOnlyProbe")).toBeNull();
    const glyph = "\uf101";
    const color = 0x80abcdef | 0;
    const [first, again] = await Promise.all([
      native.getImageForFont("Ionicons", glyph, 32, color),
      native.getImageForFont("Ionicons", glyph, 32, color),
    ]);
    expect(first).toBe("tmp:/react-native-roku-text-test/icon-1.png");
    expect(again).toBe(first);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(draw).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          width: 32,
          height: 32,
          fontFamily: "Ionicons",
          fontSize: 32,
          layoutLineHeight: 36,
          color: String(0xabcdef80),
          commands: [{ text: glyph, x: 0, y: -2, width: 32 }],
        }),
      ],
      "icon-1.png",
    );
    await expect(native.getImageForFont("Missing", glyph, 32, color)).rejects.toThrow(
      "No packaged font",
    );
    expect(() => native.getImageForFontSync()).toThrow("synchronous icon images");
  } finally {
    release();
  }
});

it("rasterizes Expo text to measured dimensions and keeps authored line spacing", async () => {
  const draw = vi.fn(async (_runs, name) => "tmp:/react-native-roku-text-test/" + name);
  const images = createFontImages(
    {
      hasFont: (family) => family === "Inter",
      fontFamily: () => "Inter",
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (line) => line.length * 8 }),
    },
    draw,
  );
  const options = { family: "Inter", size: 20, color: -1, lineHeight: 24 };
  const first = await images.renderText("AB\r\nC", options);
  expect(first).toEqual({
    uri: "tmp:/react-native-roku-text-test/icon-1.png",
    width: 16,
    height: 48,
    scale: 1,
  });
  expect(draw).toHaveBeenCalledWith(
    [
      expect.objectContaining({
        fontFamily: "Inter",
        commands: [
          { text: "AB", x: 0, y: 2, width: 16 },
          { text: "C", x: 0, y: 26, width: 16 },
        ],
      }),
    ],
    "icon-1.png",
  );
  await expect(images.renderText("AB\r\nC", options)).resolves.toBe(first);
  await expect(images.renderText("AB", { ...options, lineHeight: 0 })).rejects.toThrow(
    "positive line height",
  );
  expect(draw).toHaveBeenCalledTimes(1);
});

it("does not retain failed icon writes or substitute the default font", async () => {
  const draw = vi
    .fn()
    .mockRejectedValueOnce(new Error("Bitmap write failed"))
    .mockResolvedValueOnce("tmp:/react-native-roku-text-test/icon-2.png");
  const icons = createFontImages(
    {
      hasFont: () => true,
      fontFamily: () => "Face",
      prepare: async () => {},
      metrics: () => ({ lineHeight: 16, width: () => 14 }),
    },
    draw,
  );
  await expect(icons.getImageForFont("Face", "X", 16, -1)).rejects.toThrow("Bitmap write failed");
  await expect(icons.getImageForFont("Face", "X", 16, -1)).resolves.toMatch(/icon-2\.png$/);
  await expect(icons.getImageForFont("Face", "X", 900, -1)).rejects.toThrow("1–512");
  expect(draw).toHaveBeenCalledTimes(2);
});

it("keeps already issued URLs usable when its retained bitmap budget is full", async () => {
  const draw = vi.fn(async (_runs, name) => "tmp:/react-native-roku-text-test/" + name);
  const icons = createFontImages(
    {
      hasFont: () => true,
      fontFamily: () => "Face",
      prepare() {},
      metrics: () => ({ lineHeight: 512, width: () => 512 }),
    },
    draw,
  );
  const first = await icons.getImageForFont("Face", "A", 512, -1);
  await icons.getImageForFont("Face", "B", 512, -1);
  await expect(icons.getImageForFont("Face", "C", 512, -1)).rejects.toThrow("bitmap budget");
  await expect(icons.getImageForFont("Face", "A", 512, -1)).resolves.toBe(first);
  expect(draw).toHaveBeenCalledTimes(2);
  await expect(vectorIconModule.getImageForFont("Face", "X", 16, -1)).rejects.toThrow(
    "native icon images",
  );
});
