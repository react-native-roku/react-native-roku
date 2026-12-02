import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { reactNavigationLeaf } from "./build/reactNavigation.mjs";

export default defineConfig({
  plugins: [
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
    include: ["src/**/*.test.ts", "benchmarks/shelf/*.test.ts"],
    // React Navigation ships untranspiled imports of `react-native`; load it
    // through Vite so the aliases below apply to it.
    server: { deps: { inline: [/@react-navigation[\\/]/] } },
    coverage: {
      provider: "v8",
      reportsDirectory: "coverage",
      reporter: ["text-summary", "json-summary", "html"],
      include: ["src/**/*.{ts,tsx,mts,mjs}"],
      // Declaration files have no runtime code. src/testing stays included:
      // RecordingSceneGraph and CanvasSceneGraph are public exports, not fakes.
      exclude: ["src/**/*.test.ts", "src/**/*.d.ts", "src/**/*.d.mts"],
      // Set just under the measured totals (November 2026: statements 83.2%,
      // branches 81.5%, functions 81.4%, lines 84.7%) so coverage cannot drop
      // unnoticed. Raise them when coverage improves.
      thresholds: { statements: 82.5, branches: 80.5, functions: 80.5, lines: 84 },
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
