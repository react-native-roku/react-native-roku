/**
 * Roku implementation of the `ExpoFontLoader` native module.
 *
 * The module defines `getLoadedFonts`, `loadAsync` and `loadFontFamilyAsync`
 * (ios/FontLoaderModule.swift, android/.../FontLoaderModule.kt). Like iOS and Android it
 * has no `unloadAsync` or `unloadAllAsync`, so `Font.unloadAsync` throws
 * `ERR_UNAVAILABLE` here as it does there.
 *
 * A Roku channel packages its fonts when it is built, so "loading" a font means
 * telling the text engine that a family name stands for a font file the build
 * already put in the package. `localUri` is that file's address (the asset's `uri`,
 * which expo-asset answers unchanged). The engine names such a file
 * `rnr-font:<uri>` (src/layout/fontFaces.mjs, bundledFontFamily); a file the build did not
 * package leaves text in the default font, which `platform.fonts.has` reports.
 */
import { warnOnce } from "../shared/warn.ts";

/** The part of react-native-roku's platform object this module uses. */
type RokuPlatform = {
  fonts: {
    registerPackaged(family: string, face: string): void;
    has(family: string): boolean;
  };
};

interface FontFace {
  localUri?: unknown;
  weight?: number;
  style?: string;
}

/** The private family name the text engine gives a packaged font file. */
const packagedFace = (uri: string): string => `rnr-font:${uri}`;

export default function createExpoFontLoader(platform: RokuPlatform) {
  /** The families registered since the app started. */
  const loaded = new Set<string>();

  function register(family: string, localUri: unknown): boolean {
    if (typeof localUri !== "string" || !localUri) {
      warnOnce(
        `font-uri:${family}`,
        `The font "${family}" has no file address, so it cannot be registered and text draws in the default font.`,
      );
      return false;
    }
    platform.fonts.registerPackaged(family, packagedFace(localUri));
    loaded.add(family);
    return true;
  }

  return {
    /** The families loaded since the app started, plus any family the channel packaged under the same name that is asked about by `Font.isLoaded`. */
    getLoadedFonts: (): string[] => [...loaded],
    loadAsync: async (family: string, localUri: string): Promise<void> => {
      register(family, localUri);
    },
    loadFontFamilyAsync: async (family: string, faces: readonly FontFace[]): Promise<void> => {
      // The text engine keeps one file per family name at run time. The regular upright face
      // stands for the family; weights and styles come from `fonts.families` in roku.config.json.
      const [first] = faces;
      if (!first) return;
      const regular =
        faces.find(
          (face) => (face.weight === undefined || face.weight === 400) && !face.style?.length,
        ) ?? first;
      register(family, regular.localUri);
      if (faces.length > 1)
        warnOnce(
          `font-faces:${family}`,
          `The font family "${family}" has ${faces.length} faces, and Roku registers one file per family at run time, so only the regular face is used. Declare the weights under "fonts.families" in roku.config.json to get them all.`,
        );
    },
  };
}
