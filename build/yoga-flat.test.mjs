import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { packageRoot } from "./index.mjs";
import loadOriginal from "../src/layout/yogaAssembly.mjs";
import {
  measureYogaFirstCalls,
  standardLayout,
  yogaDerivedFile,
} from "../scripts/yogaFirstCalls.mjs";
import { countModuleReads } from "../scripts/yogaModuleReads.mjs";
import loadYoga from "../src/layout/yogaAssembly.inlined.mjs";

// Hermes on Roku compiles each function on its first call, and the cost grows with the
// code the function holds and with the bindings of every function scope around it.
// The vendored Yoga build declared its 260 asm functions inside one function, so each
// of the 237 first calls of a layout copied about 470 bindings, and loading the module
// ran 25 KB of code, most of it embind registering about 100 methods. These caps keep
// the derived file flat and its registration reduced to what the layout code calls.
// The sizes are measured on the host by scripts/yogaFirstCalls.mjs.
const measured = await measureYogaFirstCalls();

test("no Yoga function a layout calls sits inside a large function scope", () => {
  // Before: 468 bindings, 74,654 copies. The asm functions are module-level now.
  assert.ok(
    measured.total.maxInheritedBindings <= 4,
    `a Yoga function inherits ${measured.total.maxInheritedBindings} bindings`,
  );
  assert.ok(
    measured.total.inheritedBindingCopies <= 100,
    `${measured.total.inheritedBindingCopies} binding copies on first calls`,
  );
});

test("loading Yoga runs little code", () => {
  // Before: 24,859 bytes of code in 79 functions, most of it the embind registration
  // (6 KB in one straight-line function) and its runtime. The data tables the module
  // decodes into memory are not counted as code.
  assert.ok(
    measured.evaluation.bytes <= 6_000,
    `${measured.evaluation.bytes} bytes of code run when Yoga loads`,
  );
  assert.ok(
    measured.evaluation.functions <= 12,
    `${measured.evaluation.functions} functions run when Yoga loads`,
  );
});

test("the first layout calls no more code than before", () => {
  // Before: 71,550 bytes in 158 functions. Yoga's own layout code is the same; the
  // embind marshalling around each call is gone.
  assert.ok(measured.firstLayout.bytes <= 71_000, `${measured.firstLayout.bytes} bytes`);
  assert.ok(measured.firstLayout.functions <= 140, `${measured.firstLayout.functions} functions`);
});

test("the module offers the methods the layout code calls, and no more", async () => {
  const source = readFileSync(resolve(packageRoot, "src/layout/yoga.ts"), "utf8");
  const members = (name) => {
    const body = source.match(new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`))?.[1];
    assert.ok(body, `${name} is declared in yoga.ts`);
    return [...body.matchAll(/^ {2}(\w+)\(/gm)].map((match) => match[1]).sort();
  };
  const { default: loadYoga } = await import(
    pathToFileURL(resolve(packageRoot, yogaDerivedFile)).href + "?api=" + Math.random()
  );
  const lib = loadYoga({ INITIAL_MEMORY: 2 * 1024 * 1024 });
  const config = lib.Config.create();
  const node = lib.Node.createWithConfig(config);
  const own = (value) =>
    Object.getOwnPropertyNames(Object.getPrototypeOf(value))
      // valueOf makes a node its address where a method takes a node argument.
      .filter(
        (name) => !["constructor", "valueOf"].includes(name) && typeof value[name] === "function",
      )
      .sort();
  assert.deepEqual(own(node), members("YogaNode"));
  assert.deepEqual(own(config), members("YogaConfig"));
  lib.Node.destroy(node);
  lib.Config.destroy(config);
});

test("a standard layout reads the same numbers on every load", async () => {
  const { default: loadYoga } = await import(
    pathToFileURL(resolve(packageRoot, yogaDerivedFile)).href + "?repeat=" + Math.random()
  );
  const first = standardLayout(loadYoga({ INITIAL_MEMORY: 2 * 1024 * 1024 }));
  const second = standardLayout(loadYoga({ INITIAL_MEMORY: 2 * 1024 * 1024 }));
  assert.equal(first.nodes, 1 + 6 + 18);
  assert.deepEqual(second, first);
});

// The vendored build offers every method; the layout code calls a fixed few dozen. Each
// of those must answer as the vendored build does, including the ones the random-tree
// test of yogaAssemblyInlined.test.ts does not call.
function exercise(lib) {
  const record = [];
  const config = lib.Config.create();
  config.setPointScaleFactor(1);
  config.setUseLegacyStretchBehaviour(true);
  const make = () => lib.Node.createWithConfig(config);
  const root = make(),
    scratch = make(),
    kids = [make(), make(), make()];
  scratch.setPadding(8, 12.5);
  scratch.setBorder(0, 2);
  scratch.setFlexGrow(3);
  root.setWidth(300);
  root.setHeight(90.5);
  root.setFlexDirection(2);
  kids.forEach((kid, index) => {
    kid.copyStyle(scratch);
    kid.setMargin(1, index);
    root.insertChild(kid, index);
  });
  scratch.reset();
  record.push(
    root.getChildCount(),
    kids[1].getParent().L.N === root.L.N,
    root.getParent(),
    root.getChild(2).L.N === kids[2].L.N,
    root.isDirty(),
    typeof root.isDirty(),
  );
  const measured = make();
  measured.setMeasureFunc(
    lib.MeasureCallback.implement({
      measure: (width, widthMode, height, heightMode) => (
        record.push([width, widthMode, height, heightMode]),
        { width: 17.25, height: 9.5 }
      ),
    }),
  );
  root.removeChild(kids[2]);
  root.insertChild(measured, 2);
  root.calculateLayout(300, Number.NaN, 1);
  record.push(root.isDirty(), root.getChildCount());
  for (const node of [root, ...kids.slice(0, 2), measured])
    record.push(
      node.getComputedLayout(),
      node.getComputedWidth(),
      [0, 1, 2, 3, 4, 5].map((edge) => [
        node.getComputedPadding(edge),
        node.getComputedBorder(edge),
      ]),
    );
  measured.markDirty();
  record.push(measured.isDirty());
  measured.unsetMeasureFunc();
  measured.setWidth(40);
  root.calculateLayout(300, 90.5, 1);
  record.push(measured.getComputedLayout());
  root.removeChild(measured);
  for (const node of [measured, kids[0], kids[1], kids[2], scratch, root]) lib.Node.destroy(node);
  lib.Config.destroy(config);
  return record;
}

test("every method answers as the vendored build does", () => {
  const original = exercise(loadOriginal());
  const derived = exercise(loadYoga({ INITIAL_MEMORY: 2 * 1024 * 1024 }));
  assert.deepEqual(derived, original);
  assert.ok(original.length > 20);
});

test("an assertion prints and aborts as the vendored build does", () => {
  // The vendored build binds console.warn when it loads, so load under the capture.
  const abort = (load) => {
    const warnings = [];
    const warn = console.warn;
    console.warn = (...args) => warnings.push(args.join(" "));
    try {
      const lib = load();
      const config = lib.Config.create();
      const parent = lib.Node.createWithConfig(config);
      parent.insertChild(lib.Node.createWithConfig(config), 0);
      let error;
      try {
        parent.markDirty();
        parent.setMeasureFunc(
          lib.MeasureCallback.implement({ measure: () => ({ width: 1, height: 1 }) }),
        );
      } catch (caught) {
        error = String(caught);
      }
      return { warnings, error };
    } finally {
      console.warn = warn;
    }
  };
  const original = abort(() => loadOriginal());
  const derived = abort(() => loadYoga({ INITIAL_MEMORY: 2 * 1024 * 1024 }));
  assert.ok(original.error?.includes("Aborted"), String(original.error));
  assert.deepEqual(derived, original);
});

test("a second load starts a fresh arena", () => {
  const first = loadYoga({ INITIAL_MEMORY: 2 * 1024 * 1024 });
  const before = standardLayout(first);
  const second = loadYoga({ INITIAL_MEMORY: 2 * 1024 * 1024 });
  assert.notEqual(second.HEAPU8, first.HEAPU8);
  assert.deepEqual(standardLayout(second), before);
  const grown = loadYoga({ INITIAL_MEMORY: 1024 * 1024 });
  assert.equal(grown.HEAPU8.byteLength, 1024 * 1024);
  assert.equal(grown.rnrDefaultEdges.length, (1024 * 1024) >>> 5);
});

test("the asm functions keep the bindings they read most out of the global object", () => {
  // In the Roku build each module-level binding is a property of the global object, and
  // a read of it is a lookup by name among thousands. Before the functions copied the
  // heap views and Math.fround when called, one standard layout made 47,035 reads of the
  // heap views and 64,443 in all (a layout of 350 nodes: 760,000). The count is the
  // measure; a clock on the host cannot show a cost that Roku's CPUs pay and V8 does not.
  const reads = countModuleReads();
  assert.ok(reads.heapViews <= 10_000, `${reads.heapViews} reads of a heap view`);
  assert.ok(reads.total <= 32_000, `${reads.total} reads of module-level bindings`);
});

// A tree that outgrows the arena while it is built and laid out, so that allocations
// happen inside functions that hold copies of the heap views.
function grownTree(lib, rows, columns) {
  const config = lib.Config.create();
  config.setPointScaleFactor(1);
  const root = lib.Node.createWithConfig(config);
  root.setWidth(1920);
  root.setHeight(1080);
  const nodes = [root];
  for (let row = 0; row < rows; row++) {
    const line = lib.Node.createWithConfig(config);
    line.setFlexDirection(2);
    line.setHeight(30 + (row % 7));
    root.insertChild(line, row);
    nodes.push(line);
    for (let column = 0; column < columns; column++) {
      const leaf = lib.Node.createWithConfig(config);
      leaf.setFlex(1);
      leaf.setMargin(0, column % 5);
      line.insertChild(leaf, column);
      nodes.push(leaf);
    }
  }
  root.calculateLayout(1920, 1080, 1);
  return nodes.map((node) => [node.getComputedLayout(), node.getChildCount()]);
}

test("growing the arena while building and laying out a tree changes nothing", () => {
  const small = { INITIAL_MEMORY: 1024 * 1024 };
  const original = grownTree(loadOriginal(small), 60, 40);
  const derivedLib = loadYoga(small);
  const derived = grownTree(derivedLib, 60, 40);
  assert.ok(derivedLib.HEAPU8.byteLength > 1024 * 1024, "the arena grew");
  assert.deepEqual(derived, original);
});
