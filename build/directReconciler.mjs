import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseSync, transformSync, traverse, types as t } from "@babel/core";
import { builtinResolution } from "./esbuildResolution.cjs";
import { sha256 } from "./toolFingerprint.mjs";

const directEntry = resolve(import.meta.dirname, "../src/direct/reconciler.ts");
const namespace = "roku-direct-reconciler";
const dispatchHash = "fc1202d3830276707d2eecaa0a664e7ca358a264e690dc6aec6c2f797523d2b5";
const productionHash = "41abaf7360ca299162ee0366112e431d365e35a1cee2b2488b9dc382593d1faa";
const fixedCapabilities = ["supportsMutation", "supportsPersistence", "supportsHydration"];
const hydrationMethods = [
  "attemptContinuousHydration",
  "attemptHydrationAtCurrentPriority",
  "attemptSynchronousHydration",
  "createHydrationContainer",
];
const babelOptions = { babelrc: false, configFile: false };

function readDirectConfig() {
  const source = readFileSync(directEntry, "utf8");
  const ast = parseSync(source, {
    ...babelOptions,
    parserOpts: { plugins: ["typescript"] },
  });
  const config = ast.program.body
    .filter((node) => t.isVariableDeclaration(node))
    .flatMap((node) => node.declarations)
    .find((node) => t.isIdentifier(node.id, { name: "config" }));
  if (!t.isObjectExpression(config?.init)) return;
  // These properties follow the defaults spread, so their initial values are known.
  const values = config.init.properties.slice(-fixedCapabilities.length);
  if (
    !fixedCapabilities.every(
      (name, index) =>
        t.isObjectProperty(values[index], { computed: false }) &&
        t.isIdentifier(values[index].key, { name }) &&
        t.isBooleanLiteral(values[index].value),
    )
  )
    return;
  let usesOneFactory = false;
  let usedMethods;
  traverse(ast, {
    Program(path) {
      const host = path.scope.getBinding("config");
      const renderer = path.scope.getBinding("reconciler");
      const factory = path.scope.getBinding("Reconciler");
      const calls = factory?.referencePaths.filter(
        (reference) => !reference.findParent((parent) => parent.isTSType()),
      );
      const call = renderer?.path.node.init;
      if (
        !host?.constant ||
        !renderer?.constant ||
        !factory?.path.isImportDefaultSpecifier() ||
        factory.path.parentPath.node.source.value !== "react-reconciler" ||
        calls?.length !== 1 ||
        !t.isCallExpression(call) ||
        calls[0].node !== call.callee ||
        call.arguments.length !== 1 ||
        host.referencePaths.length !== 1 ||
        host.referencePaths[0].node !== call.arguments[0]
      )
        return;
      usesOneFactory = true;
      const members = renderer.referencePaths.map((reference) => reference.parentPath.node);
      if (
        !members.every(
          (member) =>
            t.isMemberExpression(member, { computed: false }) &&
            t.isIdentifier(member.object, { name: "reconciler" }) &&
            t.isIdentifier(member.property),
        )
      )
        return;
      usedMethods = new Set(members.map((member) => member.property.name));
    },
  });
  if (!usesOneFactory) return;
  const capabilities = values.map((property) => [property.key.name, property.value.value]);
  const hydrationDisabled =
    capabilities.find(([name]) => name === "supportsHydration")[1] === false;
  const unusedExports = new Set(
    hydrationDisabled && usedMethods
      ? hydrationMethods.filter((name) => !usedMethods.has(name))
      : [],
  );
  return { capabilities, unusedExports };
}

function strictDirective() {
  return t.directive(t.directiveLiteral("use strict"));
}

function lowerFactory(source, filename, { capabilities, unusedExports }) {
  // The hash-pinned reconciler groups the discrete (2), continuous (8), and
  // default (32) lanes and renders default work without yielding. Keep a
  // remote event's discrete update separate from pending data, and let the
  // scheduler yield during a default render. Expired and forced work still
  // runs synchronously. Only the default bit is cleared from the original
  // blocking mask (127 & ~32 = 95).
  const prioritized = source
    .replace(
      "    if (0 !== pendingSyncLanes) return pendingSyncLanes;",
      "    if (0 !== (pendingSyncLanes & 2)) return 2;\n" +
        "    if (0 !== pendingSyncLanes) return pendingSyncLanes;",
    )
    .replace("          0 === (lanes & 127) &&", "          0 === (lanes & 95) &&")
    // A focus replacement keeps the first new content in an ordinary render
    // before timers for later data can join the first foreground frame.
    .replace(
      "    var shouldTimeSlice =\n        (!forceSync &&",
      "    var firstForeground = 0 !== (lanes & 32) && root$jscomp$0.containerInfo.foregroundDefaultPending;\n" +
        "    var shouldTimeSlice =\n        (!forceSync && !firstForeground &&",
    )
    // Use the root's existing schedule microtask when that foreground data
    // is ready. An ordinary synchronous flush still handles only its input.
    .replace(
      "  function flushSyncWorkAcrossRoots_impl(syncTransitionLanes, onlyLegacy) {",
      "  function flushSyncWorkAcrossRoots_impl(syncTransitionLanes, onlyLegacy, foreground) {",
    )
    .replace(
      "                0 === (JSCompiler_inline_result & 3) ||",
      "                (0 === (JSCompiler_inline_result & 3) &&\n" +
        "                  !(foreground && 32 === JSCompiler_inline_result &&\n" +
        "                    root.containerInfo.foregroundDefaultPending)) ||",
    )
    .replace(
      "      flushSyncWorkAcrossRoots_impl(syncTransitionLanes, !1);",
      "      flushSyncWorkAcrossRoots_impl(syncTransitionLanes, !1, !0);",
    )
    .replace(
      "      0 === (suspendedLanes & 3) ||",
      "      (0 === (suspendedLanes & 3) &&\n" +
        "        !(32 === suspendedLanes && root.containerInfo.foregroundDefaultPending)) ||",
    )
    // Keep the yield check in the existing render frame. The stock work loop
    // has one caller, no parameters or locals, and is eliminated after inlining.
    .replace(
      "        workLoopConcurrentByScheduler();",
      "        for (; null !== workInProgress && !shouldYield(); ) " +
        "performUnitOfWork(workInProgress);",
    );
  return transformSync(prioritized, {
    ...babelOptions,
    filename,
    sourceType: "script",
    sourceMaps: "inline",
    plugins: [
      () => ({
        visitor: {
          Program(program) {
            // The pinned CommonJS module assigns one production factory at its top level.
            const factory = program.get("body.0.expression.right");
            for (const [name, value] of capabilities) {
              const binding = factory.scope.getBinding(name);
              binding.referencePaths.forEach((reference) =>
                reference.replaceWith(t.booleanLiteral(value)),
              );
            }

            const declarations = [];
            const initializers = [];
            const functions = [];
            const inlined = new Set(capabilities.map(([name]) => name));
            for (const node of factory.node.body.body) {
              if (t.isFunctionDeclaration(node)) {
                node.body.directives.unshift(strictDirective());
                functions.push(node);
              } else if (t.isVariableDeclaration(node)) {
                for (const { id, init } of node.declarations) {
                  if (inlined.has(id.name)) continue;
                  declarations.push(t.variableDeclarator(t.cloneNode(id)));
                  if (init)
                    initializers.push(t.expressionStatement(t.assignmentExpression("=", id, init)));
                }
              } else {
                const expression = t.isExpressionStatement(node) && node.expression;
                if (
                  t.isAssignmentExpression(expression, { operator: "=" }) &&
                  t.isMemberExpression(expression.left, { computed: false }) &&
                  t.isIdentifier(expression.left.object, { name: "exports" }) &&
                  unusedExports.has(expression.left.property.name)
                )
                  continue;
                initializers.push(node);
              }
            }
            // Direct already calls the factory once and shares its result across roots.
            // Only initialization stays in the function. Helpers no longer inherit its
            // hundreds of bindings when Hermes compiles them for their first call.
            const initialize = t.functionDeclaration(
              t.identifier("initializeDirectReconciler"),
              factory.node.params,
              t.blockStatement(initializers, [strictDirective()]),
            );
            program.node.body = [
              t.variableDeclaration("var", declarations),
              ...functions,
              t.exportDefaultDeclaration(initialize),
            ];
          },
        },
      }),
    ],
  }).code;
}

export const directReconcilerPlugin = {
  name: namespace,
  setup(builder) {
    const defines = builder.initialOptions.define;
    if (
      defines?.__RNR_EXPERIMENT_DIRECT_COMMIT__ !== "true" ||
      defines["process.env.NODE_ENV"] !== '"production"'
    )
      return;

    let directConfig;
    const resolving = Symbol();
    const replacements = new Map();
    builder.onResolve({ filter: /^react-reconciler$/ }, async (args) => {
      if (
        args.importer !== directEntry ||
        args.pluginData === resolving ||
        args.pluginData === builtinResolution
      )
        return;
      const original = await builder.resolve(args.path, {
        importer: args.importer,
        namespace: args.namespace,
        resolveDir: args.resolveDir,
        kind: args.kind,
        pluginData: resolving,
      });
      if (original.errors.length || original.external || original.namespace !== "file") return;
      const filename = resolve(dirname(original.path), "cjs/react-reconciler.production.js");
      if (!replacements.has(filename)) {
        directConfig ??= readDirectConfig();
        if (
          !directConfig ||
          sha256(readFileSync(original.path)) !== dispatchHash ||
          !existsSync(filename)
        )
          return;
        const source = readFileSync(filename, "utf8");
        // Alternate versions and patched packages retain their normal resolution.
        if (sha256(source) !== productionHash) return;
        replacements.set(filename, {
          contents: lowerFactory(source, filename, directConfig),
          loader: "js",
          resolveDir: dirname(filename),
          watchFiles: [directEntry, original.path, filename],
        });
      }
      return { path: filename, namespace, warnings: original.warnings };
    });
    builder.onLoad({ filter: /.*/, namespace }, ({ path }) => replacements.get(path));
  },
};
