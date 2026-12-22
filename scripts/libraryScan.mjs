// Pure logic of the library compatibility scan: static inspection of a
// downloaded package, classification of one library's build, and the report.
// Nothing here runs a package's code: packages are read as text and parsed.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "@typescript/typescript6";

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
    "builds with platform-specific code, with bounded Roku support or runtime fallbacks",
  "fails-resolution":
    "does not build, or would throw on import: missing platform files, a Node built-in, or a native module or view at import",
  "fails-other":
    "does not build for another reason (syntax the bundler cannot read, install failure)",
});

export const fixes = Object.freeze({
  none: "none needed",
  "bounded-adapter": "bounded Roku adapter",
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

/**
 * What the scanned react-native-roku does with a native module or view that a library asks
 * for while it loads. Older versions returned a generic warning stub for a
 * missing required module. Reviewed shims alone do not count as a general fallback.
 * `read(path)` returns a file of the packed runtime as text, or null. The answer comes from the
 * runtime's own files, so an older archive without the fallbacks is still scanned as it behaves.
 */
export function detectFallbacks(read) {
  const modules = read("src/react-native/nativeModules.ts") ?? "";
  let registry = {};
  try {
    registry = JSON.parse(read("compatibility/registry.json") ?? "{}").modules ?? {};
  } catch {}
  // The adapter's own source file, from the registry when it names one.
  const adapterSource = (name, fallback) => read(registry[name]?.source ?? fallback) ?? "";
  const expoAdapter = adapterSource("expo-modules-core", "src/services/expoModulesCore.ts");
  const expoModules = read("src/services/expoNativeModules.ts") ?? "";
  const nitroAdapter = registry["react-native-nitro-modules"]
    ? adapterSource("react-native-nitro-modules", "")
    : "";
  return {
    nativeModule:
      /nativeModuleStub\s*\(/.test(modules) &&
      read("src/react-native/nativeModuleStubs.ts") != null,
    nativeComponent:
      /requireNativeComponent[\s\S]{0,400}unknownNativeComponent/.test(modules) &&
      read("src/react-native/nativeComponentFallback.ts") != null,
    // Expo: the adapter exports requireNativeModule over a table that ends in a stub.
    expoNativeModule:
      /export function requireNativeModule\b/.test(expoAdapter) &&
      /\bstubModule\s*\(/.test(expoModules) &&
      /\brequireModule\b/.test(expoAdapter),
    // Nitro: an adapter that exports createHybridObject and answers an unknown name with a stub.
    nitroHybridObject:
      /createHybridObject/.test(nitroAdapter) &&
      /\b(?:stub|degraded|warnOnce)\w*\s*\(/.test(nitroAdapter),
  };
}

/** The import-time call kinds that the detected fallbacks answer without throwing. */
export function stubbedKinds(fallbacks) {
  return new Set([
    ...(fallbacks?.nativeModule ? ["getEnforcing"] : []),
    ...(fallbacks?.nativeComponent ? ["requireNativeComponent", "codegenNativeComponent"] : []),
    ...(fallbacks?.expoNativeModule ? ["requireNativeModule"] : []),
    ...(fallbacks?.nitroHybridObject ? ["createHybridObject"] : []),
  ]);
}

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
 *   fallbacks: detectFallbacks() of the scanned runtime: import-time calls it stubs do not fail
 * }
 */
export function classify(observation) {
  const {
    name,
    adapter,
    install,
    build,
    inspection,
    importTime: lookups = [],
    bundledPackage,
    fallbacks,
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
  // A real factory is registered before imports. Keep unmatched names and
  // dynamic lookups in the normal fallback analysis.
  const registrations = Object.values(build.registrations ?? {});
  const modules = new Set(registrations.flatMap((item) => item.modules));
  const views = new Set(registrations.flatMap((item) => item.views));
  const importTime = lookups.filter((item) => {
    if (!item.name) return true;
    if (item.kind === "getEnforcing") return !modules.has(item.name);
    if (item.kind === "requireNativeComponent" || item.kind === "codegenNativeComponent")
      return !views.has(item.name);
    return true;
  });
  const covered = stubbedKinds(fallbacks);
  const unguardedStrong = importTime.filter((item) => item.strong && !item.guarded);
  const strong = unguardedStrong.filter((item) => !covered.has(item.kind));
  const stubbed = unguardedStrong.filter((item) => covered.has(item.kind));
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
  const partial = observation.nativeLibrarySupport;
  if (
    partial &&
    (stubbed.length || nativeLibraries.length || importTime.some((item) => !item.guarded))
  ) {
    return {
      class: "builds-degraded",
      reasonCode: "native-partially-adapted",
      reason: partial.supported,
      limitations: partial.limitations,
    };
  }
  if (stubbed.length) {
    const first = stubbed[0];
    return {
      class: "builds-degraded",
      reasonCode: "native-stubbed-at-import",
      reason: `${first.kind}${first.name ? `("${first.name}")` : ""} runs when the module loads${
        first.file ? ` (${first.file})` : ""
      }; the runtime stubs it, so the library loads and its native part does nothing`,
    };
  }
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
  if (name && Object.hasOwn(build.registrations ?? {}, name))
    return {
      class: "builds-adapted",
      reasonCode: "native-registration",
      reason: "installed JavaScript with Roku native registration",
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
  if (result.reasonCode === "native-partially-adapted")
    return { fix: "bounded-adapter", note: result.limitations };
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

export const renderStatuses = Object.freeze(["ok", "throws", "timeout", "skipped"]);

/**
 * How likely a TV app is to use a library, from the `tv` tier in libraries.json (2: most TV and
 * media apps, 1: common in them, 0: general). An entry may set its own `weight`.
 */
export const tvWeights = Object.freeze({ 2: 3, 1: 2, 0: 1 });
export const libraryWeight = (entry) =>
  Number.isFinite(entry?.weight) ? entry.weight : (tvWeights[entry?.tv ?? 0] ?? 1);

export const outcomeNames = Object.freeze(["works", "stub-ok", "partial", "fails"]);
export const outcomeDescriptions = Object.freeze({
  works: "builds from JavaScript or an adapter, and the app renders on the host runtime",
  "stub-ok": "phone-only library: builds, renders, and its native part is a graceful stub",
  partial:
    "builds and renders, but the library's own native part is a stub that does nothing on Roku",
  fails: "does not build, or the app throws or hangs on the host runtime",
});
const outcomeCredit = Object.freeze({ works: 1, "stub-ok": 1, partial: 0.5, fails: 0 });

/**
 * One library's outcome for the headline. A build failure, or a render that throws or hangs, is
 * a failure. A library that builds and renders cleanly works. A degraded build that renders is
 * a success when the library is phone-only (a camera or haptics library has nothing to do on a
 * TV, and a stub that keeps the app running is the right answer) and a partial otherwise. A
 * result without a render (an older scan, or `--no-render`) is judged by its build class alone
 * and counted as unverified.
 */
export function outcomeOf(record) {
  const built = ["builds-adapted", "builds-pure-js", "builds-degraded"].includes(record.class);
  const status = record.render?.status;
  const verified = status === "ok";
  if (!built || status === "throws" || status === "timeout")
    return { outcome: "fails", credit: 0, verified: true };
  const clean = record.class !== "builds-degraded";
  const outcome = clean ? "works" : record.phoneOnly ? "stub-ok" : "partial";
  return { outcome, credit: outcomeCredit[outcome], verified };
}

/**
 * The headline: a weighted score and plain counts. The score is the sum of each library's weight
 * times its credit (works and stub-ok 1, partial 0.5, fails 0) over the sum of weights, so a
 * library TV apps use counts for more than a niche one.
 */
export function headline(results) {
  const counts = Object.fromEntries(outcomeNames.map((name) => [name, 0]));
  let weight = 0;
  let earned = 0;
  let unverified = 0;
  let phoneOnly = 0;
  let phoneOnlyOk = 0;
  for (const record of results) {
    const { outcome, credit, verified } = outcomeOf(record);
    const w = record.weight ?? libraryWeight(record);
    counts[outcome] += 1;
    weight += w;
    earned += w * credit;
    if (!verified) unverified += 1;
    if (record.phoneOnly) {
      phoneOnly += 1;
      if (credit === 1) phoneOnlyOk += 1;
    }
  }
  return {
    total: results.length,
    score: weight ? earned / weight : 0,
    weight,
    counts,
    phoneOnly,
    phoneOnlyOk,
    unverified,
  };
}

/** Render statuses of a result set, plus how many libraries have no render step recorded. */
export function renderCounts(results) {
  const counts = Object.fromEntries(renderStatuses.map((name) => [name, 0]));
  counts.notRun = 0;
  let warnings = 0;
  for (const record of results) {
    const status = record.render?.status;
    if (status in counts) counts[status] += 1;
    else counts.notRun += 1;
    warnings += record.devWarnings?.count ?? 0;
  }
  return { ...counts, warnings };
}

const renderMarker = "@@LIBRARY_SCAN_RENDER@@";
/** The result line the render harness prints (scripts/library-scan-harness.mjs), or null. */
export function parseRenderOutput(stdout) {
  const text = String(stdout ?? "");
  const index = text.lastIndexOf(renderMarker);
  if (index < 0) return null;
  try {
    return JSON.parse(text.slice(index + renderMarker.length).split("\n")[0]);
  } catch {
    return null;
  }
}

/** Add each library's Metro outcome (from a Metro run) to the esbuild results, by name. */
export function mergeMetro(results, metroResults) {
  const index = new Map(metroResults.map((item) => [item.name, item]));
  return results.map((item) => {
    const metro = index.get(item.name);
    if (!metro) {
      const { metro: _dropped, ...rest } = item;
      return rest;
    }
    return {
      ...item,
      metro: {
        class: metro.class,
        reasonCode: metro.reasonCode,
        reason: metro.reason,
        render: metro.render?.status ?? null,
        ...(metro.render?.message ? { renderMessage: metro.render.message } : {}),
      },
    };
  });
}

/** Counts by class, with the share of libraries and of monthly downloads. */
export function summarize(results) {
  const counts = Object.fromEntries(classes.map((name) => [name, 0]));
  const downloads = Object.fromEntries(classes.map((name) => [name, 0]));
  const reasons = {};
  const fixesCount = {};
  for (const result of results) {
    counts[result.class] += 1;
    downloads[result.class] += result.downloads ?? 0;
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
    reasons,
    fixes: fixesCount,
    buildRate: total ? builds / total : 0,
    cleanRate: total ? works / total : 0,
    render: renderCounts(results),
    headline: headline(results),
  };
}

/** The `limit` most downloaded libraries that do not work cleanly (or do not render), with their fix. */
export function topBlockers(results, limit = 15) {
  return results
    .filter(
      (item) =>
        (item.class !== "builds-adapted" && item.class !== "builds-pure-js") ||
        ["throws", "timeout"].includes(item.render?.status),
    )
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
    const renderChanged =
      prior.render?.status && item.render?.status && prior.render.status !== item.render.status;
    const operationChanged = [item, item.control].some((row, index) => {
      const before = index ? prior.control : prior;
      return (
        row?.operation?.status !== before?.operation?.status ||
        row?.operation?.stage !== before?.operation?.stage ||
        row?.provider !== before?.provider
      );
    });
    if (
      prior.class !== item.class ||
      prior.reasonCode !== item.reasonCode ||
      renderChanged ||
      operationChanged
    )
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
  const [scoreBefore, scoreAfter] = [comparison.before.headline, comparison.after.headline];
  lines.push(
    "",
    `Weighted TV score: ${percent(scoreBefore.score, 1)} before, ${percent(scoreAfter.score, 1)} after.`,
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
    const describe = (item) =>
      `\`${item.class}\` ${cell(item.reasonCode)}${item.render?.status ? `, render ${item.render.status}` : ""}`;
    for (const change of comparison.changes)
      lines.push(
        `| ${cell(change.name)} | ${compact(change.downloads)} | ${describe(change.from)} | ${describe(change.to)} |`,
      );
    lines.push("");
  }
  return lines;
}

/** Lines for the headline: the weighted score and the plain counts. */
function headlineLines(results) {
  const top = headline(results);
  if (!top.total) return [];
  const tv = results.filter((item) => (item.tv ?? 0) >= 1);
  const core = tv.length && tv.length < results.length ? headline(tv) : null;
  const lines = [
    "## Headline",
    "",
    `**TV score ${percent(top.score, 1)}**: the weighted share of libraries that load and draw a screen on rnr. Each library counts for its weight (how likely a TV app uses it: 3, 2 or 1), and a library that builds and renders but whose own native part is a stub counts half. A phone-only library (camera, haptics, location, biometrics, maps and the like) counts in full when it builds, renders and degrades to a stub.`,
    "",
    `Plain counts of ${top.total} libraries:`,
    "",
    "| Outcome | Libraries | Meaning |",
    "| --- | ---: | --- |",
    ...outcomeNames.map(
      (name) => `| \`${name}\` | ${top.counts[name]} | ${outcomeDescriptions[name]} |`,
    ),
    "",
    `${top.counts.works + top.counts["stub-ok"]} of ${top.total} (${percent(top.counts.works + top.counts["stub-ok"], top.total)}) fully work; ${top.phoneOnly ? `${top.phoneOnlyOk} of ${top.phoneOnly} phone-only libraries stub gracefully.` : "No phone-only library in this scan."}${top.unverified ? ` ${top.unverified} built without a render result and are judged by their build class alone.` : ""}`,
    "",
    ...(core
      ? [
          `Libraries TV and media apps use most (tv 1 or 2, ${core.total} of them): score ${percent(core.score, 1)}, ${core.counts.works + core.counts["stub-ok"]} fully work, ${core.counts.partial} partial, ${core.counts.fails} fail.`,
          "",
        ]
      : []),
  ];
  return lines;
}

function renderTable(results) {
  const counts = renderCounts(results);
  if (counts.notRun === results.length) return [];
  return [
    "### Render on the host runtime",
    "",
    "| Render | Libraries |",
    "| --- | ---: |",
    `| \`ok\` | ${counts.ok} |`,
    `| \`throws\` | ${counts.throws} |`,
    `| \`timeout\` | ${counts.timeout} |`,
    `| \`skipped\` (no build) | ${counts.skipped} |`,
    ...(counts.notRun ? [`| not run | ${counts.notRun} |`] : []),
    "",
    `Development builds of the scan apps printed ${counts.warnings} distinct degradation warnings in total (${results.filter((item) => item.devWarnings?.count).length} libraries).`,
    "",
  ];
}

const renderCell = (item) => {
  const render = item.render;
  if (!render?.status) return "";
  const warned = item.devWarnings?.count ? ` (${item.devWarnings.count} warn)` : "";
  if (render.status === "throws")
    return `throws: ${cell(clip(String(render.message ?? ""), 80))}${warned}`;
  return `${render.status}${warned}`;
};

function metroLines(results) {
  const metro = results.filter((item) => item.metro);
  if (!metro.length) return [];
  const counts = Object.fromEntries(classes.map((name) => [name, 0]));
  const renders = { ok: 0, throws: 0, timeout: 0, skipped: 0, notRun: 0 };
  for (const item of metro) {
    counts[item.metro.class] += 1;
    if (item.metro.render in renders) renders[item.metro.render] += 1;
    else renders.notRun += 1;
  }
  const differs = metro.filter(
    (item) => item.metro.class !== item.class || item.metro.render !== item.render?.status,
  );
  const lines = [
    `## Metro, ${metro.length} most downloaded libraries`,
    "",
    'The same scan apps built through the Metro frontend (`bundler: "metro"` in roku.config.json) and run on the host runtime.',
    "",
    "| Class | esbuild | Metro |",
    "| --- | ---: | ---: |",
    ...classes.map(
      (name) =>
        `| \`${name}\` | ${metro.filter((item) => item.class === name).length} | ${counts[name]} |`,
    ),
    "",
    `Metro render: ${renders.ok} ok, ${renders.throws} throws, ${renders.timeout} timeout, ${renders.skipped} skipped${renders.notRun ? `, ${renders.notRun} not run` : ""}.`,
    "",
  ];
  if (differs.length) {
    lines.push(
      `${differs.length} differ from esbuild:`,
      "",
      "| Library | esbuild | Metro |",
      "| --- | --- | --- |",
    );
    for (const item of differs)
      lines.push(
        `| ${cell(item.name)} | \`${item.class}\`, render ${item.render?.status ?? "not run"} | \`${item.metro.class}\`, render ${item.metro.render ?? "not run"}: ${cell(clip(String(item.metro.reason ?? ""), 100))} |`,
      );
    lines.push("");
  }
  return lines;
}

/** The readable report for a result set, as Markdown. */
function operationReport(meta, results) {
  const lines = [
    "# Library operation checks",
    "",
    "These probes exercise the production frontend on a recording host with simulated storage and Video events. Device playback, audio and persistence remain unverified.",
    "",
    "Renderer \`" + meta.rnr.version + "\` · " + meta.bundler + " · " + meta.scannedAt,
    "",
    "Archive SHA-256 \`" + meta.rnr.archiveSha256 + "\`.",
    ...(meta.pair
      ? [
          "",
          "Companion \`" +
            meta.pair.name +
            "@" +
            meta.pair.version +
            "\`. Controls use the same library pins without this package.",
        ]
      : []),
    "",
    "| Library | Configuration | Build | First draw | Operation | Cleanup |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const result of results) {
    for (const row of [result.control, result].filter(Boolean)) {
      const op = row.operation;
      lines.push(
        `| ${cell(row.name)} ${cell(row.version)} | ${row === result.control ? "Control" : meta.pair ? "With companion" : "Standalone"} | ${row.bundle ? "built" : "failed"} | ${cell(row.render?.status ?? "unrun")} | ${cell(op?.status ?? "unrun")} · ${cell(op?.stage)} | ${cell(op?.cleanup ?? "unverified")} |`,
      );
    }
  }
  lines.push("", "## Findings", "");
  for (const row of results) {
    const outcome = row.issues?.length ? row.issues.join(", ") : "expected results";
    lines.push(
      `- **${cell(row.name)}** — ${cell(outcome)}. Provider ${cell(row.provider ?? "none")}.`,
    );
    const registration = row.bundle?.registration;
    const bindings = [...(registration?.modules ?? []), ...(registration?.views ?? [])];
    if (bindings.length) lines.push("  - Native bindings — " + cell(bindings.join(", ")));
    if (row.operation?.steps?.length)
      lines.push("  - Exercised — " + cell(row.operation.steps.join(", ")));
    for (const r of [row.control, row].filter(Boolean)) {
      if (r.operation?.message)
        lines.push(
          "  - " + (r === row ? "App" : "Control") + " — " + cell(clip(r.operation.message, 180)),
        );
    }
  }
  if (!meta.complete) lines.push("", "Incomplete scan. Some results are missing.");
  return lines.join("\n") + "\n";
}

export function renderReport({ meta, results, comparison, comparisonLabels }) {
  if (meta.operations) return operationReport(meta, results);
  const summary = summarize(results);
  const anyMetro = results.some((item) => item.metro);
  const lines = [
    "# Library compatibility scan",
    "",
    "Generated by `pnpm scan:libraries`; do not edit by hand. The scan builds a tiny consumer app",
    "that imports each library the way its README shows, with react-native-roku's normal",
    "pipeline, and judges the library's JavaScript at build time and by static inspection. The",
    "render step then loads the frontend build's output on the host test runtime (a recording",
    "scene graph in Node) and checks that the app starts and commits at least one native node",
    "without throwing. That runs the library's JavaScript on Node, not on a Roku: nothing here has",
    "run on a device, and a library that loads can still fail when it calls a native module.",
    "",
    "## Run",
    "",
    `- react-native-roku ${meta.rnr?.version ?? "?"}${meta.rnr?.commit ? ` at ${String(meta.rnr.commit).slice(0, 9)}` : ""}${meta.rnr?.source ? ` (${meta.rnr.source})` : ""}`,
    `- Archive SHA-256 ${meta.rnr?.archiveSha256 ?? "unknown"}`,
    ...(meta.rnr?.fallbacks
      ? [
          `- Fallbacks in this runtime: native module stub at import ${meta.rnr.fallbacks.nativeModule ? "yes" : "no"}, native component fallback ${meta.rnr.fallbacks.nativeComponent ? "yes" : "no"}, Expo native module stub ${meta.rnr.fallbacks.expoNativeModule ? "yes" : "no"}, Nitro hybrid object stub ${meta.rnr.fallbacks.nitroHybridObject ? "yes" : "no"} (import-time calls they answer are \`builds-degraded\`, not failures)`,
        ]
      : []),
    `- Scanned ${meta.scannedAt ?? "?"} with Node ${meta.node ?? "?"}; stage \`${meta.stage ?? "frontend"}\` (${meta.bundler ?? "esbuild"} bundler)`,
    ...(meta.render
      ? [
          `- Render step ${meta.render.enabled ? `on: ${meta.render.evaluates}${meta.render.devWarnings ? "; a development build counts degradation warnings" : ""}` : "off"}`,
        ]
      : []),
    ...(meta.render?.networkPolicy
      ? [`- Render process network policy: ${meta.render.networkPolicy}`]
      : []),
    `- ${summary.total} of ${meta.libraryCount ?? summary.total} libraries; library list from ${meta.librarySource?.name ?? "?"}, ${meta.librarySource?.date ?? "?"}`,
    `- Duration ${meta.durationSeconds != null ? `${Math.floor(meta.durationSeconds / 60)} min ${Math.round(meta.durationSeconds % 60)} s` : "?"}`,
    ...(meta.complete === false ? ["- Incomplete: some libraries were not scanned."] : []),
    "",
    ...headlineLines(results),
    "## Summary",
    "",
    ...summaryTable(summary),
    "",
    `${summary.counts["builds-adapted"] + summary.counts["builds-pure-js"]} of ${summary.total} libraries (${percent(summary.counts["builds-adapted"] + summary.counts["builds-pure-js"], summary.total)}) build with nothing to fix; ${summary.counts["builds-degraded"]} more build with native parts that cannot load.`,
    "",
    ...tvLines(results),
    ...renderTable(results),
    "### Why the others fail",
    "",
    "| Reason | Libraries |",
    "| --- | ---: |",
    ...Object.entries(summary.reasons)
      .filter(([code]) => !["adapter", "native-registration", "pure-js"].includes(code))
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
  lines.push(...metroLines(results));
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
        `| ${index + 1} | ${cell(item.name)} | ${compact(item.downloads)} | \`${item.class}\` | ${cell(item.reason)}${["throws", "timeout"].includes(item.render?.status) ? `; render ${item.render.status}: ${cell(clip(String(item.render.message ?? ""), 120))}` : ""} | ${cell(fixes[item.fix] ?? item.fix)}${item.fixNote ? `: ${cell(item.fixNote)}` : ""} |`,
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
  const hasRender = results.some((item) => item.render?.status);
  for (const [category, items] of byCategory) {
    lines.push(
      `### ${category}`,
      "",
      `| Library | Downloads | Class | ${hasRender ? "Render | " : ""}${anyMetro ? "Metro | " : ""}Why | Suggested fix |`,
      `| --- | ---: | --- | ${hasRender ? "--- | " : ""}${anyMetro ? "--- | " : ""}--- | --- |`,
    );
    for (const item of items.sort(
      (a, b) => (b.downloads ?? 0) - (a.downloads ?? 0) || a.name.localeCompare(b.name),
    ))
      lines.push(
        `| ${cell(item.name)}${item.version ? ` ${cell(item.version)}` : ""}${item.phoneOnly ? " (phone-only)" : ""} | ${compact(item.downloads)} | \`${item.class}\` | ${hasRender ? `${renderCell(item)} | ` : ""}${anyMetro ? `${item.metro ? `\`${item.metro.class}\`${item.metro.render ? `, ${item.metro.render}` : ""}` : ""} | ` : ""}${cell(item.reason)} | ${cell(fixes[item.fix] ?? item.fix)}${item.fixNote && item.fix !== "none" ? `: ${cell(item.fixNote)}` : ""} |`,
      );
    lines.push("");
  }
  lines.push(
    "## How to read this",
    "",
    "- `builds-adapted` and `builds-pure-js` are the clean build outcomes. Neither is a device result.",
    "- `fails-resolution` includes a library that builds but would throw as soon as it is imported,",
    "  because a top-level call needs a native module or view that this runtime does not stub",
    "  (found by parsing the bundled files). A call inside try, if or a conditional is not counted.",
    "  An import-time call covered by a detected fallback makes the library",
    "  `builds-degraded`, and the render step confirms that it loads.",
    "- Render `ok` means the app mounted on the host runtime, committed a native node and printed no",
    "  uncaught error. It does not mean the library works: its native calls are stubs, there is no",
    "  network, and no input or focus ran. `throws` names the message and the first stack frame.",
    "- The suggested fix comes from the failure and from a curated note kept with each library in",
    "  `libraries.json` (`roku`: what Roku can offer). Re-scan after the fallbacks and graceful",
    "  degradation branches merge: `pnpm scan:libraries --compare=compatibility/library-scan/results.json`.",
    "",
  );
  return lines.join("\n");
}
