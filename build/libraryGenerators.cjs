/** The SDK's loop transform moves captured loop bodies into arrows. A yield in
 * one of those bodies then sits outside its generator and the channel cannot
 * compile. Lower generators before either frontend links them, including
 * for-await, early return and iterator cleanup. */
const typeScriptSource = /\.(?:[cm]?ts|tsx)$/;

function prepareLibraryGenerators(file, source) {
  if ((!/\.[cm]?js$/.test(file) && !typeScriptSource.test(file)) || !source.includes("yield"))
    return undefined;
  const ts = require("@typescript/typescript6");
  const parsed = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    false,
    typeScriptSource.test(file)
      ? file.endsWith(".tsx")
        ? ts.ScriptKind.TSX
        : ts.ScriptKind.TS
      : ts.ScriptKind.JSX,
  );
  function hasGenerator(node) {
    return (ts.isFunctionLike(node) && node.asteriskToken) || ts.forEachChild(node, hasGenerator);
  }
  if (parsed.parseDiagnostics.length || !hasGenerator(parsed)) return undefined;
  return ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      allowJs: true,
      target: ts.ScriptTarget.ES5,
      module: ts.ModuleKind.Preserve,
      jsx: ts.JsxEmit.Preserve,
      downlevelIteration: true,
      inlineSources: true,
      inlineSourceMap: true,
    },
  }).outputText;
}

module.exports = { prepareLibraryGenerators, typeScriptSource };
