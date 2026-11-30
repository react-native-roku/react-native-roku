import { createElement } from "react";
import { describe, expect, it } from "vitest";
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
      const missing = Font.loadAsync({ Inter: 1, Missing: 2, Other: 3 });
      await expect(missing).rejects.toThrow("C04_FONT_ASSET");
      await expect(missing).rejects.toThrow(
        /"Missing", "Other" are not in roku\.config\.json "fonts"/,
      );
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
      // A bare root rethrows; the application host shows it on the error screen.
      try {
        root.render(createElement(App, { fonts: { Inter: 1, Display: 2 } }));
        await settle(root);
      } catch (error) {
        errors.push(error as Error);
      }
      expect(errors.map(String).join("\n")).toMatch(
        /C04_FONT_ASSET.*"Display" is not in roku\.config\.json/,
      );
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
