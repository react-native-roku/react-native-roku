import { fileURLToPath } from "node:url";
import { nativeTextMemo } from "./nativeTextMemo.mjs";
import { prepareLibraryGenerators, typeScriptSource } from "./libraryGenerators.cjs";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, relative, resolve, sep, isAbsolute } from "node:path";
import { expandRequireContexts } from "./requireContext.mjs";

export async function usesReactJsxRuntime(configuration) {
  const { jsx, jsxImportSource, tsconfig, tsconfigRaw, absWorkingDir } = configuration;
  if (
    jsx !== "automatic" ||
    (jsxImportSource && jsxImportSource !== "react") ||
    !tsconfig ||
    tsconfigRaw
  )
    return false;
  const { default: ts } = await import("@typescript/typescript6");
  const project = ts.getParsedCommandLineOfConfigFile(
    resolve(absWorkingDir ?? process.cwd(), tsconfig),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic() {},
    },
  );
  return (
    !!project &&
    !project.errors.length &&
    (!project.options.jsxImportSource || project.options.jsxImportSource === "react")
  );
}

// The compiler and Babel ship with this package, so an application does not
// install them and every application builds with the same tested versions.
const packageRequire = createRequire(import.meta.url);

/**
 * Compile the application's own React sources before esbuild lowers JSX. A
 * component the compiler cannot handle stays as written, and a file Babel
 * cannot read is left for esbuild to report, so this never fails a build.
 */
export function appReactCompiler(root, generated, memoText = false) {
  const babel = packageRequire("@babel/core");
  const compiler = packageRequire("babel-plugin-react-compiler");
  const appRoot = realpathSync(root);
  const generatedRoot = resolve(appRoot, relative(root, generated));
  const inside = (base, file) => {
    const path = relative(base, file);
    return !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
  };
  return {
    name: "roku-app-react-compiler",
    async setup(builder) {
      const reuseText = memoText && (await usesReactJsxRuntime(builder.initialOptions));
      if (reuseText) {
        builder.onResolve({ filter: /^roku-compiler:pressable$/ }, () => ({
          path: fileURLToPath(new URL("../src/react-native/compilerPressable.ts", import.meta.url)),
        }));
      }
      builder.onLoad({ filter: /\.[cm]?[jt]sx?$/, namespace: "file" }, async ({ path }) => {
        if (
          !inside(appRoot, path) ||
          inside(generatedRoot, path) ||
          relative(appRoot, path).split(sep).includes("node_modules")
        )
          return;
        const original = await readFile(path, "utf8");
        const expanded = expandRequireContexts(appRoot, path, original);
        let output = expanded;
        try {
          const extension = extname(path);
          const ts = /[.]([cm]?ts|tsx)$/.test(extension);
          const jsx = extension === ".jsx" || extension === ".tsx";
          let compiled = false;
          const source = expanded?.contents ?? original;
          const parseOptions = {
            filename: path,
            configFile: false,
            babelrc: false,
            sourceMaps: "inline",
            parserOpts: { plugins: [...(jsx ? ["jsx"] : []), ...(ts ? ["typescript"] : [])] },
          };
          let result = await babel.transformAsync(source, {
            ...parseOptions,
            plugins: [
              [
                compiler,
                {
                  target: "19",
                  panicThreshold: "none",
                  logger: {
                    logEvent(_file, event) {
                      if (event.kind === "CompileSuccess") compiled = true;
                    },
                  },
                },
              ],
            ],
          });
          if (reuseText && jsx) {
            let changed = false;
            const memo = await babel.transformAsync(compiled ? result.code : source, {
              ...parseOptions,
              plugins: [
                (babel) =>
                  nativeTextMemo(babel, () => {
                    changed = true;
                  }),
              ],
            });
            if (changed) {
              result = memo;
              compiled = true;
            }
          }
          if (compiled)
            output = {
              contents: result.code,
              loader: ts ? (jsx ? "tsx" : "ts") : jsx ? "jsx" : "js",
              watchDirs: expanded?.watchDirs,
            };
        } catch {
          // Leave reporting any real syntax error to esbuild.
        }
        if (!output || !typeScriptSource.test(path)) return output;
        const lowered = prepareLibraryGenerators(path, output.contents);
        return lowered === undefined ? output : { ...output, contents: lowered, loader: "jsx" };
      });
    },
  };
}
