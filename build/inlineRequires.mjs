import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { parseSync, transformFromAstSync, traverse, types as t } from "@babel/core";
import { isBabelInteropFile, isNodeEsmFile } from "./defaultInterop.mjs";
import { packageRoot } from "./index.mjs";

const namespace = "roku-inline-require";
const prefix = `${namespace}:`;
const excluded = new Set([
  "React",
  "react",
  "react/jsx-dev-runtime",
  "react/jsx-runtime",
  "react-compiler-runtime",
  "react/compiler-runtime",
  "react-native",
]);
const loaders = new Set(["js", "jsx", "ts", "tsx"]);

function sourceLoader(path, configuration) {
  const extension = extname(path);
  return (
    configuration.loader?.[extension] ??
    ([".cts", ".mts"].includes(extension)
      ? "ts"
      : [".cjs", ".mjs"].includes(extension)
        ? "js"
        : extension.slice(1))
  );
}

function editable(path) {
  return (
    !path.startsWith(packageRoot + sep) &&
    ![`${sep}react-native-roku${sep}`, `${sep}@roku-sdk${sep}`, `${sep}.roku${sep}`].some(
      (segment) => path.includes(segment),
    )
  );
}

function readReferences(scope, name) {
  const binding = scope.getBinding(name);
  if (!binding?.constant) return;
  const reads = binding.referencePaths.filter(
    (reference) => !reference.findParent((path) => path.isTSType() || path.isTSTypeAnnotation()),
  );
  if (
    reads.some(
      (reference) =>
        reference.parentPath.isExportSpecifier() ||
        reference.parentPath.isUnaryExpression({ operator: "delete" }),
    )
  )
    return;
  return reads;
}

function importBindings(path) {
  if (
    !path.isImportDeclaration() ||
    path.node.importKind === "type" ||
    path.node.attributes?.length ||
    excluded.has(path.node.source.value)
  )
    return [];
  return path.get("specifiers").flatMap((specifier) => {
    if (specifier.node.importKind === "type") return [];
    const name = specifier.node.local.name;
    const reads = readReferences(path.scope, name);
    if (!reads) return [];
    const key = specifier.isImportNamespaceSpecifier()
      ? null
      : specifier.isImportDefaultSpecifier()
        ? "default"
        : (specifier.node.imported.name ?? specifier.node.imported.value);
    return [{ specifier, key, name, reads }];
  });
}

function requireBindings(path) {
  if (!path.isVariableDeclaration() || path.node.declarations.length !== 1) return;
  const declaration = path.get("declarations.0");
  const initializer = declaration.get("init");
  const property =
    initializer.isMemberExpression() && !initializer.node.computed
      ? initializer.node.property.name
      : undefined;
  const call = property ? initializer.get("object") : initializer;
  if (
    !call.isCallExpression() ||
    !call.get("callee").isIdentifier({ name: "require" }) ||
    call.scope.hasBinding("require") ||
    call.node.arguments.length !== 1 ||
    !call.get("arguments.0").isStringLiteral() ||
    excluded.has(call.node.arguments[0].value)
  )
    return;
  const id = declaration.get("id");
  const names = id.isIdentifier() ? [{ name: id.node.name }] : [];
  if (id.isObjectPattern()) {
    for (const member of id.get("properties")) {
      if (!member.isObjectProperty() || member.node.computed || !member.get("value").isIdentifier())
        return;
      names.push({
        name: member.node.value.name,
        key: member.node.key.name ?? member.node.key.value,
      });
    }
  }
  if (!names.length) return;
  const bindings = names.map(({ name, key }) => ({
    name,
    key,
    reads: readReferences(path.scope, name),
  }));
  if (bindings.some(({ reads }) => !reads)) return;
  return { value: initializer.node, bindings };
}

function member(object, key) {
  return t.isValidIdentifier(key)
    ? t.memberExpression(object, t.identifier(key))
    : t.memberExpression(object, t.stringLiteral(key), true);
}

function rewrite(program, imports) {
  const jsxObject = program.scope.generateUidIdentifier("rokuImports");
  const jsxGetters = new Map();
  const rewriteReads = (name, reads, expression) => {
    for (const reference of reads) {
      if (reference.isJSXIdentifier()) {
        jsxGetters.set(name, expression);
        reference.replaceWith(
          t.jsxMemberExpression(t.jsxIdentifier(jsxObject.name), t.jsxIdentifier(name)),
        );
      } else {
        if (reference.parentPath.isObjectProperty({ shorthand: true }))
          reference.parentPath.node.shorthand = false;
        reference.replaceWith(
          t.inherits(
            t.sequenceExpression([t.numericLiteral(0), t.cloneNode(expression)]),
            reference.node,
          ),
        );
      }
    }
  };
  for (const path of program.get("body")) {
    if (path.isImportDeclaration()) {
      const request = imports.get(path.node.source.value);
      if (!request) continue;
      const removed = new Set();
      for (const { specifier, key, name, reads } of importBindings(path)) {
        const alias = request.aliases.get(key);
        if (reads.length && !alias) continue;
        const loaded = t.callExpression(t.identifier("require"), [
          t.stringLiteral(prefix + request.id),
        ]);
        if (reads.length) rewriteReads(name, reads, member(loaded, alias));
        removed.add(specifier.node);
      }
      if (!removed.size) continue;
      path.node.specifiers = path.node.specifiers.filter((item) => !removed.has(item));
      if (!path.node.specifiers.length) path.remove();
      continue;
    }
    const request = requireBindings(path);
    if (!request) continue;
    for (const { name, key, reads } of request.bindings)
      rewriteReads(
        name,
        reads,
        key === undefined ? request.value : member(t.cloneNode(request.value), key),
      );
    path.remove();
  }
  if (jsxGetters.size) {
    const properties = [...jsxGetters].map(([name, value]) =>
      t.objectMethod("get", t.identifier(name), [], t.blockStatement([t.returnStatement(value)])),
    );
    program.unshiftContainer(
      "body",
      t.variableDeclaration("var", [
        t.variableDeclarator(jsxObject, t.objectExpression(properties)),
      ]),
    );
  }
}

function parse(file, contents, loader) {
  const plugins = loader === "ts" || loader === "tsx" ? ["typescript", "decorators-legacy"] : [];
  if (loader !== "ts") plugins.push("jsx");
  return parseSync(contents, {
    babelrc: false,
    configFile: false,
    filename: file,
    parserOpts: { plugins, sourceType: "unambiguous", allowReturnOutsideFunction: true },
  });
}

function inspectSource(file, contents, loader) {
  if (
    !loader ||
    !loaders.has(loader) ||
    !editable(file) ||
    (!contents.includes("import") && !contents.includes("require"))
  )
    return;
  let ast;
  try {
    ast = parse(file, contents, loader);
  } catch {
    // esbuild accepts some source extensions and proposals Babel does not.
    // Keep the ordinary loader responsible for those files.
    return;
  }
  const imports = new Map();
  let requires = false;
  traverse(ast, {
    Program(path) {
      for (const statement of path.get("body")) {
        if (statement.isImportDeclaration()) {
          for (const { key, reads } of importBindings(statement)) {
            const source = statement.node.source.value;
            if (!imports.has(source)) imports.set(source, new Set());
            if (reads.length) imports.get(source).add(key);
          }
        } else if (requireBindings(statement)) {
          requires = true;
        }
      }
      path.stop();
    },
  });
  if (imports.size || requires) return { contents, imports, loader };
}

function wrapLoaders(plugins, onFile) {
  return [
    ...plugins.map((plugin) => ({
      name: plugin.name,
      setup(builder) {
        return plugin.setup({
          ...builder,
          onLoad(options, callback) {
            builder.onLoad(options, async (args) => {
              const result = await callback(args);
              return args.namespace === "file" && result?.contents !== undefined
                ? (onFile(args.path, result, builder.initialOptions) ?? result)
                : result;
            });
          },
        });
      },
    })),
    {
      name: "roku-inline-require-source",
      setup(builder) {
        builder.onLoad({ filter: /\.[cm]?[jt]sx?$/, namespace: "file" }, ({ path }) => {
          // Earlier plugins can set esbuild's default loader, including JSX in .js.
          const loader = sourceLoader(path, builder.initialOptions);
          if (!loaders.has(loader) || !editable(path)) return;
          return onFile(path, { loader, contents: readFileSync(path, "utf8") });
        });
      },
    },
  ];
}

/**
 * Discover the original import graph before rewriting it. Each shared export
 * module lists only the bindings the build actually reads, so esbuild can
 * still validate named imports and eliminate unused exports.
 */
export async function inlineRequirePlugins(build, configuration) {
  const sources = new Map();
  const original = await build({
    ...configuration,
    write: false,
    metafile: true,
    plugins: wrapLoaders(configuration.plugins, (file, result, options) => {
      const contents =
        typeof result.contents === "string"
          ? result.contents
          : Buffer.from(result.contents).toString();
      const inspected = inspectSource(file, contents, result.loader ?? sourceLoader(file, options));
      if (inspected) sources.set(file, inspected);
    }),
  });
  const root = configuration.absWorkingDir ?? process.cwd();
  const realRoot = realpathSync(root);
  const moduleExports = new Map();
  const requests = new Map();
  const importsByFile = new Map();
  for (const [file, input] of Object.entries(original.metafile.inputs)) {
    const logical = resolve(root, file);
    let importer = logical;
    if (!sources.has(importer) && !file.includes(":")) {
      try {
        importer = realpathSync(logical);
      } catch {
        continue;
      }
    }
    const source = sources.get(importer);
    if (!source) continue;
    const imports = new Map();
    importsByFile.set(importer, imports);
    for (const link of input.imports) {
      if (link.kind !== "import-statement") continue;
      const names = source.imports.get(link.original);
      if (!names) continue;
      if (!moduleExports.has(link.path)) moduleExports.set(link.path, new Map());
      const aliases = moduleExports.get(link.path);
      for (const name of names) aliases.set(name, "");
      const id = createHash("sha256")
        .update(relative(realRoot, importer) + "\0" + link.original)
        .digest("hex");
      const request = { id, importer, specifier: link.original, targetKey: link.path, aliases };
      imports.set(link.original, request);
      requests.set(id, request);
    }
  }
  for (const aliases of moduleExports.values())
    for (const [index, name] of [...aliases.keys()].sort().entries())
      aliases.set(name, `e${index.toString(36)}`);
  const shared = new Map();
  const prepared = new Map();
  const transform = (file, result) => {
    const source = sources.get(file);
    if (!source) return;
    const contents =
      typeof result.contents === "string"
        ? result.contents
        : Buffer.from(result.contents).toString();
    if (source.contents !== contents) return;
    if (!prepared.has(file)) {
      const rewritten = transformFromAstSync(parse(file, contents, source.loader), contents, {
        babelrc: false,
        configFile: false,
        filename: file,
        sourceMaps: "inline",
        plugins: [
          () => ({
            visitor: {
              Program: (program) => rewrite(program, importsByFile.get(file) ?? new Map()),
            },
          }),
        ],
      });
      prepared.set(file, rewritten?.code ?? contents);
    }
    return { ...result, contents: prepared.get(file) };
  };
  return [
    {
      name: namespace,
      setup(builder) {
        builder.onResolve({ filter: /^roku-inline-require:/ }, async (args) => {
          const request = requests.get(args.path.slice(prefix.length));
          if (!request) return;
          const { warnings, errors, ...target } = await builder.resolve(request.specifier, {
            importer: request.importer,
            resolveDir: dirname(request.importer),
            kind: "import-statement",
            namespace: "file",
          });
          if (errors.length) return { errors, warnings };
          // A real .mjs importer reads the whole CommonJS export as its default.
          // Keep that rule when the app's resolver has not already added interop.
          const nodeInterop =
            target.namespace === "file" &&
            isNodeEsmFile(request.importer) &&
            isBabelInteropFile(target.path);
          const digest = createHash("sha256")
            .update(
              JSON.stringify([
                request.targetKey,
                target.namespace,
                isAbsolute(target.path) ? relative(realRoot, target.path) : target.path,
                target.suffix,
                target.external,
              ]),
            )
            .digest("hex")
            .slice(0, 20);
          const key = nodeInterop ? digest + ".mjs" : digest;
          shared.set(key, { ...request, target });
          return { path: key, namespace, warnings };
        });
        // These imports already resolved at their original call site. Resolve them
        // before the app resolver can interpret a shim ID as a filesystem path.
        builder.onResolve({ filter: /.*/, namespace }, (args) => shared.get(args.importer).target);
        builder.onLoad({ filter: /.*/, namespace }, ({ path }) => {
          const { specifier, aliases } = shared.get(path);
          const from = JSON.stringify(specifier);
          const named = [];
          for (const [name, alias] of aliases) {
            if (name !== null)
              named.push(
                `${t.isValidIdentifier(name, false) ? name : JSON.stringify(name)} as ${alias}`,
              );
          }
          const all = aliases.get(null);
          const lines = named.length ? [`export {${named.sort().join(",")}} from ${from};`] : [];
          if (all) lines.push(`import * as ${all} from ${from};export {${all}};`);
          return { contents: lines.join("\n"), loader: "js" };
        });
      },
    },
    ...wrapLoaders(configuration.plugins, transform),
  ];
}
