import { readFileSync } from "node:fs";
import { Session } from "node:inspector/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseSync } from "@babel/core";
import { packageRoot } from "../build/index.mjs";

/**
 * What the derived Yoga module costs a lazily compiling engine, measured on the host.
 *
 * Hermes on Roku compiles a function on its first call, in time that grows with the
 * code it contains and with the bindings of every enclosing function scope. V8's
 * precise coverage names the functions a run entered; the module's syntax tree
 * gives each one's own code size (nested functions excluded) and the number of
 * bindings in the function scopes around it. Module-level bindings do not count:
 * the Roku build emits the channel as a script, where they are properties of the
 * global object.
 */
export const yogaDerivedFile = "src/layout/yogaAssembly.inlined.mjs";

/** A standard layout: a settings-like tree with styles, a measured leaf and every read. */
export function standardLayout(lib, constants = { LTR: 1 }) {
  const config = lib.Config.create();
  config.setPointScaleFactor(0);
  config.setUseLegacyStretchBehaviour(true);
  const nodes = [];
  let measured;
  const make = (parent, index) => {
    const node = lib.Node.createWithConfig(config);
    nodes.push(node);
    if (parent) parent.insertChild(node, index);
    return node;
  };
  const root = make(null, 0);
  root.setFlexDirection(0);
  root.setWidth(1920);
  root.setHeight(1080);
  root.setPadding(8, 24);
  root.setGap(1, 8);
  for (let row = 0; row < 6; row++) {
    const line = make(root, row);
    line.setFlexDirection(2);
    line.setAlignItems(2);
    line.setMargin(3, 6);
    line.setFlexGrow(row % 2);
    line.setFlexShrink(1);
    line.setFlexBasisAuto();
    line.setWidthPercent(100);
    line.setHeight(60);
    line.setMinHeight(40);
    line.setPositionType(row === 5 ? 2 : 1);
    line.setPosition(0, 4);
    for (let cell = 0; cell < 3; cell++) {
      const leaf = make(line, cell);
      leaf.setFlex(1);
      leaf.setBorder(8, 1);
      leaf.setMaxWidth(600);
      leaf.setAspectRatio(cell === 2 ? 1.5 : Number.NaN);
      if (cell === 0) {
        measured ??= leaf;
        leaf.setMeasureFunc(
          lib.MeasureCallback.implement({
            measure: (width, widthMode) => ({
              width: widthMode === 0 ? 180.5 : Math.min(width, 180.5),
              height: 24,
            }),
          }),
        );
      }
    }
  }
  root.calculateLayout(1920, 1080, constants.LTR);
  const reads = [];
  for (const node of nodes) {
    const box = node.getComputedLayout();
    reads.push(box.left, box.top, box.width, box.height, node.getComputedWidth());
    reads.push(node.getComputedPadding(0), node.getComputedBorder(0), node.getChildCount());
  }
  root.getChild(0).getChild(0);
  measured.markDirty();
  root.calculateLayout(1920, 1080, constants.LTR);
  const result = { nodes: nodes.length, reads };
  for (const node of nodes.slice().reverse()) {
    const parent = node.getParent();
    if (parent) parent.removeChild(node);
    lib.Node.destroy(node);
  }
  lib.Config.destroy(config);
  return result;
}

function functionTable(code) {
  const ast = parseSync(code, { sourceType: "module", babelrc: false, configFile: false });
  const functions = [];
  const walk = (node, ancestors) => {
    if (!node || typeof node.type !== "string") return;
    const isFunction = /Function|ClassMethod|ObjectMethod|ClassPrivateMethod/.test(node.type);
    let me = ancestors.at(-1);
    if (isFunction) {
      me = {
        node,
        start: node.start,
        end: node.end,
        parent: ancestors.at(-1),
        kids: [],
        names: new Set(),
        literals: 0,
      };
      me.parent?.kids.push(me);
      functions.push(me);
      for (const param of node.params ?? []) collectNames(param, me.names);
      if (node.type === "FunctionExpression" && node.id) me.names.add(node.id.name);
    }
    if (node.type === "VariableDeclaration" && me)
      for (const declarator of node.declarations) collectNames(declarator.id, me.names);
    if (node.type === "FunctionDeclaration" && node.id && ancestors.at(-1))
      ancestors.at(-1).names.add(node.id.name);
    if (node.type === "ClassDeclaration" && node.id && ancestors.at(-1))
      ancestors.at(-1).names.add(node.id.name);
    if ((node.type === "StringLiteral" || node.type === "TemplateElement") && me)
      me.literals += node.end - node.start;
    if (node.type === "CatchClause" && node.param && me) collectNames(node.param, me.names);
    const next = isFunction ? [...ancestors, me] : ancestors;
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) for (const child of value) walk(child, next);
      else if (value && typeof value.type === "string") walk(value, next);
    }
  };
  walk(ast.program, [undefined]);
  return functions;
}

function collectNames(pattern, names) {
  if (!pattern) return;
  switch (pattern.type) {
    case "Identifier":
      names.add(pattern.name);
      break;
    case "ObjectPattern":
      for (const property of pattern.properties)
        collectNames(property.type === "RestElement" ? property.argument : property.value, names);
      break;
    case "ArrayPattern":
      for (const element of pattern.elements) collectNames(element, names);
      break;
    case "AssignmentPattern":
      collectNames(pattern.left, names);
      break;
    case "RestElement":
      collectNames(pattern.argument, names);
      break;
  }
}

/** Bytes of a function's own text: nested functions excluded. */
function ownBytes(record) {
  return record.end - record.start - record.kids.reduce((sum, kid) => sum + kid.end - kid.start, 0);
}
/** Bytes of its own code: the text of its own string literals, which are data, excluded. */
function codeBytes(record) {
  return ownBytes(record) - record.literals;
}

/** Bindings of the function scopes around a function: what its first call copies. */
function inheritedBindings(record) {
  let count = 0;
  for (let outer = record.parent; outer; outer = outer.parent) count += outer.names.size;
  return count;
}

/**
 * Loads the derived Yoga module, instantiates it, runs {@link standardLayout} and
 * reports what ran, in three phases: module evaluation with instantiation, the
 * first layout, and the sum.
 */
export async function measureYogaFirstCalls({
  file = resolve(packageRoot, yogaDerivedFile),
  arenaBytes = 2 * 1024 * 1024,
} = {}) {
  const code = readFileSync(file, "utf8");
  const table = functionTable(code);
  const url = pathToFileURL(file).href + "?first-calls=" + Math.random().toString(36).slice(2);
  const session = new Session();
  session.connect();
  try {
    await session.post("Profiler.enable");
    await session.post("Profiler.startPreciseCoverage", { callCount: true, detailed: false });
    const entered = new Set();
    const take = async () => {
      const { result } = await session.post("Profiler.takePreciseCoverage");
      const found = [];
      for (const script of result) {
        if (script.url !== url) continue;
        for (const { ranges } of script.functions) {
          const { count, startOffset, endOffset } = ranges[0];
          if (!count) continue;
          let best;
          for (const candidate of table)
            if (
              candidate.end === endOffset &&
              (!best ||
                Math.abs(candidate.start - startOffset) < Math.abs(best.start - startOffset))
            )
              best = candidate;
          // The module's own top level has no function record.
          if (!best) continue;
          if (!entered.has(best)) {
            entered.add(best);
            found.push(best);
          }
        }
      }
      return found;
    };
    const { default: loadYoga } = await import(url);
    const lib = loadYoga({ INITIAL_MEMORY: arenaBytes });
    const evaluated = await take();
    standardLayout(lib);
    const laidOut = await take();
    const summary = (list) => ({
      functions: list.length,
      bytes: list.reduce((sum, record) => sum + codeBytes(record), 0),
      bytesWithData: list.reduce((sum, record) => sum + ownBytes(record), 0),
      maxInheritedBindings: Math.max(0, ...list.map(inheritedBindings)),
      inheritedBindingCopies: list.reduce((sum, record) => sum + inheritedBindings(record), 0),
    });
    return {
      sourceBytes: code.length,
      evaluation: summary(evaluated),
      firstLayout: summary(laidOut),
      total: summary([...evaluated, ...laidOut]),
    };
  } finally {
    session.disconnect();
  }
}

if (import.meta.main) {
  console.log(JSON.stringify(await measureYogaFirstCalls(), null, 2));
}
