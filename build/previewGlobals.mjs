import { readFile } from "node:fs/promises";
import { basename, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";
import { applicationGlobalDefines } from "./applicationGlobals.mjs";

const scopeFactory = fileURLToPath(new URL("./applicationGlobals.mjs", import.meta.url));
export const previewGlobalsProperty = "__RNR_ROKU_PREVIEW_GLOBALS__";

export function previewGlobalsPlugin(generated, absent, names) {
  const entry = resolve(generated, "application.mjs");
  const moduleDirectories = ["chunks", "metro-modules"].map(
    (name) => resolve(generated, name) + sep,
  );
  const scope = resolve(generated, "preview-roku-globals.mjs");
  return {
    name: "roku-preview-globals",
    setup(builder) {
      builder.onLoad({ filter: /preview-roku-globals\.mjs$/ }, ({ path }) => {
        if (path !== scope) return;
        return {
          contents: `import { createApplicationGlobals } from ${JSON.stringify(scopeFactory)};export const globals = createApplicationGlobals(globalThis, ${JSON.stringify(absent)});globalThis.${previewGlobalsProperty}=globals;`,
          loader: "js",
        };
      });
      builder.onResolve({ filter: /^roku:preview-globals$/ }, () => ({ path: scope }));
      builder.onLoad({ filter: /\.m?js$/ }, async ({ path }) => {
        if (path !== entry && !moduleDirectories.some((directory) => path.startsWith(directory)))
          return;
        let source = await readFile(path, "utf8");
        const map = /\/\/# sourceMappingURL=([\w.-]+\.map)\s*$/.exec(source);
        if (map) {
          const data = await readFile(resolve(dirname(path), map[1]));
          source =
            source.slice(0, map.index) +
            `//# sourceMappingURL=data:application/json;base64,${data.toString("base64")}\n`;
        }
        let binding = "__rokuPreviewGlobals";
        while (source.includes(binding)) binding += "_";
        const { code } = await transform(source, {
          sourcefile: basename(path),
          sourcemap: "inline",
          banner: `import { globals as ${binding} } from "roku:preview-globals";`,
          define: applicationGlobalDefines(names, binding),
        });
        return {
          contents: code,
          loader: "js",
          resolveDir: dirname(path),
        };
      });
    },
  };
}
