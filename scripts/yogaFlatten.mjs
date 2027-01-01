// The second half of scripts/derive-yoga.mjs: turns the vendored Yoga build's nesting
// into module-level code and replaces its embind layer with direct calls.
//
// The vendored file is Emscripten's asm.js output. Its 260 asm functions are declared
// inside one function (Ma) that sits inside another (instantiate) inside the module
// loader, and a JavaScript runtime (embind) registers about 100 methods when the module loads, by
// running a 6 KB straight-line function, and builds a marshalling closure for each.
//
// Hermes on Roku compiles a function when it is first called and copies the bindings of
// every enclosing function scope as it does. That made each of the 237 first calls of
// a layout pay for about 470 bindings, and loading the module run 25 KB of code. Here the
// asm functions become module-level declarations, so they inherit no function scope, and
// the registration is replaced by classes whose methods call the asm function behind each
// registered method. Which function that is comes from running the vendored build once
// and reading what it registered, so no table index is written by hand.
import { runInNewContext } from "node:vm";
import { parseSync, transformSync, types as t } from "@babel/core";

// The layout code's whole surface (src/layout/yoga.ts YogaNode and YogaConfig; the
// build/yoga-flat.test.mjs test compares these lists to those interfaces).
export const yogaNodeMethods = [
  "reset",
  "copyStyle",
  "setPositionType",
  "setPosition",
  "setPositionPercent",
  "setAlignContent",
  "setAlignItems",
  "setAlignSelf",
  "setFlexDirection",
  "setFlexWrap",
  "setJustifyContent",
  "setMargin",
  "setMarginPercent",
  "setMarginAuto",
  "setOverflow",
  "setDisplay",
  "setFlex",
  "setFlexBasisAuto",
  "setFlexBasis",
  "setFlexBasisPercent",
  "setFlexGrow",
  "setFlexShrink",
  "setWidth",
  "setWidthPercent",
  "setWidthAuto",
  "setHeight",
  "setHeightPercent",
  "setHeightAuto",
  "setMinWidth",
  "setMinWidthPercent",
  "setMinHeight",
  "setMinHeightPercent",
  "setMaxWidth",
  "setMaxWidthPercent",
  "setMaxHeight",
  "setMaxHeightPercent",
  "setAspectRatio",
  "setBorder",
  "setPadding",
  "setPaddingPercent",
  "setGap",
  "insertChild",
  "removeChild",
  "getChildCount",
  "getChild",
  "getParent",
  "setMeasureFunc",
  "unsetMeasureFunc",
  "markDirty",
  "isDirty",
  "calculateLayout",
  "getComputedLayout",
  "getComputedWidth",
  "getComputedPadding",
  "getComputedBorder",
];
export const yogaConfigMethods = ["setPointScaleFactor", "setUseLegacyStretchBehaviour"];

const shapeError = (what) => Error(`The Yoga build changed shape: ${what}`);

/**
 * Runs the vendored build once with its embind imports recorded, and reads back what it
 * registered: each class's methods with the asm function behind them and their types,
 * the static functions, and the field offsets of the value objects.
 */
export function captureYogaBindings(source) {
  const hook = "b={a:Ob};";
  const footer = "export default loadYoga;";
  if (source.split(hook).length !== 2 || source.split(footer).length !== 2)
    throw shapeError("the embind imports");
  const calls = [];
  const sandbox = {
    console,
    $rnrTrace(imports) {
      const traced = {};
      for (const [name, value] of Object.entries(imports))
        traced[name] =
          typeof value === "function"
            ? function (...args) {
                calls.push([name, args]);
                return value.apply(this, args);
              }
            : value;
      return traced;
    },
  };
  runInNewContext(source.replace(hook, "b={a:$rnrTrace(Ob)};").replace(footer, ""), sandbox);
  const lib = sandbox.loadYoga({ INITIAL_MEMORY: 2 * 1024 * 1024 });
  const bytes = lib.HEAPU8,
    words = lib.HEAP32,
    table = lib.asm.I;
  const text = (address) => {
    let result = "";
    while (bytes[address]) result += String.fromCharCode(bytes[address++]);
    return result;
  };
  const fnName = (index) => {
    const fn = table[index];
    if (typeof fn !== "function" || !fn.name) throw shapeError(`table entry ${index}`);
    return fn.name;
  };
  const types = new Map();
  const classes = new Map();
  const bindings = { methods: {}, statics: {}, fields: {} };
  const typeIds = (address, count) =>
    Array.from({ length: count }, (_, i) => words[(address >> 2) + i]);
  const registered = [];
  for (const [kind, args] of calls) {
    if (kind === "g") {
      // class: raw type, pointer, const pointer, ..., name at index 10
      const name = text(args[10]);
      classes.set(args[0], name);
      types.set(args[0], name);
      types.set(args[1], name + "*");
      types.set(args[2], name + " const*");
      bindings.methods[name] ??= {};
      bindings.statics[name] ??= {};
    } else if (kind === "l" || ["D", "C", "e", "n", "o", "B"].includes(kind))
      types.set(args[0], text(args[1]));
    else if (kind === "b") {
      // class function: class, name, argument count, argument types, signature, invoker, context
      const [owner, name, count, typeList, , , context] = args;
      const virtual = words[(context >> 2) + 1] !== 0;
      registered.push(() => {
        bindings.methods[classes.get(owner)][text(name)] = {
          fn: virtual ? undefined : fnName(words[context >> 2]),
          types: typeIds(typeList, count).map((id) => types.get(id)),
        };
      });
    } else if (kind === "d") {
      // static function: class, name, argument count, argument types, signature, invoker, function
      const [owner, name, count, typeList, , , fn] = args;
      registered.push(() => {
        bindings.statics[classes.get(owner)][text(name)] = {
          fn: fnName(fn),
          types: typeIds(typeList, count).map((id) => types.get(id)),
        };
      });
    } else if (kind === "i") {
      // value object field: type, name, getter type, signature, getter, getter context
      const [owner, name, , , , getterContext] = args;
      registered.push(() => {
        (bindings.fields[types.get(owner)] ??= []).push({
          name: text(name),
          offset: words[getterContext >> 2],
        });
      });
    }
  }
  for (const resolve of registered) resolve();
  return bindings;
}

const isFunction = (node, name) => t.isFunctionDeclaration(node) && node.id.name === name;
const identifier = /^[A-Za-z_$][\w$]*$/;
const letters = "abcdefgh";

function argument(type, name) {
  switch (type) {
    case "int":
    case "unsigned int":
    case "float":
    case "double":
      return name;
    case "bool":
      return `${name}?1:0`;
    // A reference or a pointer to another node or a config.
    case "Node":
    case "Node*":
    case "Config":
    case "Config*":
      return `${name}.N`;
  }
  throw shapeError(`argument type ${type}`);
}

function method(name, { fn, types }, owner) {
  if (!fn || !identifier.test(fn)) throw shapeError(`${owner}.${name} is virtual`);
  const [result, self, ...inputs] = types;
  if (self !== `${owner}*` && self !== `${owner} const*`)
    throw shapeError(`${owner}.${name} has no receiver`);
  const params = inputs.map((_, i) => letters[i]);
  // Methods that take and return numbers share one function body per argument count:
  // Hermes compiles a body once however many methods use it, and a body that ran early
  // is not compiled again at the first call of another method. The asm functions coerce
  // their arguments, which turns a boolean into 0 or 1 and a node into its address
  // through valueOf; an unsigned result is a count that fits in an int.
  const plain = ["int", "unsigned int", "float", "double", "bool", "Node", "Node*", "Config*"];
  if (
    ["void", "int", "unsigned int", "float", "double"].includes(result) &&
    inputs.every((type) => plain.includes(type))
  )
    return { name, shared: `$rnrCall${inputs.length}(${fn})` };
  const call = `${fn}(this.N${inputs.map((type, i) => "," + argument(type, params[i])).join("")})`;
  let body;
  switch (result) {
    case "void":
      body = call;
      break;
    case "int":
    case "float":
    case "double":
      body = `return ${call}`;
      break;
    case "unsigned int":
      body = `return ${call}>>>0`;
      break;
    case "bool":
      body = `return !!${call}`;
      break;
    case "Node*":
      body = `var r=${call};return r?new $rnrNode(r):null`;
      break;
    default:
      throw shapeError(`${owner}.${name} returns ${result}`);
  }
  return { name, member: `${name}(${params.join(",")}){${body}}` };
}

/** The class body's methods, then the shared-body methods assigned to the prototype. */
function classSource(owner, methods) {
  const members = methods.map(({ member }) => member ?? "").join("");
  const shared = methods
    .filter(({ shared }) => shared)
    .map(({ name, shared }) => `$rnr${owner}.prototype.${name}=${shared};`);
  return `class $rnr${owner}{constructor(a){this.N=a;this.L=this}valueOf(){return this.N}${members}}${shared.join("")}`;
}

function staticFunction(owner, name, bindings, declared) {
  const { fn, types } = bindings.statics[owner]?.[name] ?? {};
  if (!fn || !identifier.test(fn)) throw shapeError(`${owner}.${name} is missing`);
  const [result, ...inputs] = types;
  const params = inputs.map((_, i) => letters[i]);
  const call = `${fn}(${inputs.map((type, i) => argument(type, params[i])).join(",")})`;
  const body = result === "void" ? call : `return new $rnr${result.slice(0, -1)}(${call})`;
  return `function ${declared}(${params.join(",")}){${body}}`;
}

/** The value of a constant integer expression of `a`, `b` such as `(a+228)>>2`. */
function evaluate(node, scope) {
  if (t.isNumericLiteral(node)) return node.value;
  if (t.isIdentifier(node) && node.name in scope) return scope[node.name];
  if (t.isBinaryExpression(node)) {
    const left = evaluate(node.left, scope),
      right = evaluate(node.right, scope);
    if (node.operator === "+") return left + right;
    if (node.operator === ">>") return left >> right;
    if (node.operator === "|") return left | right;
  }
  if (t.isParenthesizedExpression(node)) return evaluate(node.expression, scope);
  throw shapeError("a field offset");
}

/**
 * The code of the Layout getter: the asm function copies six floats from the Yoga node
 * into doubles. The same reads, without the copy and the call, make the same object.
 */
function layoutReader(byName, bindings) {
  const declaration = byName.get(bindings.methods.Node?.getComputedLayout?.fn);
  if (!declaration) throw shapeError("the Layout getter");
  const reads = [];
  for (const statement of declaration.body.body) {
    const expression = t.isExpressionStatement(statement) && statement.expression;
    if (!t.isAssignmentExpression(expression, { operator: "=" })) continue;
    const { left, right } = expression;
    if (
      t.isMemberExpression(left) &&
      t.isIdentifier(left.object, { name: "O" }) &&
      t.isMemberExpression(right) &&
      t.isIdentifier(right.object, { name: "N" })
    )
      reads.push({
        to: evaluate(left.property, { a: 0 }) * 8,
        from: evaluate(right.property, { b: 0 }) * 4,
      });
  }
  const fields = bindings.fields.Layout;
  if (!fields || reads.length !== fields.length) throw shapeError("the Layout fields");
  const entries = fields.map(({ name, offset }) => {
    const read = reads.find(({ to }) => to === offset);
    if (!read) throw shapeError(`the Layout field ${name}`);
    return `${name}:N[(a+${read.from})>>2]`;
  });
  return `getComputedLayout(){var a=J[this.N>>2];return{${entries.join(",")}}}`;
}

// What an embind build needs from its host and a layout does not: an import the asm still
// names but only a binding invoker, an emval handle or a wrapper class calls.
const imports = {
  f: "$rnrAbort",
  x: "$rnrResizeHeap",
  y: "$rnrCopyMemory",
  z: "$rnrWrite",
  A: "$rnrStatus52",
  v: "$rnrStatus70",
  w: "$rnrNothing",
};

const runtime = `
var $rnrOutput=[null,[],[]],$rnrMeasures,$rnrKnownYogaSizes,$rnrDefaultEdges,$rnrLib;
function $rnrNothing(){}
function $rnrUnsupported(){throw Error("This Yoga module has no embind runtime")}
function $rnrStatus52(){return 52}
function $rnrStatus70(){return 70}
function $rnrAbort(){var a="Aborted()";console.warn(a);throw Error(a+". Build with -sASSERTIONS for more info.")}
function $rnrCopyMemory(a,b,c){K.copyWithin(a,b,b+c)}
function $rnrText(a){for(var b="",c=0;;){var d=a[c++];if(!d)break;if(d&128){var e=a[c++]&63;if(192==(d&224))b+=String.fromCharCode((d&31)<<6|e);else{var f=a[c++]&63;d=224==(d&240)?(d&15)<<12|e<<6|f:(d&7)<<18|e<<12|f<<6|a[c++]&63;65536>d?b+=String.fromCharCode(d):(d-=65536,b+=String.fromCharCode(55296|d>>10,56320|d&1023))}}else b+=String.fromCharCode(d)}return b}
function $rnrWrite(a,b,c,d){for(var e=0,f=0;f<c;f++){var g=M[b>>2],h=M[b+4>>2];b+=8;for(var i=0;i<h;i++){var j=K[g+i],k=$rnrOutput[a];0===j||10===j?((1===a?console.log:console.warn).call(console,$rnrText(k)),k.length=0):k.push(j)}e+=h}M[d>>2]=e;return 0}
function $rnrCall0(f){return function(){return f(this.N)}}
function $rnrCall1(f){return function(a){return f(this.N,a)}}
function $rnrCall2(f){return function(a,b){return f(this.N,a,b)}}
function $rnrCall3(f){return function(a,b,c){return f(this.N,a,b,c)}}
function $rnrPublish(){$rnrLib.HEAP32=J;$rnrLib.HEAPU8=K}
function $rnrResizeHeap(a){var b=K.length;a>>>=0;if(2147483648<a)return!1;for(var c=1;4>=c;c*=2){var d=b*(1+.2/c);d=Math.min(d,a+100663296);d=Math.max(a,d);d=Math.min(2147483648,d+(65536-d%65536)%65536);try{Ka(d-G.byteLength+65535>>>16);$rnrPublish();return!0}catch(e){}}return!1}
`;

export function flattenYoga(code, source) {
  const bindings = captureYogaBindings(source);
  return transformSync(code, {
    ast: false,
    babelrc: false,
    configFile: false,
    sourceType: "module",
    generatorOpts: { compact: true, comments: true, jsescOption: { minimal: true } },
    plugins: [
      () => ({
        visitor: {
          Program(program) {
            restructure(program, bindings);
            program.stop();
          },
        },
      }),
    ],
  }).code;
}

/**
 * Keeps the module-level bindings that asm code reads most in registers.
 *
 * In the Roku build the module's declarations are properties of the global object, so
 * each read of a heap view (`J[a>>2]`), of Math.fround or of a scratch view is a lookup
 * by name in a table of thousands of entries. A layout of 350 nodes made 760,000 such
 * reads, three quarters of them of the heap views. A function that reads a binding often
 * copies it into a local variable of the same name when it is called, and the read
 * becomes a register read. The module-level binding takes the name `$` plus its old name.
 *
 * Only bindings that no asm function assigns qualify. The heap views are assigned when
 * the heap grows, which happens inside a call. After each call that may reach the grow
 * function, a function that holds views copies them again; which calls those are comes
 * from the call graph, with a call through the function table counted as a call to every
 * function in it and the measure entry, which calls JavaScript, counted as a grower.
 */
export const aliasMinimumReads = 2;

function aliasHotBindings(program, { functions, table, growImport, measureEntry }) {
  const scope = program.scope;
  const names = new Set(functions.map((fn) => fn.id.name));
  const tableName = table.declarations[0].id.name;
  const tableTargets = table.declarations[0].init.elements
    .filter((element) => t.isIdentifier(element) && names.has(element.name))
    .map((element) => element.name);
  const views = new Set(["H", "I", "J", "K", "L", "M", "N", "O"]);
  // A binding of module level, whichever name a rename gave it.
  const isModule = (path, name) => path.scope.getBinding(name) === scope.getBinding(name);
  const isTable = (node) =>
    t.isMemberExpression(node, { computed: true }) &&
    t.isIdentifier(node.object) &&
    node.object.name.replace(/^\$/, "") === tableName;
  // Ka grows the memory and assigns the views; it is not code a layout runs.
  const grow = program
    .get("body")
    .find((path) => path.isFunctionDeclaration() && path.node.id.name === "Ka");
  if (!grow) throw shapeError("the grow function");
  const asm = program
    .get("body")
    .filter(
      (path) => path.isFunctionDeclaration() && names.has(path.node.id.name) && path !== grow,
    );

  // The call graph, and the bindings an asm function assigns.
  const assigned = new Set();
  const calls = new Map();
  for (const path of asm) {
    const direct = new Set();
    let indirect = false;
    path.traverse({
      CallExpression(call) {
        const callee = call.node.callee;
        if (t.isIdentifier(callee) && isModule(call, callee.name)) {
          if (names.has(callee.name)) direct.add(callee.name);
          else if (
            t.isIdentifier(scope.getBinding(callee.name)?.path.node.init, { name: growImport })
          )
            direct.add(growImport);
        } else if (isTable(callee)) indirect = true;
      },
      "AssignmentExpression|UpdateExpression"(update) {
        const target = update.node.left ?? update.node.argument;
        if (t.isIdentifier(target) && isModule(update, target.name)) assigned.add(target.name);
      },
    });
    calls.set(path.node.id.name, { direct, indirect });
  }
  const growers = new Set([measureEntry]);
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, { direct, indirect }] of calls) {
      if (growers.has(name)) continue;
      if (
        [...direct].some((callee) => growers.has(callee) || callee === growImport) ||
        (indirect && tableTargets.some((target) => growers.has(target)))
      ) {
        growers.add(name);
        changed = true;
      }
    }
  }
  const indirectGrows = tableTargets.some((target) => growers.has(target));

  // The grow function assigns the views and a few more. Those others stay where they are.
  grow.traverse({
    AssignmentExpression(update) {
      const target = update.node.left;
      if (t.isIdentifier(target) && isModule(update, target.name) && !views.has(target.name))
        assigned.add(target.name);
    },
  });
  const eligible = new Set(
    Object.entries(scope.bindings)
      .filter(
        ([name, binding]) =>
          t.isVariableDeclarator(binding.path.node) && !assigned.has(name) && !names.has(name),
      )
      .map(([name]) => name),
  );

  // Which bindings each function reads often enough to copy.
  const chosenBy = new Map();
  for (const path of asm) {
    // The measure entry calls JavaScript, which can run anything, including an
    // allocation that grows the memory, in the middle of its own body.
    if (path.node.id.name === measureEntry) continue;
    const reads = new Map();
    path.traverse({
      Identifier(id) {
        const name = id.node.name;
        if (eligible.has(name) && id.isReferencedIdentifier() && isModule(id, name))
          reads.set(name, (reads.get(name) ?? 0) + 1);
      },
    });
    const chosen = [...reads]
      .filter(([, count]) => count >= aliasMinimumReads)
      .map(([name]) => name);
    if (chosen.length) chosenBy.set(path, chosen);
  }

  // The module-level binding takes the name `$` plus its own; each function that copies it
  // calls the copy by the old name, so its text does not change.
  for (const name of new Set([...chosenBy.values()].flat())) scope.rename(name, "$" + name);
  for (const [path, chosen] of chosenBy) {
    const mine = new Set(chosen.map((name) => "$" + name));
    path.traverse({
      Identifier(id) {
        if (mine.has(id.node.name) && isModule(id, id.node.name))
          id.node.name = id.node.name.slice(1);
      },
    });
    const refresh = chosen.filter((name) => views.has(name));
    let temp;
    if (refresh.length)
      path.traverse({
        CallExpression(call) {
          if (call.node.refreshes) return;
          const callee = call.node.callee;
          const grows = t.isIdentifier(callee)
            ? growers.has(callee.name) ||
              t.isIdentifier(scope.getBinding(callee.name)?.path.node.init, { name: growImport })
            : isTable(callee) && indirectGrows;
          if (!grows) return;
          call.node.refreshes = true;
          const copies = refresh.map((name) =>
            t.assignmentExpression("=", t.identifier(name), t.identifier("$" + name)),
          );
          if (call.parentPath.isExpressionStatement())
            call.replaceWith(t.sequenceExpression([call.node, ...copies]));
          else {
            temp ??= path.scope.generateUidIdentifier("t");
            call.replaceWith(
              t.sequenceExpression([
                t.assignmentExpression("=", t.cloneNode(temp), call.node),
                ...copies,
                t.cloneNode(temp),
              ]),
            );
          }
        },
      });
    const declarators = chosen.map((name) =>
      t.variableDeclarator(t.identifier(name), t.identifier("$" + name)),
    );
    if (temp) declarators.push(t.variableDeclarator(t.cloneNode(temp)));
    path.node.body.body.unshift(t.variableDeclaration("var", declarators));
  }
  scope.crawl();
}

function declaredNames(statement) {
  if (t.isFunctionDeclaration(statement) || t.isClassDeclaration(statement))
    return [statement.id.name];
  if (t.isVariableDeclaration(statement))
    return statement.declarations.flatMap((declarator) =>
      t.isIdentifier(declarator.id) ? [declarator.id.name] : [],
    );
  return [];
}

function statementsOf(text) {
  return parseSync(text, { sourceType: "module", babelrc: false, configFile: false }).program.body;
}

function restructure(program, bindings) {
  let instantiate;
  program.traverse({
    FunctionExpression(path) {
      if (path.node.id?.name === "instantiate") {
        instantiate = path.node;
        path.stop();
      }
    },
  });
  if (!instantiate) throw shapeError("the asm instantiation function");
  const outer = instantiate.body.body;
  const maIndex = outer.findIndex((s) => isFunction(s, "Ma"));
  const last = outer.at(-1);
  if (
    maIndex < 0 ||
    !t.isReturnStatement(last) ||
    !t.isCallExpression(last.argument) ||
    !t.isIdentifier(last.argument.callee, { name: "Ma" })
  )
    throw shapeError("the asm module function");

  // The base64 table and decoder, the data segments, the scratch views and their
  // helpers stay as they are. Only the table-builder helper (c) goes.
  const helpers = outer.slice(0, maIndex).filter((s) => !isFunction(s, "c"));

  const heapViews = ["F", "G", "H", "I", "J", "K", "L", "M", "N", "O"];
  const imported = [];
  const constants = [];
  const asmFunctions = [];
  let table;
  for (const statement of outer[maIndex].body.body) {
    if (t.isFunctionDeclaration(statement)) {
      asmFunctions.push(statement);
      continue;
    }
    // F.grow=Ka; e=K; p(q); return {...exports}
    if (t.isExpressionStatement(statement) || t.isReturnStatement(statement)) continue;
    const declarator = t.isVariableDeclaration(statement) && statement.declarations[0];
    if (!declarator || !t.isIdentifier(declarator.id)) throw shapeError("a module statement");
    const { init } = declarator;
    const name = declarator.id.name;
    // var E=q.a; var F=E.a; var G=F.buffer; and the views over G, all set at load.
    if (name === "E" || heapViews.includes(name)) continue;
    if (t.isMemberExpression(init) && t.isIdentifier(init.object, { name: "E" })) {
      imported.push({ statement, letter: init.property.name });
    } else if (name === "Ea" && t.isCallExpression(init)) {
      if (!t.isArrayExpression(init.arguments[0])) throw shapeError("the function table");
      table = t.variableDeclaration("var", [
        t.variableDeclarator(declarator.id, init.arguments[0]),
      ]);
    } else constants.push(statement);
  }
  if (!table) throw shapeError("the function table");
  // The import object's members b through D; its member a is the memory.
  const calls = imported;
  if (calls.length !== 29) throw shapeError("the imports");

  // Registration: the two static initializers that call the embind imports.
  const byName = new Map(asmFunctions.map((fn) => [fn.id.name, fn]));
  const lc = byName.get("Lc");
  if (!lc) throw shapeError("the static constructors");
  const registrars = ["Jc", "tc"];
  for (const name of registrars) {
    const index = lc.body.body.findIndex(
      (s) =>
        t.isExpressionStatement(s) &&
        t.isCallExpression(s.expression) &&
        t.isIdentifier(s.expression.callee, { name }) &&
        s.expression.arguments.length === 0,
    );
    if (!byName.has(name) || index < 0) throw shapeError(`the ${name} registration`);
    lc.body.body.splice(index, 1);
  }
  const entries = table.declarations[0].init.elements;
  for (const element of entries)
    if (t.isIdentifier(element) && registrars.includes(element.name)) element.name = "Xa";
  const functions = asmFunctions.filter((fn) => !registrars.includes(fn.id.name));

  // The measure function: Node::setMeasureFunc stores a C++ wrapper that calls back into
  // JavaScript through emval, and installs the asm's global measure entry with
  // YGNodeSetMeasureFunc. Install the entry directly and have it call the JavaScript
  // object the node was given.
  const setMeasure = byName.get(bindings.methods.Node?.setMeasureFunc?.fn);
  const install = setMeasure?.body.body.at(-1);
  if (
    !t.isExpressionStatement(install) ||
    !t.isCallExpression(install.expression) ||
    !t.isIdentifier(install.expression.callee) ||
    !t.isNumericLiteral(install.expression.arguments[1])
  )
    throw shapeError("Node::setMeasureFunc");
  const setMeasureEntry = install.expression.callee.name;
  const entrySlot = install.expression.arguments[1].value;
  const entryName = entries[entrySlot]?.name;
  const entry = byName.get(entryName);
  if (!entry || entry.params.length !== 6) throw shapeError("the measure entry");
  functions[functions.indexOf(entry)] = statementsOf(
    `function ${entryName}(a,b,c,d,e,f){a=a|0;b=b|0;c=Q(c);d=d|0;e=Q(e);f=f|0;` +
      `var g=$rnrMeasures.get(J[b>>2]).measure(c,d,e,f);N[a>>2]=g.width;N[(a+4)>>2]=g.height}`,
  )[0];

  const nodeMethods = yogaNodeMethods.map((name) => {
    const registered = bindings.methods.Node?.[name];
    if (!registered) throw shapeError(`Node.${name} is not registered`);
    if (name === "getComputedLayout") return { name, member: layoutReader(byName, bindings) };
    if (name === "setMeasureFunc")
      return {
        name,
        member: `setMeasureFunc(a){${setMeasureEntry}(J[this.N>>2],${entrySlot});$rnrMeasures.set(this.N,a)}`,
      };
    if (name === "unsetMeasureFunc")
      return {
        name,
        member: `unsetMeasureFunc(){$rnrMeasures.delete(this.N);${registered.fn}(this.N)}`,
      };
    return method(name, registered, "Node");
  });
  const configMethods = yogaConfigMethods.map((name) => {
    const registered = bindings.methods.Config?.[name];
    if (!registered) throw shapeError(`Config.${name} is not registered`);
    return method(name, registered, "Config");
  });
  const destroyNode = bindings.statics.Node?.destroy?.fn;
  if (!destroyNode || !identifier.test(destroyNode)) throw shapeError("Node.destroy");
  // Exported by the asm module: _malloc and _free.
  const exported = outer[maIndex].body.body.find((s) => t.isReturnStatement(s))?.argument;
  const exportOf = (key) => {
    const property = exported?.properties.find((p) => p.key.value === key || p.key.name === key);
    if (!t.isIdentifier(property?.value)) throw shapeError("the asm exports");
    return property.value.name;
  };
  const malloc = exportOf("H"),
    free = exportOf("J");
  const wrappers = `
${classSource("Config", configMethods)}
${classSource("Node", nodeMethods)}
${staticFunction("Config", "create", bindings, "$rnrCreateConfig")}
${staticFunction("Config", "destroy", bindings, "$rnrDestroyConfig")}
${staticFunction("Node", "createWithConfig", bindings, "$rnrCreateNode")}
function $rnrDestroyNode(a){$rnrMeasures.delete(a.N);${destroyNode}(a.N)}
function $rnrImplement(a){return a}
export default function loadYoga(a){
var b=a&&a.INITIAL_MEMORY||16777216;
F={buffer:new ArrayBuffer(b/65536*65536),grow:Ka};
G=F.buffer;H=new Int8Array(G);I=new Int16Array(G);J=new Int32Array(G);K=new Uint8Array(G);
L=new Uint16Array(G);M=new Uint32Array(G);N=new Float32Array(G);O=new Float64Array(G);
e=K;Ca=73712;Da=0;
$rnrMeasures=new Map();
RNR_DIRECT:{$rnrKnownYogaSizes=new Map();$rnrDefaultEdges=new Uint8Array(b>>>5)}
p();
Lc();
$rnrLib={Config:{create:$rnrCreateConfig,destroy:$rnrDestroyConfig},Node:{createWithConfig:$rnrCreateNode,destroy:$rnrDestroyNode},MeasureCallback:{implement:$rnrImplement},HEAP32:J,HEAPU8:K,_malloc:${malloc},_free:${free}};
RNR_DIRECT:{$rnrLib.rnrKnownSizes=$rnrKnownYogaSizes;$rnrLib.rnrDefaultEdges=$rnrDefaultEdges}
return $rnrLib}
`;

  for (const { statement, letter } of calls)
    statement.declarations[0].init = t.identifier(imports[letter] ?? "$rnrUnsupported");
  program.node.body = [
    ...helpers,
    ...statementsOf(`var ${heapViews.join(",")};`),
    ...constants,
    ...calls.map(({ statement }) => statement),
    ...functions,
    table,
    ...statementsOf(runtime),
    ...statementsOf(wrappers),
  ];
  program.scope.crawl();

  // Imports that only the registration called need no declaration.
  program.node.body = program.node.body.filter((statement) => {
    if (!calls.some((call) => call.statement === statement)) return true;
    return program.scope.getBinding(statement.declarations[0].id.name)?.referenced;
  });
  program.scope.crawl();

  // Short names keep the repeated scratch and edge table reads compact.
  for (const [from, to] of [
    ["$rnrI32", "$I"],
    ["$rnrF32", "$F"],
    ["$rnrF64", "$D"],
    ["$rnrDefaultEdges", "$E"],
  ])
    if (program.scope.getBinding(from) && !program.scope.hasBinding(to))
      program.scope.rename(from, to);

  aliasHotBindings(program, {
    functions,
    table,
    growImport: imports.x,
    measureEntry: entryName,
  });

  // Nothing may be declared twice, and nothing may be read that is not declared.
  const seen = new Set();
  for (const statement of program.node.body)
    for (const name of declaredNames(statement)) {
      if (seen.has(name)) throw shapeError(`${name} is declared twice`);
      seen.add(name);
    }
  const allowed = new Set([
    "Math",
    "Uint8Array",
    "Int8Array",
    "Int16Array",
    "Int32Array",
    "Uint16Array",
    "Uint32Array",
    "Float32Array",
    "Float64Array",
    "ArrayBuffer",
    "Error",
    "Map",
    "String",
    "NaN",
    "Infinity",
    "console",
    "undefined",
  ]);
  for (const name of Object.keys(program.scope.globals))
    if (!allowed.has(name)) throw shapeError(`${name} is read but not declared`);
}
