import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

const metricsEntry = resolve(import.meta.dirname, "../src/direct/bundledFontMetrics");

/** Resolve only the renderer's placeholder, leaving host tests on their fallback metrics. */
export function fontMetricsModule(specifier, importer, outputDirectory) {
  if (
    !outputDirectory ||
    !specifier.endsWith("/bundledFontMetrics") ||
    resolve(dirname(importer), specifier) !== metricsEntry
  )
    return;
  const path = resolve(outputDirectory, "fonts/packaged-advances.js");
  if (existsSync(path)) return path;
}

export const fontMetricsPlugin = {
  name: "react-native-roku:font-metrics",
  setup(build) {
    const options = build.initialOptions;
    const directory = options.outdir ?? (options.outfile && dirname(options.outfile));
    const outputDirectory = directory && resolve(options.absWorkingDir ?? process.cwd(), directory);
    build.onResolve({ filter: /\/bundledFontMetrics$/ }, ({ path, importer }) => {
      const selected = fontMetricsModule(path, importer, outputDirectory);
      return selected ? { path: selected } : undefined;
    });
  },
};
