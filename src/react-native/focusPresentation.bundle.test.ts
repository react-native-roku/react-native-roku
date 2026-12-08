import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { expect, it } from "vitest";

// A consumer's bundler replaces `__DEV__` with a literal. The focus hints must
// disappear from a production bundle, strings included.
async function bundled(development: boolean): Promise<string> {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("./createNativeRoot.ts", import.meta.url))],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    packages: "external",
    // The vendored Yoga build is third-party code, like the packages above.
    plugins: [
      {
        name: "external-yoga",
        setup(context) {
          context.onResolve({ filter: /yogaAssembly(\.inlined)?\.mjs$/ }, (args) => ({
            path: args.path,
            external: true,
          }));
        },
      },
    ],
    logLevel: "silent",
    define: { __DEV__: JSON.stringify(development) },
  });
  return result.outputFiles[0].text;
}

const hintStrings = [
  "is drawn after React renders",
  "a Text changed after focus moved",
  "docs/tv-focus-performance.md",
];

it("keeps the development hints out of a production bundle", async () => {
  const production = await bundled(false);
  for (const text of hintStrings) expect(production).not.toContain(text);
  expect(production).not.toContain("console.warn");
});

it("keeps the development hints in a development bundle", async () => {
  const development = await bundled(true);
  for (const text of hintStrings) expect(development).toContain(text);
});
