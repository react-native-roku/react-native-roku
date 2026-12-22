import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { reactNavigationLeaf } from "./legacy/reactNavigation.mjs";

const engine = process.env.RNR_TEST_ENGINE ?? "direct";
const coveragePart = process.env.RNR_COVERAGE_PART;
if (engine !== "planned" && engine !== "direct")
  throw Error("RNR_TEST_ENGINE must be planned or direct");

const plannedRoot = fileURLToPath(
  new URL("./src/react-native/createNativeRoot.ts", import.meta.url),
);
const rootEntry = fileURLToPath(new URL("./src/react-native/nativeRootEngine.ts", import.meta.url));
const directRoot = fileURLToPath(new URL("./src/direct/index.ts", import.meta.url));

export default defineConfig({
  define: engine === "direct" ? { __RNR_EXPERIMENT_DIRECT_COMMIT__: "true" } : {},
  plugins: [
    {
      name: "native-root-under-test",
      enforce: "pre",
      async resolveId(source, importer) {
        if (
          engine !== "direct" ||
          !/(?:^|\/)(?:createNativeRoot|nativeRootEngine)(?:\.ts)?$/.test(source)
        )
          return;
        const resolved = await this.resolve(source, importer, { skipSelf: true });
        if (resolved?.id === plannedRoot || resolved?.id === rootEntry) return directRoot;
      },
    },
    {
      // Take the same React Native variants of React Navigation's platform
      // files that the Roku build takes.
      name: "react-navigation-native-leaves",
      enforce: "pre",
      resolveId: (source, importer) =>
        reactNavigationLeaf(source, importer ?? "", fileURLToPath(new URL(".", import.meta.url))) ??
        undefined,
    },
  ],
  cacheDir: ".local/vite-cache",
  test: {
    env: { RNR_TEST_ENGINE: engine },
    // Coverage makes the randomized layout tests several times slower.
    ...(coveragePart ? { testTimeout: 30_000 } : {}),
    include: ["src/**/*.test.ts", "benchmarks/shelf/*.test.ts"],
    ...(process.env.RNR_TEST_ROUTING_DIR
      ? { runner: fileURLToPath(new URL("./scripts/direct-check-runner.mjs", import.meta.url)) }
      : {}),
    // React Navigation ships untranspiled imports of `react-native`; load it
    // through Vite so the aliases below apply to it.
    server: { deps: { inline: [/@react-navigation[\\/]/] } },
    coverage: {
      provider: "v8",
      reportsDirectory: coveragePart ?? "coverage",
      reporter: coveragePart ? [] : ["text-summary", "json-summary", "html"],
      include: ["src/**/*.{ts,tsx,mts,mjs}"],
      // Declaration files have no runtime code. src/testing stays included:
      // RecordingSceneGraph and CanvasSceneGraph are public exports, not fakes.
      exclude: [
        "src/**/*.test.ts",
        "src/**/*.d.ts",
        "src/**/*.d.mts",
        // Only the inlined Yoga build runs in a channel. The original is the
        // test oracle for yogaAssemblyInlined.test.ts, which still runs.
        "src/layout/yogaAssembly.mjs",
      ],
      // The collector runs measure different engines. Check the same thresholds
      // against their merged coverage, with every source file still included.
      thresholds: coveragePart
        ? undefined
        : { statements: 82.5, branches: 80.5, functions: 80.5, lines: 84 },
    },
  },
  resolve: {
    alias: {
      "react-native": fileURLToPath(new URL("./src/react-native/index.ts", import.meta.url)),
      "expo-router": fileURLToPath(new URL("./src/navigation/expoRouter.ts", import.meta.url)),
      "react-native-svg": fileURLToPath(new URL("./src/vector/svg.ts", import.meta.url)),
      "react-native-safe-area-context": fileURLToPath(
        new URL("./src/react-native/safeArea.ts", import.meta.url),
      ),
    },
  },
});
