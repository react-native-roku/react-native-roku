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

// An object can be built in a different local helper and spread into JSX.
// Collect static member names across the binding graph, including reads,
// writes, destructuring, type lookups and string-literal computed keys.
export function bindingMembers(path, text) {
  const names = new Set();
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  // Only follow constants actually used as keys. A label or URL containing
  // the name of a newer field does not use it. Never evaluate user code.
  const keys = new Set();
  const initializers = new Map();
  function computed(node) {
    while (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node)
    )
      node = node.expression;
    if (ts.isStringLiteralLike(node)) names.add(node.text);
    else if (ts.isIdentifier(node)) keys.add(node.text);
  }
  function visit(node) {
    if (ts.isVariableDeclarationList(node) && node.flags & ts.NodeFlags.Const) {
      for (const { name, initializer } of node.declarations) {
        if (!ts.isIdentifier(name) || !initializer) continue;
        if (!initializers.has(name.text)) initializers.set(name.text, []);
        initializers.get(name.text).push(initializer);
      }
    } else if (ts.isElementAccessExpression(node)) {
      computed(node.argumentExpression);
    } else if (ts.isIndexedAccessTypeNode(node)) {
      if (ts.isLiteralTypeNode(node.indexType) && ts.isStringLiteralLike(node.indexType.literal))
        names.add(node.indexType.literal.text);
    } else if (
      ts.isPropertyAccessExpression(node) ||
      ts.isPropertyAssignment(node) ||
      ts.isShorthandPropertyAssignment(node) ||
      ts.isJsxAttribute(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isBindingElement(node) ||
      ts.isPropertySignature(node) ||
      ts.isPropertyDeclaration(node)
    ) {
      const name = node.propertyName ?? node.name;
      if (ts.isComputedPropertyName(name)) computed(name.expression);
      else if (ts.isStringLiteralLike(name) || ts.isIdentifier(name)) names.add(name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  // Iterating a Set also visits newly discovered aliases, once per name.
  for (const key of keys) for (const value of initializers.get(key) ?? []) computed(value);
  return names;
}
