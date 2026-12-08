import { transformFromAstSync } from "@babel/core";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const transformerPackages = [
  "react-native-svg-transformer",
  "react-native-svg-transformer/expo",
  "react-native-svg-transformer/react-native",
];

async function configuredTransformer(root) {
  for (const name of ["metro.config.js", "metro.config.cjs", "metro.config.mjs"]) {
    const file = resolve(root, name);
    if (!existsSync(file)) continue;
    // Ordinary projects use the image loader without evaluating their Metro config.
    if (!readFileSync(file, "utf8").includes("react-native-svg-transformer")) return;
    const require = createRequire(file);
    const loaded = await import(pathToFileURL(file).href);
    const config = await (loaded.default ?? loaded);
    if (!config.resolver?.sourceExts?.includes("svg") || config.resolver.assetExts?.includes("svg"))
      return;
    const transformer = config.transformer?.babelTransformerPath;
    if (!transformer) return;
    const entry = require.resolve(transformer);
    for (const specifier of transformerPackages) {
      let candidate;
      try {
        candidate = require.resolve(specifier);
      } catch (error) {
        if (error.code !== "MODULE_NOT_FOUND" && error.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED")
          throw error;
      }
      if (candidate === entry) return { file, transform: require(entry).transform };
    }
    return;
  }
}

/** Follow the application's Metro SVG component policy in the esbuild frontend. */
export function svgComponentsPlugin(root, development) {
  return {
    name: "react-native-roku:svg-components",
    async setup(builder) {
      const transformer = await configuredTransformer(root);
      if (!transformer) return;
      builder.onLoad({ filter: /\.svg$/ }, async ({ path }) => {
        const src = readFileSync(path, "utf8");
        const result = await transformer.transform({
          src,
          filename: path,
          options: {
            platform: "roku",
            projectRoot: root,
            dev: development,
            hot: false,
            minify: false,
            enableBabelRCLookup: true,
            enableBabelRuntime: true,
            customTransformOptions: {},
            unstable_transformProfile: "default",
          },
        });
        const contents =
          result.code ??
          transformFromAstSync(result.ast, src, {
            filename: path,
            babelrc: false,
            configFile: false,
          }).code;
        return {
          contents,
          loader: "jsx",
          resolveDir: dirname(path),
          watchFiles: [transformer.file],
        };
      });
    },
  };
}
