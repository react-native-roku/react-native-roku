import type { TextRasterSpec } from "../graphics/textRaster.types";
import type { LayoutStyle } from "../layout/flexLayout";
import type { TextMetrics } from "../layout/textLayout";
import { nativeVectorIconImages } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";
import { UnavailabilityError } from "./expoModuleClasses";

interface IconFonts {
  hasFont(family: string): boolean;
  fontFamily(style: LayoutStyle): string;
  prepare(style: LayoutStyle): void | Promise<void>;
  metrics(style: LayoutStyle): TextMetrics;
}

export interface VectorIconImages {
  getImageForFont(family: string, glyph: string, size: number, color: number): Promise<string>;
}

/** The upstream JavaScript cache keeps returned URIs for the channel's lifetime. */
export function createVectorIconImages(
  fonts: IconFonts,
  draw: (specs: readonly TextRasterSpec[], name: string) => Promise<string>,
): VectorIconImages {
  const images = new Map<string, Promise<string>>();
  let sequence = 0,
    reservedBytes = 0;
  return {
    async getImageForFont(family, glyph, size, color) {
      if (typeof family !== "string" || !fonts.hasFont(family))
        throw new RokuHostError("C04_FONT_ASSET", "No packaged icon font has that family name");
      if (!Number.isInteger(size) || size < 1 || size > 512)
        throw new RangeError("An icon image needs a size in 1–512 logical pixels");
      if (typeof glyph !== "string" || !glyph.length)
        throw new TypeError("An icon image needs a nonempty glyph");
      if (!Number.isInteger(color) || color !== (color | 0))
        throw new TypeError("An icon image needs the signed ARGB value from processColor");
      const key = JSON.stringify([family, glyph, size, color]);
      const existing = images.get(key);
      if (existing) return existing;
      // Separately bound retained icon files. The renderer still owns its full
      // text-raster cache and the transport removes both sets when it retires.
      const bytes = size * size * 4;
      if (reservedBytes + bytes > 2 * 1024 * 1024)
        throw new RokuHostError("C04_RASTER_BUDGET", "The channel icon bitmap budget was reached");
      reservedBytes += bytes;
      const name = `icon-${++sequence}.png`;
      const pending = Promise.resolve().then(async () => {
        const style = { fontFamily: family, fontSize: size };
        await fonts.prepare(style);
        const { lineHeight } = fonts.metrics(style);
        return draw(
          [
            {
              width: size,
              height: size,
              inset: 0,
              scale: 1,
              fontFamily: fonts.fontFamily(style),
              fontSize: size,
              layoutSize: size,
              layoutLineHeight: lineHeight,
              commands: [{ text: glyph, x: 0, y: (size - lineHeight) / 2, width: size }],
              color: String(((color << 8) | (color >>> 24)) >>> 0),
              shadowColor: "0",
              shadowRadius: 0,
              shadowX: 0,
              shadowY: 0,
            },
          ],
          name,
        );
      });
      images.set(key, pending);
      try {
        return await pending;
      } catch (error) {
        images.delete(key);
        reservedBytes -= bytes;
        throw error;
      }
    },
  };
}

const unavailable = (operation: string) =>
  new UnavailabilityError("react-native-vector-icons", operation);

export const vectorIconModule = Object.freeze({
  async getImageForFont(family: string, glyph: string, size: number, color: number) {
    const images = nativeVectorIconImages();
    if (!images) throw unavailable("native icon images");
    return images.getImageForFont(family, glyph, size, color);
  },
  getImageForFontSync(): never {
    throw unavailable("synchronous icon images");
  },
  async loadFontWithFileName(): Promise<never> {
    throw unavailable("loading fonts outside the package");
  },
});
