import { registry } from "./registry.mjs";
import { readFileSync, existsSync } from "node:fs";
import { resolve, relative } from "node:path";
import ts from "@typescript/typescript6";
import { createHash } from "node:crypto";
import { cacheKey, stableJson } from "./buildCache.mjs";

export const compatibility = registry;
/**
 * TypeScript names a well-known symbol property `__@iterator@213`: the number is an internal
 * symbol id that changes whenever the program changes (a new file, a different dependency
 * version), so the same API reads differently after an unrelated merge. The number is dropped.
 */
export function stableSymbolName(name) {
  return name.replace(/^(__@[^@]+)@\d+$/, "$1");
}
/** Names with their symbol ids removed, without repeats, in order. */
export function stableSymbolNames(names) {
  return [...new Set(names.map(stableSymbolName))];
}
export function discoverAdapterSurface(root, modules = compatibility.modules) {
  const entries = Object.values(modules).map((module) => resolve(root, module.source));
  const program = ts.createProgram(entries, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    skipLibCheck: true,
    esModuleInterop: true,
    noEmit: true,
  });
  const checker = program.getTypeChecker(),
    result = {};
  for (const [name, module] of Object.entries(modules)) {
    const source = program.getSourceFile(resolve(root, module.source));
    const symbol = source && checker.getSymbolAtLocation(source);
    if (!symbol) throw Error(`Cannot inspect adapter ${name}`);
    const exports = {};
    for (let item of checker.getExportsOfModule(symbol)) {
      const exportName = item.name;
      if (item.flags & ts.SymbolFlags.Alias) item = checker.getAliasedSymbol(item);
      if (!(item.flags & ts.SymbolFlags.Value)) continue;
      const declaration = item.valueDeclaration ?? item.declarations?.[0] ?? source;
      const type = checker.getTypeOfSymbolAtLocation(item, declaration);
      const members = checker
        .getPropertiesOfType(type)
        .map((member) => stableSymbolName(member.name))
        .filter(
          (value) =>
            !value.startsWith("__") &&
            !["prototype", "displayName", "defaultProps", "propTypes", "$$typeof"].includes(value),
        )
        .sort();
      const props = new Set();
      let openProps = false;
      if (/^[A-Z]/.test(exportName))
        for (const signature of type.getCallSignatures()) {
          const parameter = signature.parameters[0];
          if (parameter) {
            const propsType = checker.getTypeOfSymbolAtLocation(parameter, declaration);
            openProps ||= Boolean(propsType.getStringIndexType());
            for (const prop of checker.getPropertiesOfType(propsType))
              props.add(stableSymbolName(prop.name));
          }
        }
      exports[exportName] = { members, props: [...props].sort(), openProps };
    }
    result[name] = Object.fromEntries(
      Object.entries(exports).sort(([a], [b]) => a.localeCompare(b)),
    );
  }
  return result;
}
/** Names with references in type positions and none in value positions. */
function typeOnlyReferences(source) {
  const types = new Set();
  const values = new Set();
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      let reference = node;
      while (ts.isQualifiedName(reference.parent)) reference = reference.parent;
      if (
        ts.isPartOfTypeNode(reference) ||
        ts.isInTypeQuery(node) ||
        (ts.isExportSpecifier(parent) && (parent.isTypeOnly || parent.parent.parent.isTypeOnly))
      )
        types.add(node.text);
      else if (
        (!ts.isDeclarationName(node) || ts.isShorthandPropertyAssignment(parent)) &&
        (!ts.isPropertyAccessExpression(parent) || parent.expression === node)
      )
        values.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  for (const name of values) types.delete(name);
  return types;
}

const auditorSource = readFileSync(new URL(import.meta.url));
/**
 * Inventory the actual bundled source graph. Spreads/dynamic access remain explicit review evidence.
 *
 * Each file is audited on its own (no state crosses from one file to the next), so with a
 * `cache` (see buildCache.mjs) a file whose bytes, path and audit inputs were audited before
 * contributes its stored findings instead of being parsed again. The result is the same
 * arrays, in the same order.
 */
export function auditCompatibility({
  root,
  files,
  libraries = {},
  sourceOnly = true,
  workspacePrefixes = [],
  /** Called for every use of a registered module: imports, member reads, JSX props and spreads. */
  onUse,
  /** `(specifier, fromFile) => Map(exportName -> { specifier, name }) | null`: what a local file re-exports from registered modules. */
  resolveLocal,
  /** Stores each file's findings; ignored when `onUse` or `resolveLocal` is given, because those see every use and read other files. */
  cache,
}) {
  const environment =
    cache?.enabled && !onUse && !resolveLocal
      ? [
          createHash("sha256").update(auditorSource).digest("hex"),
          ts.version,
          stableJson(compatibility.modules),
          stableJson(libraries),
          stableJson(workspacePrefixes),
        ]
      : undefined;
  const violations = [],
    imports = [],
    dynamic = [],
    namespaces = new Map();
  const known = compatibility.modules;
  const issue = (file, line, message, suppliedContext) => {
    const path = relative(root, file),
      context = suppliedContext ?? readFileSync(file, "utf8").split("\n")[line - 1]?.trim() ?? "";
    violations.push({
      id: createHash("sha256").update([path, message, context].join("\n")).digest("hex"),
      file: path,
      line,
      message,
      context,
    });
  };
  for (const path of files) {
    const file = resolve(root, path);
    if (
      !/\.[cm]?[jt]sx?$/.test(file) ||
      !existsSync(file) ||
      (sourceOnly && file.split(/[\\/]/).includes("node_modules"))
    )
      continue;
    const text = readFileSync(file, "utf8");
    const counts = [violations.length, imports.length, dynamic.length];
    const key =
      environment && cacheKey("compatibility-audit", ...environment, relative(root, file), text);
    const stored = key && cache.get(key);
    if (stored) {
      const findings = JSON.parse(stored.toString("utf8"));
      violations.push(...findings.violations);
      imports.push(...findings.imports);
      dynamic.push(...findings.dynamic);
      continue;
    }
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const typeOnly = onUse && /\.[cm]?tsx?$/.test(file) ? typeOnlyReferences(source) : null;
    const bindings = new Map();
    namespaces.clear();
    const record = (specifier, names, line) => {
      const module = known[specifier];
      if (!module) {
        if (
          specifier.startsWith(".") ||
          specifier.startsWith("/") ||
          workspacePrefixes.some((prefix) => specifier.startsWith(prefix)) ||
          specifier === "react-native-roku" ||
          specifier.startsWith("react-native-roku/")
        )
          return;
        const packageName = specifier.startsWith("@")
          ? specifier.split("/").slice(0, 2).join("/")
          : specifier.split("/")[0];
        if (!libraries[specifier] && !libraries[packageName])
          issue(file, line, `Unreviewed library ${specifier}; add a versioned consumer contract`);
        const library = libraries[specifier] ?? libraries[packageName];
        if (library?.imports)
          for (const name of names)
            if (!library.imports.includes(name))
              issue(file, line, `Unreviewed library API ${specifier}.${name}`);
        imports.push({
          file: relative(root, file),
          line,
          module: specifier,
          names,
          kind: "library",
        });
        return;
      }
      imports.push({ file: relative(root, file), line, module: specifier, names, kind: "adapter" });
      for (const name of names)
        onUse?.({ kind: "import", module: specifier, name, line, file: relative(root, file) });
      for (const name of names) {
        if (name === "*") continue;
        const api = module.exports[name];
        if (!api) issue(file, line, `${specifier}.${name} has no registered Roku contract`);
        else if (["unsupported", "review-required"].includes(api.status))
          issue(
            file,
            line,
            `${specifier}.${name} is ${api.status}: ${api.limitations ?? module.limitations}`,
          );
      }
    };
    for (const node of source.statements) {
      if (
        !ts.isImportDeclaration(node) ||
        !ts.isStringLiteralLike(node.moduleSpecifier) ||
        node.importClause?.isTypeOnly
      )
        continue;
      const specifier = node.moduleSpecifier.text,
        clause = node.importClause,
        names = [];
      if (clause?.name && !typeOnly?.has(clause.name.text)) {
        names.push("default");
        bindings.set(clause.name.text, { specifier, name: "default" });
      }
      if (clause?.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          if (!typeOnly?.has(clause.namedBindings.name.text)) {
            names.push("*");
            namespaces.set(clause.namedBindings.name.text, specifier);
          }
        } else
          for (const item of clause.namedBindings.elements)
            if (!item.isTypeOnly && !typeOnly?.has(item.name.text)) {
              const name = item.propertyName?.text ?? item.name.text;
              names.push(name);
              bindings.set(item.name.text, { specifier, name });
            }
      }
      const named = clause?.namedBindings;
      if (
        onUse &&
        !names.length &&
        (clause?.name || (named && (!ts.isNamedImports(named) || named.elements.length)))
      )
        continue;
      // `import RN from "react-native"` reads like a namespace.
      if (clause?.name && names.includes("default") && specifier === "react-native")
        namespaces.set(clause.name.text, specifier);
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      // A local file that re-exports a registered module's API: its names stand for that API here.
      if (!known[specifier] && specifier.startsWith(".") && resolveLocal) {
        const exported = resolveLocal(specifier, file);
        if (exported && clause?.namedBindings && ts.isNamedImports(clause.namedBindings))
          for (const item of clause.namedBindings.elements) {
            const name = item.propertyName?.text ?? item.name.text,
              target = !item.isTypeOnly && !typeOnly?.has(item.name.text) && exported.get(name);
            if (!target) continue;
            bindings.set(item.name.text, target);
            onUse?.({
              kind: "import",
              module: target.specifier,
              name: target.name,
              line,
              file: relative(root, file),
              via: specifier,
            });
          }
        continue;
      }
      record(specifier, names, line);
    }
    const visit = (node) => {
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      if (
        ts.isExportDeclaration(node) &&
        !node.isTypeOnly &&
        node.moduleSpecifier &&
        ts.isStringLiteralLike(node.moduleSpecifier)
      ) {
        const names =
          node.exportClause && ts.isNamedExports(node.exportClause)
            ? node.exportClause.elements
                .filter((item) => !item.isTypeOnly)
                .map((item) => item.propertyName?.text ?? item.name.text)
            : ["*"];
        if (!onUse || names.length || node.exportClause.elements.length === 0)
          record(node.moduleSpecifier.text, names, line);
      }
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require"))
      ) {
        const value = node.arguments[0];
        if (value && ts.isStringLiteralLike(value)) {
          // An awaited import can bind a specific export just like a synchronous require.
          const parent = ts.isAwaitExpression(node.parent) ? node.parent.parent : node.parent;
          const names =
            ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)
              ? parent.name.elements.map((item) => {
                  const name = item.propertyName?.getText(source) ?? item.name.getText(source);
                  bindings.set(item.name.getText(source), { specifier: value.text, name });
                  return name;
                })
              : ["*"];
          if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name))
            namespaces.set(parent.name.text, value.text);
          record(value.text, names, line);
        } else dynamic.push({ file: relative(root, file), line, kind: "nonliteral-module" });
      }
      if (
        onUse &&
        ts.isPropertyAccessExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression)
      ) {
        // `RN.Animated.Color`: a member of an export reached through a namespace.
        const namespace = namespaces.get(node.expression.expression.text);
        if (namespace && known[namespace])
          onUse({
            kind: "member",
            module: namespace,
            name: node.expression.name.text,
            member: node.name.text,
            line,
            file: relative(root, file),
          });
      }
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
        const namespace = namespaces.get(node.expression.text);
        if (namespace) record(namespace, [node.name.text], line);
        const binding = bindings.get(node.expression.text),
          api = binding && known[binding.specifier]?.exports[binding.name];
        if (binding && known[binding.specifier])
          onUse?.({
            kind: "member",
            module: binding.specifier,
            name: binding.name,
            member: node.name.text,
            line,
            file: relative(root, file),
          });
        if (api?.members.length && !api.members.includes(node.name.text))
          issue(
            file,
            line,
            `${binding.specifier}.${binding.name}.${node.name.text} has no registered member contract`,
          );
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(source),
          binding = bindings.get(tag);
        const api = binding && known[binding.specifier]?.exports[binding.name];
        if (onUse) {
          // `<Animated.View>` and `<RN.View>`: the component is a member of a binding or namespace.
          const [head, ...path] = tag.split(".");
          const target = binding
            ? { module: binding.specifier, name: binding.name }
            : path.length && bindings.has(head)
              ? {
                  module: bindings.get(head).specifier,
                  name: bindings.get(head).name,
                  member: path.join("."),
                }
              : path.length && namespaces.has(head)
                ? {
                    module: namespaces.get(head),
                    name: path[0],
                    member: path.slice(1).join(".") || undefined,
                  }
                : undefined;
          if (target && known[target.module]) {
            const base = { ...target, line, file: relative(root, file) };
            onUse({ kind: "component", ...base });
            for (const attribute of node.attributes.properties)
              onUse(
                ts.isJsxSpreadAttribute(attribute)
                  ? { kind: "spread", ...base }
                  : { kind: "prop", ...base, prop: attribute.name.getText(source) },
              );
          }
        }
        if (api?.props.length)
          for (const attribute of node.attributes.properties) {
            if (ts.isJsxSpreadAttribute(attribute))
              dynamic.push({
                file: relative(root, file),
                line,
                kind: "spread-props",
                api: binding.name,
              });
            else if (
              !api.openProps &&
              !["key", "ref"].includes(attribute.name.text) &&
              !api.props.includes(attribute.name.text)
            )
              issue(
                file,
                line,
                `${binding.specifier}.${binding.name} prop ${attribute.name.text} has no registered contract`,
                attribute.getText(source).replace(/\s+/g, " "),
              );
          }
      }
      if (
        ts.isElementAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        (bindings.has(node.expression.text) || namespaces.has(node.expression.text))
      ) {
        const namespace = namespaces.get(node.expression.text);
        if (namespace && ts.isStringLiteralLike(node.argumentExpression))
          record(namespace, [node.argumentExpression.text], line);
        else dynamic.push({ file: relative(root, file), line, kind: "computed-api-access" });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (key)
      cache.put(
        key,
        JSON.stringify({
          violations: violations.slice(counts[0]),
          imports: imports.slice(counts[1]),
          dynamic: dynamic.slice(counts[2]),
        }),
      );
  }
  return {
    schema: "react-native-roku-import-audit/v1",
    status: violations.length ? "failed" : "passed",
    deviceQualified: false,
    imports,
    dynamic,
    violations,
    limitations: [
      "Literal import/member/JSX checks; computed access and spread props require behavioral contracts",
      "An exported type surface does not establish that every prop or method is implemented",
    ],
  };
}
