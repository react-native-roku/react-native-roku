import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  cacheDir: ".local/vite-cache",
  test: {
    testTimeout: 30_000,
    include: ["src/**/*.test.ts", "benchmarks/shelf/*.test.ts"],
    coverage: {
      provider: "v8",
      reportsDirectory: "coverage",
      reporter: ["text-summary", "json-summary", "html"],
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
      thresholds: { statements: 82.5, branches: 80.5, functions: 80.5, lines: 84 },
    },
  },
  resolve: {
    alias: {
      "react-native": fileURLToPath(new URL("./src/react-native/index.ts", import.meta.url)),
    },
  },
});
