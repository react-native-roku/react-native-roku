// The CLI and compatibility scan inspect package source without loading it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "@typescript/typescript6";

export const nativeTrigger =
  /TurboModuleRegistry|requireNativeComponent|codegenNativeComponent|requireNativeModule|requireOptionalNativeModule|requireNativeView|NativeModules|createHybridObject/;
export const sourceFile = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const skippedDirectories = new Set([
  "node_modules",
  ".local",
  ".roku",
  "coverage",
  "android",
  "ios",
  "macos",
  "windows",
  "cpp",
  "harmony",
  "example",
  "examples",
  "docs",
  "__tests__",
  "__mocks__",
  "test",
  "tests",
  ".git",
]);
const platformSuffix = /^(.*)\.(ios|android|native|web)\.([cm]?[jt]sx?)$/;
// The Roku build tries .roku, then .tv, then the plain file; .web and .native are not tried.
const portableSuffixes = ["", ".roku", ".tv"];

function walk(root, visit) {
  let remaining = 4000,
    incomplete = false;
  const stack = [root];
  while (stack.length) {
    const directory = stack.pop();
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      incomplete = true;
      continue;
    }
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!skippedDirectories.has(entry.name)) stack.push(path);
      } else if (entry.isFile()) {
        if (remaining-- === 0) return true;
        visit(path);
      }
    }
  }
  return incomplete;
}

/** Android or iOS code that React Native links at build time. */
export function packageHasNativeCode(packageRoot, manifest = readManifest(packageRoot)) {
  return (
    existsSync(join(packageRoot, "expo-module.config.json")) ||
    hasNativeCode(packageRoot, manifest ?? {})
  );
}

export function hasNativeCode(packageRoot, manifest = readManifest(packageRoot)) {
  if (!manifest) return false;
  if (manifest.codegenConfig) return true;
  if (
    existsSync(join(packageRoot, "android", "build.gradle")) ||
    existsSync(join(packageRoot, "android", "build.gradle.kts"))
  )
    return true;
  try {
    return readdirSync(packageRoot).some((entry) => entry.endsWith(".podspec"));
  } catch {
    return false;
  }
}

function readManifest(packageRoot) {
  try {
    return JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
  } catch {
    return null;
  }
}

// Include deferred calls as well as calls made at import time. Skip comments,
// strings and type declarations. Dynamic names still need a manual check.
function collect(text, path, modules, views) {
  const kind = /\.[cm]?ts$/.test(path) ? ts.ScriptKind.TS : ts.ScriptKind.TSX;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
  let dynamic = false;
  function record(names, argument) {
    if (argument && ts.isStringLiteralLike(argument)) names.add(argument.text);
    else dynamic = true;
  }
  function visit(node) {
    if (ts.isTypeNode(node)) return;
    if (ts.isCallExpression(node)) {
      const call = calleeName(node.expression);
      if (call) {
        const { name, owner } = call;
        if (
          (/TurboModuleRegistry$/.test(owner) && ["get", "getEnforcing"].includes(name)) ||
          ["requireNativeModule", "requireOptionalNativeModule", "createHybridObject"].includes(
            name,
          )
        )
          record(modules, node.arguments[0]);
        if (
          [
            "requireNativeComponent",
            "codegenNativeComponent",
            "requireNativeViewManager",
            "requireNativeView",
          ].includes(name)
        )
          record(views, node.arguments[0]);
      }
    } else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      if (calleeName(node.expression)?.name === "NativeModules") {
        if (ts.isPropertyAccessExpression(node)) modules.add(node.name.text);
        else record(modules, node.argumentExpression);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return dynamic;
}

/**
 * Static facts about an installed package, read from its files as text:
 * platform-only source files, native code, native module and view names, and
 * whether it publishes a React Native entry that a bundler without the
 * `react-native` field or condition will not take.
 */
export function inspectPackage(packageRoot) {
  const manifest = readManifest(packageRoot) ?? {};
  const files = new Set();
  const platformFiles = [];
  const nativeModules = new Set();
  const nativeComponents = new Set();
  const textFiles = [];
  let incomplete = walk(packageRoot, (path) => {
    const name = relative(packageRoot, path).split(sep).join("/");
    files.add(name);
    if (!sourceFile.test(name) || name.endsWith(".d.ts") || /\.(?:test|spec)\./.test(name)) return;
    if (platformSuffix.test(name)) platformFiles.push(name);
    textFiles.push(path);
  });
  // A platform file is "only" when no portable sibling of the same stem exists:
  // the Roku build looks for .roku, .tv, then the plain file.
  const platformOnly = [];
  for (const name of platformFiles) {
    const stem = name.replace(platformSuffix, "$1");
    const sibling = portableSuffixes.some(
      (suffix) =>
        files.has(stem + suffix) ||
        ["js", "jsx", "ts", "tsx", "mjs", "cjs"].some((ext) =>
          files.has(`${stem}${suffix}.${ext}`),
        ),
    );
    const index = ["js", "jsx", "ts", "tsx", "mjs", "cjs"].some((ext) =>
      files.has(`${stem}/index.${ext}`),
    );
    if (!sibling && !index) platformOnly.push(name);
  }
  let dynamic = false;
  for (const path of textFiles) {
    let text;
    try {
      if (statSync(path).size > 2_000_000) {
        incomplete = true;
        continue;
      }
      text = readFileSync(path, "utf8");
    } catch {
      incomplete = true;
      continue;
    }
    if (nativeTrigger.test(text) && collect(text, path, nativeModules, nativeComponents))
      dynamic = true;
  }
  const exportsField = JSON.stringify(manifest.exports ?? null);
  return {
    incomplete,
    dynamic,
    version: manifest.version ?? null,
    hasNativeCode: packageHasNativeCode(packageRoot, manifest),
    platformFiles: platformFiles.sort(),
    platformOnlyFiles: platformOnly.sort(),
    nativeModules: [...nativeModules].sort(),
    nativeComponents: [...nativeComponents].sort(),
    reactNativeEntry:
      typeof manifest["react-native"] === "string" ||
      /"react-native"\s*:/.test(exportsField) ||
      Boolean(manifest.codegenConfig),
    browserEntry: typeof manifest.browser === "string" || /"browser"\s*:/.test(exportsField),
    peerDependencies: Object.keys(manifest.peerDependencies ?? {}).sort(),
  };
}

export function calleeName(expression) {
  let node = expression;
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  // Babel's `(0, _module.name)(...)`.
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.CommaToken)
    return calleeName(node.right);
  if (ts.isIdentifier(node)) return { name: node.text, owner: "" };
  if (ts.isPropertyAccessExpression(node))
    return { name: node.name.text, owner: node.expression.getText().replace(/\s+/g, "") };
  return null;
}
