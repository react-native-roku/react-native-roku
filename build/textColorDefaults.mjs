import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const colorSources = new Set([
  resolve(import.meta.dirname, "../src/graphics/textRasterGeometry.ts"),
  resolve(import.meta.dirname, "../src/layout/nativeNodeFields.ts"),
]);

// Apply the opt-in while loading the renderer. Existing projects compile the same source.
export function useLightTextDefaults(path, source) {
  return colorSources.has(path)
    ? source.replaceAll('style.color ?? "white"', 'style.color ?? "black"')
    : source;
}

export const lightTextDefaultsPlugin = {
  name: "react-native-roku:light-text-defaults",
  setup(builder) {
    builder.onLoad({ filter: /[\\/](?:nativeNodeFields|textRasterGeometry)\.ts$/ }, ({ path }) => {
      if (!colorSources.has(path)) return;
      return { loader: "ts", contents: useLightTextDefaults(path, readFileSync(path, "utf8")) };
    });
  },
};
