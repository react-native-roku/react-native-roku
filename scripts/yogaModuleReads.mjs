import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseSync, transformFromAstSync, types as t } from "@babel/core";
import { packageRoot } from "../build/index.mjs";
import { standardLayout, yogaDerivedFile } from "./yogaFirstCalls.mjs";

/**
 * How often a layout reads module-level bindings from inside the derived Yoga module's
 * functions, counted by running the module.
 *
 * The Roku build emits the channel as a script, where a module-level `var` or function is
 * a property of the global object, and a read of it is a lookup by name in a table of
 * thousands of entries. A function's own variables are registers. The asm code reads the
 * heap views (`J[a>>2]`) and calls other asm functions constantly, so how often it reads
 * a module-level binding is a property of the file that a count can measure and a clock
 * on the host cannot: V8 and Hermes on a development machine cache the lookup well, and
 * Roku's CPUs do not.
 *
 * Reads of a function's own variables are not counted. The copy of a binding that a
 * function makes when it is called is one read, as it should be.
 */
export function countModuleReads({
  file = resolve(packageRoot, yogaDerivedFile),
  layouts = 1,
  arenaBytes = 2 * 1024 * 1024,
} = {}) {
  const source = readFileSync(file, "utf8").replace(
    "export default function loadYoga",
    "function loadYoga",
  );
  const ast = parseSync(source, { sourceType: "script", babelrc: false, configFile: false });
  const kinds = { heapViews: 0, functions: 0, other: 0 };
  const views = new Set("FGHIJKLMNO".split(""));
  const instrumented = transformFromAstSync(ast, source, {
    babelrc: false,
    configFile: false,
    compact: true,
    plugins: [
      () => ({
        visitor: {
          Program(program) {
            program.traverse({
              Identifier(id) {
                if (!id.isReferencedIdentifier()) return;
                const name = id.node.name;
                const binding = id.scope.getBinding(name);
                if (!binding || binding.scope !== program.scope) return;
                // Module-level code runs once; only functions' reads repeat.
                if (!id.findParent((parent) => parent.isFunction())) return;
                const kind = binding.path.isFunctionDeclaration()
                  ? "functions"
                  : views.has(name.replace(/^\$/, ""))
                    ? "heapViews"
                    : "other";
                id.replaceWith(
                  t.sequenceExpression([
                    t.callExpression(t.identifier("$count"), [t.stringLiteral(kind)]),
                    t.identifier(name),
                  ]),
                );
                id.skip();
              },
            });
          },
        },
      }),
    ],
  }).code;
  const load = new Function("$count", "console", `${instrumented};return loadYoga`)(
    (kind) => void kinds[kind]++,
    console,
  );
  const lib = load({ INITIAL_MEMORY: arenaBytes });
  standardLayout(lib);
  for (const key of Object.keys(kinds)) kinds[key] = 0;
  for (let i = 0; i < layouts; i++) standardLayout(lib);
  return { ...kinds, total: kinds.heapViews + kinds.functions + kinds.other };
}

if (import.meta.main) {
  console.log(JSON.stringify(countModuleReads(), null, 2));
}
