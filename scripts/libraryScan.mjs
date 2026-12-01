// Pure logic of the library compatibility scan: static inspection of a
// downloaded package, classification of one library's build, and the report.
// Nothing here runs a package's code: packages are read as text and parsed.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";

export const classes = Object.freeze([
  "builds-adapted",
  "builds-pure-js",
  "builds-degraded",
  "fails-resolution",
  "fails-other",
]);

export const classDescriptions = Object.freeze({
  "builds-adapted": "rnr has an adapter for the library; the app builds against it",
  "builds-pure-js": "builds from the library's own JavaScript, which needs no native code",
  "builds-degraded":
    "builds, but the library has Android or iOS code that cannot load on Roku; those calls fail or are stubbed",
  "fails-resolution":
    "does not build, or would throw on import: missing platform files, a Node built-in, or a native module or view at import",
  "fails-other":
    "does not build for another reason (syntax the bundler cannot read, install failure)",
});

export const fixes = Object.freeze({
  none: "none needed",
  "adapter-needed": "adapter needed",
  "covered-by-fallbacks": "covered by the platform-fallbacks branch",
  "graceful-stub": "a graceful stub is enough",
  "no-roku-equivalent": "no Roku equivalent; document an alternative",
  "build-support": "bundler support needed (resolution or syntax)",
  investigate: "investigate",
});

const nativeNamePatterns = [
  /NativeModules\s*\.\s*([A-Za-z_$][\w$]*)/g,
  /NativeModules\s*\[\s*["']([^"']+)["']\s*\]/g,
  /TurboModuleRegistry\s*\.\s*(?:getEnforcing|get)\s*(?:<[^>()]*>)?\s*\(\s*["']([^"']+)["']/g,
  /requireNativeModule\s*(?:<[^>()]*>)?\s*\(\s*["']([^"']+)["']/g,
  /requireOptionalNativeModule\s*(?:<[^>()]*>)?\s*\(\s*["']([^"']+)["']/g,
  /createHybridObject\s*(?:<[^>()]*>)?\s*\(\s*["']([^"']+)["']/g,
];
const nativeComponentPatterns = [
  /requireNativeComponent\s*(?:<[^>()]*>)?\s*\(\s*["']([^"']+)["']/g,
  /codegenNativeComponent\s*(?:<[^>()]*>)?\s*\(\s*["']([^"']+)["']/g,
  /requireNativeViewManager\s*(?:<[^>()]*>)?\s*\(\s*["']([^"']+)["']/g,
];
const nativeTrigger =
  /getEnforcing|requireNativeComponent|codegenNativeComponent|requireNativeModule|requireOptionalNativeModule|requireNativeViewManager|NativeModules|createHybridObject/;
const sourceFile = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const skippedDirectories = new Set([
  "node_modules",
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

function walk(root, visit, budget = { files: 4000 }) {
  const stack = [root];
  while (stack.length && budget.files > 0) {
    const directory = stack.pop();
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!skippedDirectories.has(entry.name)) stack.push(path);
      } else if (entry.isFile()) {
        budget.files -= 1;
        visit(path);
      }
    }
  }
}

/** Android or iOS code that React Native links at build time. */
export function packageHasNativeCode(packageRoot, manifest = readManifest(packageRoot)) {
  if (manifest?.codegenConfig) return true;
  if (
    existsSync(join(packageRoot, "android", "build.gradle")) ||
    existsSync(join(packageRoot, "android", "build.gradle.kts")) ||
    existsSync(join(packageRoot, "expo-module.config.json"))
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

function collect(patterns, text, into) {
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) into.add(match[1]);
  }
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
  walk(packageRoot, (path) => {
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
  for (const path of textFiles) {
    let size;
    try {
      size = statSync(path).size;
    } catch {
      continue;
    }
    if (size > 2_000_000) continue;
    const text = readFileSync(path, "utf8");
    if (!nativeTrigger.test(text)) continue;
    collect(nativeNamePatterns, text, nativeModules);
    collect(nativeComponentPatterns, text, nativeComponents);
  }
  const exportsField = JSON.stringify(manifest.exports ?? null);
  return {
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

const functionKinds = new Set([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.FunctionExpression,
  ts.SyntaxKind.ArrowFunction,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
  ts.SyntaxKind.Constructor,
]);
const strongKinds = new Set([
  "getEnforcing",
  "requireNativeComponent",
  "codegenNativeComponent",
  "requireNativeModule",
  "createHybridObject",
]);

function calleeName(expression) {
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

/**
 * Calls a module makes while it loads (outside any function body) that need a
 * native module or view: `TurboModuleRegistry.getEnforcing`, `requireNativeComponent`,
 * `requireNativeModule` and the like throw on Roku when the module is imported.
 * A call inside try, if, a conditional or && / || is reported as guarded.
 */
export function importTimeNativeCalls(text, fileName = "module.js") {
  if (!nativeTrigger.test(text)) return [];
  const kind = /\.(?:[cm]?ts)$/.test(fileName) ? ts.ScriptKind.TS : ts.ScriptKind.TSX;
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const found = [];
  const record = (node, type, argument, guarded) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    found.push({
      kind: type,
      name: argument && ts.isStringLiteralLike(argument) ? argument.text : null,
      line: line + 1,
      guarded,
      strong: strongKinds.has(type),
    });
  };
  const immediate = (node) => {
    let callee = node.expression;
    while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
    if (ts.isFunctionExpression(callee) || ts.isArrowFunction(callee)) return callee;
    // (function () {}).call(this) and .apply(this)
    if (
      ts.isPropertyAccessExpression(callee) &&
      ["call", "apply", "bind"].includes(callee.name.text)
    ) {
      let target = callee.expression;
      while (ts.isParenthesizedExpression(target)) target = target.expression;
      if (ts.isFunctionExpression(target) || ts.isArrowFunction(target)) return target;
    }
    return null;
  };
  const visit = (node, guarded) => {
    if (functionKinds.has(node.kind)) return;
    if (ts.isClassLike(node)) {
      for (const clause of node.heritageClauses ?? []) visit(clause, guarded);
      for (const member of node.members) {
        const isStatic = ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static;
        if (ts.isClassStaticBlockDeclaration(member)) visit(member.body, guarded);
        else if (isStatic && ts.isPropertyDeclaration(member) && member.initializer)
          visit(member.initializer, guarded);
      }
      return;
    }
    if (ts.isCallExpression(node)) {
      const body = immediate(node);
      if (body) {
        visit(body.body, guarded);
        for (const argument of node.arguments) visit(argument, guarded);
        return;
      }
      const callee = calleeName(node.expression);
      if (callee) {
        const first = node.arguments[0];
        if (callee.name === "getEnforcing" && /TurboModuleRegistry$/.test(callee.owner))
          record(node, "getEnforcing", first, guarded);
        else if (
          [
            "requireNativeComponent",
            "codegenNativeComponent",
            "requireNativeModule",
            "requireNativeViewManager",
          ].includes(callee.name)
        )
          record(node, callee.name, first, guarded);
        else if (callee.name === "createHybridObject" && /NitroModules$/.test(callee.owner))
          record(node, "createHybridObject", first, guarded);
        else if (
          /(^|\.)NativeModules\.[\w$]+$/.test(callee.owner) ||
          /NativeModules$/.test(callee.owner)
        )
          record(node, "nativeModuleCall", undefined, guarded);
      }
    }
    if (ts.isTryStatement(node)) {
      visit(node.tryBlock, true);
      if (node.catchClause) visit(node.catchClause, guarded);
      if (node.finallyBlock) visit(node.finallyBlock, guarded);
      return;
    }
    if (ts.isIfStatement(node)) {
      visit(node.expression, guarded);
      visit(node.thenStatement, true);
      if (node.elseStatement) visit(node.elseStatement, true);
      return;
    }
    if (ts.isConditionalExpression(node)) {
      visit(node.condition, guarded);
      visit(node.whenTrue, true);
      visit(node.whenFalse, true);
      return;
    }
    if (
      ts.isBinaryExpression(node) &&
      [
        ts.SyntaxKind.AmpersandAmpersandToken,
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
      ].includes(node.operatorToken.kind)
    ) {
      visit(node.left, guarded);
      visit(node.right, true);
      return;
    }
    ts.forEachChild(node, (child) => visit(child, guarded));
  };
  visit(source, false);
  return found;
}

/** Import-time findings across the bundled files of one package: [{file, ...call}]. */
export function inspectBundledFiles(files, read = (path) => readFileSync(path, "utf8")) {
  const found = [];
  for (const { path, display } of files) {
    if (!sourceFile.test(path)) continue;
    let text;
    try {
      text = read(path);
    } catch {
      continue;
    }
    if (text.length > 2_000_000) continue;
    for (const call of importTimeNativeCalls(text, path))
      found.push({ file: display ?? path, ...call });
  }
  return found;
}

const clip = (value, length) => (value.length > length ? value.slice(0, length - 1) + "…" : value);

/** Replace machine-specific paths so a result can be committed and compared. */
export function sanitize(text, roots = []) {
  let result = String(text ?? "");
  for (const root of roots.filter(Boolean))
    result = result
      .split(root)
      .join("<consumer>")
      .split(root.replace(/^\/private/, ""))
      .join("<consumer>");
  return result
    .replace(/\/(?:Users|home)\/[^/\s"')]+\/[^\s"')]*?(?=\/node_modules\/)/g, "<consumer>")
    .replace(/\/(?:Users|home)\/[^/\s"')]+/g, "<home>")
    .replace(/\x1b\[[0-9;]*m/g, "");
}

/** The failures a build reports, reduced to what classification needs. */
export function parseBuildErrors(error) {
  const entries = (error?.errors ?? []).map((item) => ({
    text: String(item.text ?? ""),
    file: item.file ?? null,
    line: item.line ?? null,
  }));
  const message = String(error?.message ?? "");
  if (!entries.length && message) entries.push({ text: message, file: null, line: null });
  const unresolved = [];
  for (const { text, file } of entries) {
    const match = text.match(/Could not resolve "([^"]+)"/);
    if (match) unresolved.push({ specifier: match[1], importer: file });
  }
  for (const { text } of entries) {
    const match = text.match(/Private React Native import needs an explicit Roku adapter: (\S+)/);
    if (match) unresolved.push({ specifier: match[1], importer: null, privateReactNative: true });
  }
  return { entries, unresolved };
}

const nodeBuiltins = new Set([
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "crypto",
  "dgram",
  "dns",
  "events",
  "fs",
  "http",
  "http2",
  "https",
  "net",
  "os",
  "path",
  "perf_hooks",
  "process",
  "querystring",
  "readline",
  "stream",
  "string_decoder",
  "tls",
  "tty",
  "url",
  "util",
  "vm",
  "worker_threads",
  "zlib",
]);
const isBuiltin = (specifier) =>
  specifier.startsWith("node:") || nodeBuiltins.has(specifier.split("/")[0]);

/**
 * Classify one library from what was observed. Order matters: a library with an
 * adapter is adapted; otherwise a failed build is a resolution failure or another
 * failure; a build that succeeds is judged by the native code it bundled.
 *
 * observation: {
 *   adapter: boolean,           the library's own import is an rnr adapter
 *   install: {ok, error},
 *   build: {ok, error, warnings, nativeLibraries},
 *   bundledPackage: boolean|null  whether the library's code reached the bundle
 *   importTime: [{kind, guarded, strong, file, name}]  third-party import-time calls
 *   inspection: inspectPackage() of the library
 * }
 */
export function classify(observation) {
  const {
    name,
    adapter,
    install,
    build,
    inspection,
    importTime = [],
    bundledPackage,
  } = observation;
  if (install && install.ok === false)
    return {
      class: "fails-other",
      reasonCode: "install-failed",
      reason: `install failed: ${clip(firstLine(install.error), 160)}`,
    };
  if (!build?.ok) {
    const { entries, unresolved } = parseBuildErrors(build?.error);
    if (build?.error?.timedOut)
      return {
        class: "fails-other",
        reasonCode: "timeout",
        reason: "the build did not finish in time",
      };
    const subpath = entries.find((item) =>
      /is part of .*, which the Roku build replaces/.test(item.text),
    );
    if (subpath) {
      const match = subpath.text.match(/^(\S+) .*is part of (\S+),/);
      return {
        class: "fails-resolution",
        reasonCode: "adapter-subpath",
        reason: `${match?.[1] ?? "a subpath"} is not covered by the ${match?.[2] ?? "adapter"} adapter`,
      };
    }
    const privateImport = unresolved.find((item) => item.privateReactNative);
    if (privateImport)
      return {
        class: "fails-resolution",
        reasonCode: "private-react-native",
        reason: `imports React Native internals (${privateImport.specifier})`,
      };
    const real = unresolved.filter((item) => !item.privateReactNative);
    if (real.length) {
      const builtins = real.filter((item) => isBuiltin(item.specifier));
      if (builtins.length === real.length)
        return {
          class: "fails-resolution",
          reasonCode: "node-builtin",
          reason: `bundled a Node entry that needs ${[...new Set(builtins.map((item) => item.specifier))].slice(0, 4).join(", ")}${inspection?.reactNativeEntry || inspection?.browserEntry ? " (the package has a react-native or browser entry the bundle does not take)" : ""}`,
        };
      const own =
        name &&
        real.find((item) => item.specifier === name || item.specifier.startsWith(`${name}/`));
      if (own)
        return {
          class: "fails-resolution",
          reasonCode: "package-entry",
          reason: `${own.specifier} has no entry the Roku build takes${inspection?.reactNativeEntry || inspection?.browserEntry ? " (it publishes a react-native or browser entry only)" : ""}`,
        };
      const relative = real.find((item) => item.specifier.startsWith("."));
      if (relative && inspection?.platformOnlyFiles?.length)
        return {
          class: "fails-resolution",
          reasonCode: "platform-files",
          reason: `only platform files exist for ${relative.specifier} (${inspection.platformOnlyFiles.slice(0, 2).join(", ")})`,
        };
      const first = real[0];
      return {
        class: "fails-resolution",
        reasonCode: first.specifier.startsWith(".") ? "unresolved-file" : "unresolved-module",
        reason: `cannot resolve ${first.specifier}${real.length > 1 ? ` (and ${real.length - 1} more)` : ""}`,
      };
    }
    const first = entries[0]?.text ?? build?.error?.message ?? "unknown error";
    const gap = entries
      .map((item) =>
        item.text.match(
          /No matching export in "[^"]*node_modules\/react-native-roku\/src\/[^"]+" for import "([^"]+)"/,
        ),
      )
      .find(Boolean);
    if (gap)
      return {
        class: "fails-other",
        reasonCode: "adapter-export-missing",
        reason: `an rnr adapter does not export ${gap[1]}`,
      };
    return {
      class: "fails-other",
      reasonCode: /Expected|Unexpected|syntax|Transforming|Invalid/.test(first)
        ? "syntax"
        : /No matching export/.test(first)
          ? "missing-export"
          : "build-error",
      reason: clip(firstLine(first), 200),
    };
  }
  if (adapter) return { class: "builds-adapted", reasonCode: "adapter", reason: "rnr adapter" };
  const strong = importTime.filter((item) => item.strong && !item.guarded);
  if (strong.length) {
    const first = strong[0];
    return {
      class: "fails-resolution",
      reasonCode: "native-at-import",
      reason: `${first.kind}${first.name ? `("${first.name}")` : ""} runs when the module loads${
        first.file ? ` (${first.file})` : ""
      }`,
    };
  }
  const nativeLibraries = build.nativeLibraries ?? [];
  if (nativeLibraries.length || importTime.some((item) => !item.guarded))
    return {
      class: "builds-degraded",
      reasonCode: "native-code-bundled",
      reason: `bundles Android/iOS code (${(nativeLibraries.map((item) => item.name).join(", ") || "native calls at import").slice(0, 120)}); calls into it fail on Roku`,
    };
  if (bundledPackage === false)
    return {
      class: "builds-pure-js",
      reasonCode: "not-bundled",
      reason:
        "builds, but the bundle did not include the library (tree-shaken), so it was not exercised",
    };
  const adapters = (build.adaptersUsed ?? []).filter((name) => name !== "react-native");
  return {
    class: "builds-pure-js",
    reasonCode: "pure-js",
    reason: `no native code in the bundle${adapters.length ? `; relies on rnr adapters for ${adapters.join(", ")}` : ""}`,
  };
}

const firstLine = (value) =>
  String(value ?? "")
    .split("\n")
    .find((line) => line.trim()) ?? "";

/**
 * Suggest what would make the library work. `outlook` is the curated judgment
 * recorded with the library (what Roku can offer for it): "adapter", "stub" or
 * "none". Without one the suggestion follows the failure.
 */
export function suggestFix(result, outlook) {
  const state = result.class;
  if (state === "builds-adapted" || state === "builds-pure-js") return { fix: "none", note: "" };
  const alternative = outlook?.alternative ? ` ${outlook.alternative}` : "";
  if (outlook?.roku === "none")
    return { fix: "no-roku-equivalent", note: alternative.trim() || "Roku has no equivalent." };
  if (outlook?.roku === "adapter")
    return {
      fix: "adapter-needed",
      note: alternative.trim() || "Roku has a platform feature; write an adapter.",
    };
  if (result.reasonCode === "adapter-export-missing")
    return { fix: "adapter-needed", note: `${result.reason}; add it to the adapter.` };
  if (result.reasonCode === "package-entry")
    return {
      fix: "build-support",
      note: "Resolve the react-native or browser condition, or add a Roku module map.",
    };
  if (state === "builds-degraded")
    return {
      fix: "graceful-stub",
      note:
        alternative.trim() || "Its warning names the native part; a stub keeps the app running.",
    };
  if (state === "fails-resolution") {
    if (["node-builtin", "private-react-native", "adapter-subpath"].includes(result.reasonCode))
      return {
        fix: "build-support",
        note:
          result.reasonCode === "node-builtin"
            ? "Take the react-native or browser entry, or stub the Node built-in."
            : result.reasonCode === "adapter-subpath"
              ? "Extend the adapter to the subpath."
              : "Add an adapter for the React Native internal it imports.",
      };
    if (result.reasonCode === "unresolved-module" || result.reasonCode === "unresolved-file")
      return {
        fix: "investigate",
        note: `A module or file the library needs does not resolve: a native library without Roku code (the fallbacks branch may cover it) or a dependency the app must provide.${alternative}`,
      };
    return {
      fix: "covered-by-fallbacks",
      note: `${result.reasonCode === "platform-files" ? "A .android/.ios-only file" : "A native module at import"} is what the fallbacks branch targets; re-scan after it merges.${alternative}`,
    };
  }
  return {
    fix: result.reasonCode === "syntax" ? "build-support" : "investigate",
    note:
      result.reasonCode === "syntax"
        ? "The package ships source the bundler cannot read (Flow or JSX in .js); it needs a transform."
        : "Read the error.",
  };
}

const percent = (part, whole) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : "0.0%");
const compact = (value) =>
  value == null
    ? ""
    : value >= 1e9
      ? `${(value / 1e9).toFixed(1)}B`
      : value >= 1e6
        ? `${(value / 1e6).toFixed(1)}M`
        : `${Math.round(value / 1e3)}k`;
const cell = (value) =>
  String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, " ");

/** Counts by class, with the share of libraries and of monthly downloads. */
export function summarize(results) {
  const counts = Object.fromEntries(classes.map((name) => [name, 0]));
  const downloads = Object.fromEntries(classes.map((name) => [name, 0]));
  const tvWeighted = Object.fromEntries(classes.map((name) => [name, 0]));
  const reasons = {};
  const fixesCount = {};
  for (const result of results) {
    counts[result.class] += 1;
    downloads[result.class] += result.downloads ?? 0;
    tvWeighted[result.class] += 1 + (result.tv ?? 0);
    reasons[result.reasonCode] = (reasons[result.reasonCode] ?? 0) + 1;
    fixesCount[result.fix] = (fixesCount[result.fix] ?? 0) + 1;
  }
  const total = results.length;
  const builds = counts["builds-adapted"] + counts["builds-pure-js"] + counts["builds-degraded"];
  const works = counts["builds-adapted"] + counts["builds-pure-js"];
  return {
    total,
    counts,
    downloads,
    tvWeighted,
    reasons,
    fixes: fixesCount,
    buildRate: total ? builds / total : 0,
    cleanRate: total ? works / total : 0,
  };
}

/** The `limit` most downloaded libraries that do not work cleanly, with their fix. */
export function topBlockers(results, limit = 15) {
  return results
    .filter((item) => item.class !== "builds-adapted" && item.class !== "builds-pure-js")
    .sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Libraries whose class changed between two result sets, by name. */
export function compareResults(before, after) {
  const index = new Map(before.map((item) => [item.name, item]));
  const present = new Set(after.map((item) => item.name));
  const changes = [];
  const unchanged = [];
  for (const item of after) {
    const prior = index.get(item.name);
    if (!prior) continue;
    if (prior.class !== item.class || prior.reasonCode !== item.reasonCode)
      changes.push({ name: item.name, downloads: item.downloads, from: prior, to: item });
    else unchanged.push(item.name);
  }
  changes.sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0));
  return {
    changes,
    unchanged: unchanged.length,
    before: summarize(before.filter((item) => present.has(item.name))),
    after: summarize(after.filter((item) => index.has(item.name))),
  };
}

function summaryTable(summary) {
  const lines = [
    "| Class | Libraries | Share | Monthly downloads | Meaning |",
    "| --- | ---: | ---: | ---: | --- |",
  ];
  const downloadTotal = Object.values(summary.downloads).reduce((a, b) => a + b, 0);
  for (const name of classes)
    lines.push(
      `| \`${name}\` | ${summary.counts[name]} | ${percent(summary.counts[name], summary.total)} | ${compact(summary.downloads[name])} (${percent(summary.downloads[name], downloadTotal)}) | ${classDescriptions[name]} |`,
    );
  return lines;
}

/** The same counts for the libraries TV and media apps use (tv 1 or 2). */
function tvLines(results) {
  const tv = results.filter((item) => (item.tv ?? 0) >= 1);
  if (!tv.length || tv.length === results.length) return [];
  const summary = summarize(tv);
  return [
    `Libraries TV and media apps use most (tv 1 or 2, ${tv.length} of them): ${classes
      .map((name) => `${summary.counts[name]} \`${name}\``)
      .join(", ")}.`,
    "",
  ];
}

/** The comparison between two scans as Markdown lines. */
export function comparisonLines(comparison, { beforeLabel, afterLabel }) {
  const lines = [
    `## Before and after`,
    "",
    `Before: ${beforeLabel}. After: ${afterLabel}. Same ${comparison.before.total} libraries.`,
    "",
    "| Class | Before | After | Change |",
    "| --- | ---: | ---: | ---: |",
  ];
  for (const name of classes) {
    const delta = comparison.after.counts[name] - comparison.before.counts[name];
    lines.push(
      `| \`${name}\` | ${comparison.before.counts[name]} | ${comparison.after.counts[name]} | ${delta > 0 ? "+" : ""}${delta} |`,
    );
  }
  lines.push(
    "",
    `Builds cleanly or with warnings: ${percent(comparison.before.buildRate * comparison.before.total, comparison.before.total)} before, ${percent(comparison.after.buildRate * comparison.after.total, comparison.after.total)} after.`,
    "",
  );
  if (!comparison.changes.length) lines.push("No library changed class or reason.", "");
  else {
    lines.push(
      `${comparison.changes.length} libraries changed (${comparison.unchanged} did not):`,
      "",
      "| Library | Downloads | Before | After |",
      "| --- | ---: | --- | --- |",
    );
    for (const change of comparison.changes)
      lines.push(
        `| ${cell(change.name)} | ${compact(change.downloads)} | \`${change.from.class}\` ${cell(change.from.reasonCode)} | \`${change.to.class}\` ${cell(change.to.reasonCode)} |`,
      );
    lines.push("");
  }
  return lines;
}

/** The readable report for a result set, as Markdown. */
export function renderReport({ meta, results, comparison, comparisonLabels }) {
  const summary = summarize(results);
  const lines = [
    "# Library compatibility scan",
    "",
    "Generated by `pnpm scan:libraries`; do not edit by hand. The scan builds a tiny consumer app",
    "that imports each library the way its README shows, with react-native-roku's normal",
    "pipeline. It judges the library's JavaScript at build time and by static inspection; it does",
    "not run the library, and nothing here has run on a Roku. A library that builds can still fail",
    "when it calls a native module.",
    "",
    "## Run",
    "",
    `- react-native-roku ${meta.rnr?.version ?? "?"}${meta.rnr?.commit ? ` at ${String(meta.rnr.commit).slice(0, 9)}` : ""}${meta.rnr?.source ? ` (${meta.rnr.source})` : ""}`,
    `- Archive SHA-256 ${meta.rnr?.archiveSha256 ?? "unknown"}`,
    `- Scanned ${meta.scannedAt ?? "?"} with Node ${meta.node ?? "?"}; stage \`${meta.stage ?? "frontend"}\` (${meta.bundler ?? "esbuild"} bundler)`,
    `- ${summary.total} of ${meta.libraryCount ?? summary.total} libraries; library list from ${meta.librarySource?.name ?? "?"}, ${meta.librarySource?.date ?? "?"}`,
    `- Duration ${meta.durationSeconds != null ? `${Math.floor(meta.durationSeconds / 60)} min ${Math.round(meta.durationSeconds % 60)} s` : "?"}`,
    ...(meta.complete === false ? ["- Incomplete: some libraries were not scanned."] : []),
    "",
    "## Summary",
    "",
    ...summaryTable(summary),
    "",
    `${summary.counts["builds-adapted"] + summary.counts["builds-pure-js"]} of ${summary.total} libraries (${percent(summary.counts["builds-adapted"] + summary.counts["builds-pure-js"], summary.total)}) build with nothing to fix; ${summary.counts["builds-degraded"]} more build with native parts that cannot load.`,
    "",
    ...tvLines(results),
    "### Why the others fail",
    "",
    "| Reason | Libraries |",
    "| --- | ---: |",
    ...Object.entries(summary.reasons)
      .filter(([code]) => !["adapter", "pure-js"].includes(code))
      .sort((a, b) => b[1] - a[1])
      .map(([code, count]) => `| \`${code}\` | ${count} |`),
    "",
    "### Suggested fixes",
    "",
    "| Fix | Libraries |",
    "| --- | ---: |",
    ...Object.entries(summary.fixes)
      .filter(([fix]) => fix !== "none")
      .sort((a, b) => b[1] - a[1])
      .map(([fix, count]) => `| ${fixes[fix] ?? fix} | ${count} |`),
    "",
  ];
  if (comparison) lines.push(...comparisonLines(comparison, comparisonLabels));
  const blockers = topBlockers(results, 15);
  if (blockers.length) {
    lines.push(
      "## Top blockers by popularity",
      "",
      "| # | Library | Monthly downloads | Class | Why | Suggested fix |",
      "| ---: | --- | ---: | --- | --- | --- |",
    );
    blockers.forEach((item, index) =>
      lines.push(
        `| ${index + 1} | ${cell(item.name)} | ${compact(item.downloads)} | \`${item.class}\` | ${cell(item.reason)} | ${cell(fixes[item.fix] ?? item.fix)}${item.fixNote ? `: ${cell(item.fixNote)}` : ""} |`,
      ),
    );
    lines.push("");
  }
  lines.push("## All libraries", "");
  const byCategory = new Map();
  for (const item of results) {
    if (!byCategory.has(item.category)) byCategory.set(item.category, []);
    byCategory.get(item.category).push(item);
  }
  for (const [category, items] of byCategory) {
    lines.push(
      `### ${category}`,
      "",
      "| Library | Downloads | Class | Why | Suggested fix |",
      "| --- | ---: | --- | --- | --- |",
    );
    for (const item of items.sort(
      (a, b) => (b.downloads ?? 0) - (a.downloads ?? 0) || a.name.localeCompare(b.name),
    ))
      lines.push(
        `| ${cell(item.name)}${item.version ? ` ${cell(item.version)}` : ""} | ${compact(item.downloads)} | \`${item.class}\` | ${cell(item.reason)} | ${cell(fixes[item.fix] ?? item.fix)}${item.fixNote && item.fix !== "none" ? `: ${cell(item.fixNote)}` : ""} |`,
      );
    lines.push("");
  }
  lines.push(
    "## How to read this",
    "",
    "- `builds-adapted` and `builds-pure-js` are the clean outcomes. Neither is a device result.",
    "- `fails-resolution` includes a library that builds but would throw as soon as it is imported,",
    "  because a top-level call needs a native module or view (found by parsing the bundled files).",
    "  A call inside try, if or a conditional is not counted.",
    "- The suggested fix comes from the failure and from a curated note kept with each library in",
    "  `libraries.json` (`roku`: what Roku can offer). Re-scan after the fallbacks and graceful",
    "  degradation branches merge: `pnpm scan:libraries --compare=compatibility/library-scan/results.json`.",
    "",
  );
  return lines.join("\n");
}
