// Walk only the declarations an exported signature names. Do not fingerprint
// private siblings, React's own declarations or the TypeScript standard library.
import { dirname, relative, sep } from "node:path";
import ts from "@typescript/typescript6";

export function bindingTypes(program, files, print) {
  const checker = program.getTypeChecker();
  let base = dirname(files[0]);
  while (files.some((file) => relative(base, file).startsWith(".." + sep))) base = dirname(base);
  const graph = new Map();
  function local(file) {
    // The package itself may be installed under node_modules.
    return (
      !program.isSourceFileDefaultLibrary(file) &&
      (!program.isSourceFileFromExternalLibrary(file) ||
        !relative(base, file.fileName)
          .split(sep)
          .some((part) => part === ".." || part === "node_modules"))
    );
  }
  function collect(symbol) {
    const file = symbol.declarations[0].getSourceFile();
    const key = relative(base, file.fileName).split(sep).join("/") + "#" + symbol.name;
    if (graph.has(key)) return key;
    const references = new Set();
    const members = new Set();
    const record = { type: print(symbol) };
    graph.set(key, record); // Recursive and mutually recursive types.
    function visit(node) {
      if (ts.isIdentifier(node)) {
        const candidate = checker.getSymbolAtLocation(node);
        const target =
          candidate &&
          (candidate.flags & ts.SymbolFlags.Alias
            ? checker.getAliasedSymbol(candidate)
            : candidate);
        const declaration = target?.declarations?.[0];
        if (
          declaration &&
          target !== symbol &&
          (ts.isTypeAliasDeclaration(declaration) ||
            ts.isInterfaceDeclaration(declaration) ||
            ts.isClassDeclaration(declaration) ||
            ts.isFunctionDeclaration(declaration) ||
            ts.isVariableDeclaration(declaration) ||
            ts.isEnumDeclaration(declaration)) &&
          local(declaration.getSourceFile())
        )
          references.add(collect(target));
      }
      if (
        (ts.isPropertySignature(node) ||
          ts.isMethodSignature(node) ||
          ts.isPropertyDeclaration(node) ||
          ts.isMethodDeclaration(node)) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name))
      )
        members.add(node.name.text);
      ts.forEachChild(node, visit);
    }
    for (const declaration of symbol.declarations) {
      visit(declaration);
      // A newly added base can introduce fields without changing the
      // declared member list of the interface that inherits it.
      for (const clause of declaration.heritageClauses ?? []) {
        if (clause.token === ts.SyntaxKind.ExtendsKeyword)
          for (const baseType of clause.types)
            for (const property of checker.getTypeAtLocation(baseType).getProperties())
              if (property.declarations?.some((d) => local(d.getSourceFile())))
                members.add(property.name);
      }
    }
    if (references.size) record.references = [...references].sort();
    if (members.size) record.members = [...members].sort();
    return key;
  }
  return { collect, graph };
}

// Keep the original floor of a name when an optional property is added.
// The first graph is a baseline. Only additions after that baseline need a
// separate floor. Qualify members by owner so identical names do not hide them.
export function fieldVersions(graph, root, previous, old, renderer) {
  if (!old?.declaration) return {};
  const prior = new Set([old.declaration]);
  for (const key of prior) for (const next of previous.types[key].references ?? []) prior.add(next);
  const reachable = new Set([root]);
  const fields = new Map();
  for (const key of reachable) {
    const current = graph.get(key);
    for (const next of current.references ?? []) reachable.add(next);
    // A new child record is gated by the field that introduced it.
    // Its own keys may be common words in unrelated existing data.
    if (!prior.has(key)) continue;
    const before = previous.types[key];
    for (const name of current.members ?? []) {
      if (!before?.members?.includes(name)) fields.set(name, renderer);
      else if (Object.hasOwn(old.fields ?? {}, name) && !fields.has(name))
        fields.set(name, old.fields[name]);
    }
  }
  return Object.fromEntries([...fields].sort());
}
