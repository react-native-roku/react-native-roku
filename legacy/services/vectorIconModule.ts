import { nativeFontImages } from "../../src/react-native/environment";
import { UnavailabilityError } from "../../src/services/expoModuleClasses";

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
