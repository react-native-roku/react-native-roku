import { transformSync } from "@babel/core";
import { readdirSync, realpathSync } from "node:fs";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";

export function expandRequireContexts(root, file, source) {
  if (!/\brequire\s*\.\s*context\b/.test(source)) return undefined;
  const watchDirs = new Set();
  const extension = extname(file);
  const typescript = /\.(?:[cm]?ts|tsx)$/.test(extension);
  const jsx = /\.(?:jsx?|tsx)$/.test(extension);
  const result = transformSync(source, {
    filename: file,
    configFile: false,
    babelrc: false,
    sourceMaps: "inline",
    parserOpts: { plugins: [...(jsx ? ["jsx"] : []), ...(typescript ? ["typescript"] : [])] },
    plugins: [
      ({ types: t, template }) => ({
        visitor: {
          CallExpression(path) {
            const { callee, arguments: args } = path.node;
            if (
              !t.isMemberExpression(callee, { computed: false }) ||
              !t.isIdentifier(callee.object, { name: "require" }) ||
              !t.isIdentifier(callee.property, { name: "context" }) ||
              path.scope.getBinding("require")
            )
              return;
            const [request, recursive, filter, mode] = args;
            if (
              args.length > 4 ||
              !t.isStringLiteral(request) ||
              (recursive && !t.isBooleanLiteral(recursive)) ||
              (filter && !t.isRegExpLiteral(filter)) ||
              (mode && !t.isStringLiteral(mode, { value: "sync" }))
            )
              throw path.buildCodeFrameError(
                "Use a literal directory, Boolean and regular expression for synchronous require.context.",
              );
            const directory = realpathSync(resolve(dirname(file), request.value));
            const fromRoot = relative(realpathSync(root), directory);
            if (
              isAbsolute(request.value) ||
              isAbsolute(fromRoot) ||
              fromRoot === ".." ||
              fromRoot.startsWith(".." + sep)
            )
              throw path.buildCodeFrameError(
                "require.context must read a directory inside the app.",
              );
            const pattern = filter && new RegExp(filter.pattern, filter.flags);
            const keys = [];
            function visit(current) {
              watchDirs.add(current);
              for (const entry of readdirSync(current, { withFileTypes: true })) {
                if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
                const child = resolve(current, entry.name);
                if (entry.isDirectory() && (recursive?.value ?? true)) visit(child);
                if (!entry.isFile()) continue;
                const key = "./" + relative(directory, child).split(sep).join("/");
                if (pattern) pattern.lastIndex = 0;
                if (!pattern || pattern.test(key)) keys.push(key);
              }
            }
            visit(directory);
            keys.sort();
            const clauses = keys.map((key) => {
              const name = JSON.stringify(key);
              const importPath = JSON.stringify(resolve(directory, key));
              return "case " + name + ": return require(" + importPath + ");";
            });
            path.replaceWith(
              template.expression.ast(
                "(() => { const context = key => { switch (key) {" +
                  clauses.join("") +
                  '} const error = new Error("Cannot find module " + key);' +
                  ' error.code = "MODULE_NOT_FOUND"; throw error; };' +
                  "context.keys = () => " +
                  JSON.stringify(keys) +
                  "; return context; })()",
              ),
            );
            path.skip();
          },
        },
      }),
    ],
  });
  if (!watchDirs.size) return undefined;
  return {
    contents: result.code,
    loader: typescript ? (jsx ? "tsx" : "ts") : jsx ? "jsx" : "js",
    watchDirs: [...watchDirs],
  };
}
