import type { TextRasterSpec } from "../graphics/textRaster.types";
import type { LayoutStyle } from "../layout/flexLayout";
import type { TextMetrics } from "../layout/textLayout";
import { nativeFontImages } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";
import { UnavailabilityError } from "./expoModuleClasses";

interface PackagedFonts {
  hasFont(family: string): boolean;
  fontFamily(style: LayoutStyle): string;
  prepare(style: LayoutStyle): void | Promise<void>;
  metrics(style: LayoutStyle): TextMetrics;
}

export interface FontImageOptions {
  readonly family?: string;
  readonly size: number;
  readonly color: number;
  readonly lineHeight?: number;
}

export interface FontImageSource {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

export interface FontImages {
  getImageForFont(family: string, glyph: string, size: number, color: number): Promise<string>;
  renderText(text: string, options: FontImageOptions): Promise<FontImageSource>;
}

/** Image consumers can retain a URI for the channel's lifetime. */
export function createFontImages(
  fonts: PackagedFonts,
  draw: (specs: readonly TextRasterSpec[], name: string) => Promise<string>,
): FontImages {
  const images = new Map<string, Promise<FontImageSource>>();
  let sequence = 0,
    reservedBytes = 0;
  async function request(text: string, options: FontImageOptions, mode: "icon" | "text") {
    const { family, size, color, lineHeight: requestedLineHeight } = options;
    if (
      (mode === "icon" || family !== undefined) &&
      (typeof family !== "string" || !fonts.hasFont(family))
    )
      throw new RokuHostError("C04_FONT_ASSET", "No packaged font has that family name");
    if (!Number.isInteger(size) || size < 1 || size > 512)
      throw new RangeError("A font image needs a size in 1–512 logical pixels");
    if (typeof text !== "string" || !text.length)
      throw new TypeError("A font image needs nonempty text");
    if (!Number.isInteger(color) || color !== (color | 0))
      throw new TypeError("A font image needs the signed ARGB value from processColor");
    if (
      requestedLineHeight !== undefined &&
      (!Number.isFinite(requestedLineHeight) || requestedLineHeight <= 0)
    )
      throw new RangeError("A font image needs a positive line height");
    const key = JSON.stringify([mode, family, text, size, color, requestedLineHeight]);
    const existing = images.get(key);
    if (existing) return existing;
    const name = `icon-${++sequence}.png`;
    let bytes = 0;
    const pending = Promise.resolve().then(async (): Promise<FontImageSource> => {
      const style = { fontFamily: family, fontSize: size };
      await fonts.prepare(style);
      const metrics = fonts.metrics(style);
      const lines = mode === "icon" ? [text] : text.split(/\r\n?|\n/);
      const lineHeight =
        mode === "icon" ? size : Math.ceil(requestedLineHeight ?? metrics.lineHeight);
      const width =
        mode === "icon"
          ? size
          : Math.ceil(lines.reduce((size, line) => Math.max(size, metrics.width(line)), 1));
      const height = lines.length * lineHeight;
      if (!(width >= 1 && width <= 2048 && height >= 1 && height <= 2048))
        throw new RangeError("A font image must fit Roku's 2048 pixel bitmap bounds");
      // The renderer still owns its separate text-raster cache. The transport
      // removes both sets of files when it retires.
      const allocation = Math.max(width * height * 4, 256);
      if (reservedBytes + allocation > 2 * 1024 * 1024)
        throw new RokuHostError("C04_RASTER_BUDGET", "The channel font bitmap budget was reached");
      bytes = allocation;
      reservedBytes += bytes;
      const y = (lineHeight - metrics.lineHeight) / 2;
      const uri = await draw(
        [
          {
            width,
            height,
            inset: 0,
            scale: 1,
            fontFamily: fonts.fontFamily(style),
            fontSize: size,
            layoutSize: size,
            layoutLineHeight: metrics.lineHeight,
            commands: lines.flatMap((line, index) =>
              line ? [{ text: line, x: 0, y: y + index * lineHeight, width }] : [],
            ),
            color: String(((color << 8) | (color >>> 24)) >>> 0),
            shadowColor: "0",
            shadowRadius: 0,
            shadowX: 0,
            shadowY: 0,
          },
        ],
        name,
      );
      return Object.freeze({ uri, width, height, scale: 1 });
    });
    images.set(key, pending);
    try {
      return await pending;
    } catch (error) {
      images.delete(key);
      reservedBytes -= bytes;
      throw error;
    }
  }
  return {
    async getImageForFont(family, glyph, size, color) {
      return (await request(glyph, { family, size, color }, "icon")).uri;
    },
    renderText(text, options) {
      return request(text, { ...options, size: Math.ceil(options.size) }, "text");
    },
  };
}

const unavailable = (operation: string) =>
  new UnavailabilityError("react-native-vector-icons", operation);

export const vectorIconModule = Object.freeze({
  async getImageForFont(family: string, glyph: string, size: number, color: number) {
    const images = nativeFontImages();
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
