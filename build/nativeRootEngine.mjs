import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

const plannedEntry = resolve(import.meta.dirname, "../src/react-native/nativeRootEngine");
const directEntry = resolve(import.meta.dirname, "../src/direct/index.ts");

const metricsEntry = resolve(import.meta.dirname, "../src/direct/bundledFontMetrics");

export function nativeRootEngineModule(specifier, importer, defines, outputDirectory) {
  if (defines?.__RNR_EXPERIMENT_DIRECT_COMMIT__ !== "true") return;
  if (
    specifier.endsWith("/bundledFontMetrics") &&
    outputDirectory &&
    resolve(dirname(importer), specifier) === metricsEntry
  ) {
    const module = resolve(outputDirectory, "fonts/packaged-advances.js");
    if (existsSync(module)) return module;
  }
  if (
    specifier.endsWith("/nativeRootEngine") &&
    resolve(dirname(importer), specifier) === plannedEntry
  )
    return directEntry;
}

/** Select before the graph is collected so neither reconciler initializes in
 * a build that doesn't use it. The source entry also works without a bundler. */
export const nativeRootEnginePlugin = {
  name: "react-native-roku:native-root-engine",
  setup(build) {
    const options = build.initialOptions;
    if (
      options.define?.__RNR_EXPERIMENT_DIRECT_COMMIT__ !== "true" &&
      !options.dropLabels?.includes("RNR_DIRECT")
    )
      options.dropLabels = [...(options.dropLabels ?? []), "RNR_DIRECT"];
    const directory = options.outdir ?? (options.outfile && dirname(options.outfile));
    const outputDirectory = directory && resolve(options.absWorkingDir ?? process.cwd(), directory);
    build.onResolve(
      { filter: /\/(nativeRootEngine|bundledFontMetrics)$/ },
      ({ path, importer }) => {
        const selected = nativeRootEngineModule(path, importer, options.define, outputDirectory);
        return selected ? { path: selected } : undefined;
      },
    );
  },
};
