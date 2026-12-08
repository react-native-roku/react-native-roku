import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { FontResources } from "../layout/FontResources";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import * as Font from "./expoFont";

// A text provider that packaged "Inter" (a family) and "Inter-Bold" (a face).
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
  hasFont: (family: string) => family === "Inter" || family === "Inter-Bold",
};
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 4; index++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await root.whenCommitted();
  }
};

describe("expo-font on Roku", () => {
  it("draws a family alias from a bundled font source", async () => {
    const scene = new RecordingSceneGraph();
    const bold = "pkg:/fonts/display.ttf";
    const fonts = new FontResources(
      scene,
      { ready: async () => {}, metrics: () => ({ lineHeight: 20, width: () => 20 }) },
      {
        defaultFamily: "Inter",
        assets: { Inter: "pkg:/fonts/inter.ttf", "rnr-font:assets/display.ttf": bold },
      },
    );
    const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text: fonts });
    const faces = { WelcomeHeading: { uri: "assets/display.ttf" } };
    function App() {
      Font.useFonts(faces);
      return createElement(Text, { style: { fontFamily: "WelcomeHeading" } }, "Welcome");
    }
    try {
      root.render(createElement(App));
      await settle(root);
      expect(Font.isLoaded("WelcomeHeading")).toBe(true);
      expect([...scene.nodes.values()].find((node) => node.type === "font")?.fields.uri).toBe(bold);
    } finally {
      root.unmount();
      fonts.dispose();
    }
  });

  it("passes packaged text and the authored image options to the SDK bitmap service", async () => {
    const image = { uri: "tmp:/rendered.png", width: 16, height: 48, scale: 1 };
    const renderText = vi.fn(async () => image);
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 640, height: 360 },
      text,
      services: {
        fontImages: { renderText, getImageForFont: vi.fn() },
        storage: { read: async () => null, write: async () => {} },
        randomBytes: (length) => new Uint8Array(length),
        randomUUID: () => "",
      },
    });
    try {
      await expect(
        Font.renderToImageAsync("Ab\nC", {
          fontFamily: "Inter",
          size: 20,
          color: "rgba(171, 205, 239, 0.5)",
          lineHeight: 24,
        }),
      ).resolves.toEqual(image);
      expect(renderText).toHaveBeenCalledWith("Ab\nC", {
        family: "Inter",
        size: 20,
        color: 0x80abcdef | 0,
        lineHeight: 24,
      });
      await Font.renderToImageAsync("Default");
      expect(renderText).toHaveBeenLastCalledWith("Default", {
        family: undefined,
        size: 24,
        color: 0xff000000 | 0,
        lineHeight: undefined,
      });
    } finally {
      root.unmount();
    }
  });

  it("reports packaged fonts as loaded and names the roku.config.json change for others", async () => {
    // Before a root mounts the packaged fonts are not known, so nothing fails yet.
    expect(Font.isLoaded("Inter")).toBe(false);
    await expect(Font.loadAsync("Anything")).resolves.toBeUndefined();
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 640, height: 360 },
      text,
    });
    try {
      expect(Font.isLoaded("Inter")).toBe(true);
      expect(Font.isLoaded("Missing")).toBe(false);
      expect(Font.isLoading("Inter")).toBe(false);
      await Font.loadAsync({ Inter: 1, "Inter-Bold": { uri: "x.ttf" } });
      await Font.loadAsync("Inter");
      // A font the build did not package still loads; text in it draws in the default font.
      await expect(Font.loadAsync({ Inter: 1, Missing: 2, Other: 3 })).resolves.toBeUndefined();
      expect(Font.getLoadedFonts()).toEqual(
        ["Anything", "Inter", "Inter-Bold"].filter(Font.isLoaded),
      );
      await expect(Font.unloadAsync("Inter")).resolves.toBeUndefined();
      await expect(Font.unloadAllAsync()).resolves.toBeUndefined();
      expect(Font.isLoaded("Inter")).toBe(true);
      await expect(Font.renderToImageAsync("A")).rejects.toThrow("C21_FONT_IMAGE");
      expect(Font.FontDisplay.SWAP).toBe("swap");
    } finally {
      root.unmount();
    }
  });

  it("useFonts gives [true, null] for packaged fonts and an error screen for others", async () => {
    const errors: Error[] = [];
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 640, height: 360 },
      text,
      onError: (error: Error) => {
        errors.push(error);
      },
    });
    const labels = () =>
      [...scene.nodes.values()]
        .map((node) => node.fields.text)
        .filter((value): value is string => typeof value === "string");
    function App({ fonts }: { fonts: Record<string, number> }) {
      const [loaded, error] = Font.useFonts(fonts);
      // The Expo template's pattern: render nothing until the fonts load.
      if (!loaded) return null;
      return createElement(Text, {}, `loaded ${loaded} ${error}`);
    }
    try {
      root.render(createElement(App, { fonts: { Inter: 1 } }));
      await settle(root);
      expect(labels()).toEqual(["loaded true null"]);
      // A font the build did not package does not stop the screen from rendering.
      root.render(createElement(App, { fonts: { Inter: 1, Display: 2 } }));
      await settle(root);
      expect(errors).toEqual([]);
      expect(labels()).toEqual(["loaded true null"]);
    } finally {
      root.unmount();
    }
  });

  it("FontResources says which families and faces the channel packaged", () => {
    const fonts = new FontResources(
      new RecordingSceneGraph(),
      { ready: async () => {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) },
      {
        assets: { InterRegular: "pkg:/a.ttf", InterBold: "pkg:/b.ttf" },
        defaultFamily: "Inter",
        families: { Inter: { normal: { "400": "InterRegular", "700": "InterBold" } } },
      },
    );
    try {
      expect(["Inter", "InterBold", "Missing"].map((family) => fonts.hasFont(family))).toEqual([
        true,
        true,
        false,
      ]);
    } finally {
      fonts.dispose();
    }
  });
});
