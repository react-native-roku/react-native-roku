import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import ts from "@typescript/typescript6";

const optionalBuiltins = /^(?:WeakRef|FinalizationRegistry)$/;
const { SyntaxKind } = ts;

function unwrap(node) {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}

function builtinName(node) {
  node = unwrap(node);
  if (ts.isIdentifier(node) && optionalBuiltins.test(node.text)) return node.text;
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return;
  const owner = unwrap(node.expression);
  if (!ts.isIdentifier(owner) || !["globalThis", "global", "window", "self"].includes(owner.text))
    return;
  const name = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
  if (
    (ts.isPropertyAccessExpression(node) || ts.isStringLiteral(name)) &&
    optionalBuiltins.test(name.text)
  )
    return name.text;
}

function checksPresence(condition, name, taken) {
  condition = unwrap(condition);
  if (ts.isPrefixUnaryExpression(condition) && condition.operator === SyntaxKind.ExclamationToken)
    return checksPresence(condition.operand, name, !taken);
  if (!ts.isBinaryExpression(condition)) return false;
  const operator = condition.operatorToken.kind;
  if (operator === SyntaxKind.AmpersandAmpersandToken || operator === SyntaxKind.BarBarToken) {
    const left = checksPresence(condition.left, name, taken);
    const right = checksPresence(condition.right, name, taken);
    return (operator === SyntaxKind.AmpersandAmpersandToken) === taken
      ? left || right
      : left && right;
  }
  const equal =
    operator === SyntaxKind.EqualsEqualsEqualsToken || operator === SyntaxKind.EqualsEqualsToken;
  const unequal =
    operator === SyntaxKind.ExclamationEqualsEqualsToken ||
    operator === SyntaxKind.ExclamationEqualsToken;
  if (!equal && !unequal) return false;
  let left = unwrap(condition.left),
    right = unwrap(condition.right);
  if (ts.isStringLiteral(left)) [left, right] = [right, left];
  return (
    ts.isTypeOfExpression(left) &&
    builtinName(left.expression) === name &&
    ts.isStringLiteral(right) &&
    (right.text === "function" ? taken === equal : right.text === "undefined" && taken === unequal)
  );
}

function exits(statement) {
  if (ts.isBlock(statement)) return statement.statements.some(exits);
  return ts.isReturnStatement(statement) || ts.isThrowStatement(statement);
}

function guarded(node, name) {
  for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (ts.isParenthesizedExpression(parent)) continue;
    if (ts.isTypeOfExpression(parent) && builtinName(parent.expression) === name) return true;
    if (ts.isIfStatement(parent) || ts.isConditionalExpression(parent)) {
      const condition = ts.isIfStatement(parent) ? parent.expression : parent.condition;
      const onTrue = ts.isIfStatement(parent) ? parent.thenStatement : parent.whenTrue;
      const onFalse = ts.isIfStatement(parent) ? parent.elseStatement : parent.whenFalse;
      if (child === onTrue && checksPresence(condition, name, true)) return true;
      if (child === onFalse && checksPresence(condition, name, false)) return true;
    }
    if (ts.isBinaryExpression(parent) && child === parent.right) {
      const operator = parent.operatorToken.kind;
      if (
        operator === SyntaxKind.AmpersandAmpersandToken &&
        checksPresence(parent.left, name, true)
      )
        return true;
      if (operator === SyntaxKind.BarBarToken && checksPresence(parent.left, name, false))
        return true;
    }
    if (ts.isBlock(parent) || ts.isSourceFile(parent)) {
      for (const statement of parent.statements) {
        if (statement === child) break;
        if (!ts.isIfStatement(statement)) continue;
        if (exits(statement.thenStatement) && checksPresence(statement.expression, name, false))
          return true;
        if (
          statement.elseStatement &&
          exits(statement.elseStatement) &&
          checksPresence(statement.expression, name, true)
        )
          return true;
      }
    }
  }
  return false;
}

function unguardedReads(path, text) {
  if (!/WeakRef|FinalizationRegistry/.test(text)) return [];
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const violations = [];
  function visit(node) {
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    if (
      ts.isIdentifier(node) &&
      ts.isPropertyAccessExpression(node.parent) &&
      node.parent.name === node
    )
      return;
    const name = builtinName(node);
    if (name && !ts.isParenthesizedExpression(node) && !guarded(node, name)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      violations.push(`${path}:${line + 1}: check typeof before using ${name}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return violations;
}

test("optional weak builtins are checked before production code reads them", () => {
  const root = new URL("../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file.name))
    .filter((file) => !/\.(?:d|test|spec)\.[cm]?[jt]sx?$/.test(file.name))
    .map((file) => join(file.parentPath, file.name));
  assert.deepEqual(
    files.flatMap((path) => unguardedReads(path, readFileSync(path, "utf8"))),
    [],
  );
});

test("weak builtin checks cover the branch that uses the constructor", () => {
  for (const code of [
    'if (typeof WeakRef === "function") new WeakRef(target);',
    'typeof globalThis.WeakRef !== "undefined" && new globalThis["WeakRef"](target);',
    'function make() { if ("undefined" === typeof FinalizationRegistry) return; return new FinalizationRegistry(cleanup); }',
    "type Ref = WeakRef<object>; // new WeakRef(target)",
  ])
    assert.deepEqual(unguardedReads("example.ts", code), [], code);
  for (const code of [
    "new WeakRef(target);",
    "const Constructor = globalThis.FinalizationRegistry;",
    'if (typeof WeakRef === "function") noop(); new WeakRef(target);',
    'if (typeof WeakRef === "undefined") new WeakRef(target);',
    'if (typeof WeakRef === "function") new FinalizationRegistry(cleanup);',
    "new WeakRef(target); typeof WeakRef;",
    "typeof consume(WeakRef);",
  ])
    assert.equal(unguardedReads("example.ts", code).length, 1, code);
});
