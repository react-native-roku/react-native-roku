// The companion copies this scanner from its verified renderer archive.
// Keep it independent of renderer internals so both builds read the same names.
import ts from "@typescript/typescript6";

// Use the source spelling, before TypeScript erases types or renames imports.
// Namespace imports and computed access can use any export of that entry.
export function rendererImports(path, text) {
  const names = new Set();
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  function visit(node) {
    let source;
    let imported = [];
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      source = node.moduleSpecifier;
      const clause = node.importClause;
      if (clause?.name) imported.push("default");
      const bindings = clause?.namedBindings ?? node.exportClause;
      if (bindings?.elements) {
        for (const spec of bindings.elements) imported.push((spec.propertyName ?? spec.name).text);
      } else if (bindings || ts.isExportDeclaration(node)) imported.push("*");
    } else if (ts.isImportTypeNode(node)) {
      source = node.argument.literal;
      let property = node.qualifier;
      while (property && ts.isQualifiedName(property)) property = property.left;
      imported.push(property?.text ?? "*");
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      source = node.arguments[0];
      imported.push("*");
    } else if (ts.isExternalModuleReference(node)) {
      source = node.expression;
      imported.push("*");
    }
    if (
      source &&
      ts.isStringLiteralLike(source) &&
      /^react-native-roku(?:\/|$)/.test(source.text)
    ) {
      for (const name of imported) names.add(source.text + "#" + name);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return names;
}
