import { dirname, resolve } from "node:path";

const plannedEntry = resolve(import.meta.dirname, "../src/react-native/nativeRootEngine");
const directEntry = resolve(import.meta.dirname, "../src/direct/index.ts");

export function nativeRootEngineModule(specifier, importer, defines) {
  if (
    defines?.__RNR_EXPERIMENT_DIRECT_COMMIT__ === "true" &&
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
    build.onResolve({ filter: /\/nativeRootEngine$/ }, ({ path, importer }) => {
      const selected = nativeRootEngineModule(path, importer, build.initialOptions.define);
      return selected ? { path: selected } : undefined;
    });
  },
};
