import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { diffSurfaces, renderDiffMarkdown } from "../scripts/rnDiff.mjs";
import { SURFACE_SCHEMA } from "../scripts/rnShared.mjs";
import { typeExpander, unionsInOrder } from "../scripts/rnTypeText.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(resolve(root, "compatibility/react-native", file), "utf8");

const surface = (
  minor,
  props,
  { schema = SURFACE_SCHEMA, members = {}, tv = "strict-api" } = {},
) => ({
  schema,
  header: {
    minor,
    reactNative: { version: `${minor}.0`, typesSource: { kind: "strict-api" } },
    reactNativeTvos: { version: `${minor}.0-0`, typesSource: { kind: tv } },
  },
  exports: { View: { kind: "component", props, members } },
  typeOnlyExports: [],
});
const prop = (type, more = {}) => ({ source: "ViewProps", optional: true, type, ...more });
const method = (...signatures) => ({ kind: "method", signatures });
const listed = (diff) => Object.fromEntries(diff.changes.map((c) => [c.id, c.class]));
const quiet = (diff) => Object.fromEntries(diff.quiet.map((q) => [q.id, q.reason]));

test("a move, a reordered union, an alias and a platform tag are listed apart from changes", () => {
  const diff = diffSurfaces(
    surface("0.1", {
      moved: prop("string"),
      order: prop('"a" | "b" | undefined'),
      alias: prop("Old", { expandedHash: "same" }),
      written: prop("{ x: number }"),
      tag: prop("string"),
    }),
    surface("0.2", {
      moved: prop("string", { source: "Other" }),
      order: prop('"b" | "a" | undefined', { source: "Other" }),
      alias: prop("New", { expandedHash: "same" }),
      written: prop("{ x: number }"),
      tag: prop("string", { platform: "android" }),
    }),
  );
  assert.deepEqual(diff.changes, []);
  assert.deepEqual(quiet(diff), {
    "View.props.alias": "alias",
    "View.props.moved": "moved",
    "View.props.order": "reordered",
    "View.props.tag": "platform",
  });
  assert.deepEqual(diff.quietCounts, { moved: 1, reordered: 1, alias: 1, platform: 1 });
  assert.equal(diff.summary.props.rehomed, 1);
  assert.match(
    renderDiffMarkdown(diff),
    /1 moved to another .*, 1 unions in another order, 1 aliases of the same type, 1 platform tags/,
  );
});

test("a real type change, a change behind a name and a removed member are still changes", () => {
  const long = "x".repeat(239) + "…";
  const diff = diffSurfaces(
    surface(
      "0.1",
      {
        type: prop("boolean", { source: "Old" }),
        behind: prop("Settings", { expandedHash: "one" }),
        value: prop('"a" | "b"'),
        capped: prop(long, { typeHash: "one" }),
        old: prop("string", { deprecated: false }),
        gone: prop("string"),
      },
      { members: { go: method("() => void"), stay: method("(a: A | B) => void") } },
    ),
    surface(
      "0.2",
      {
        type: prop("string", { source: "New", platform: "ios" }),
        behind: prop("Settings", { expandedHash: "two" }),
        value: prop('"a" | "b" | "c"'),
        capped: prop(long, { typeHash: "two" }),
        old: prop("string", { deprecated: true }),
      },
      { members: { stay: method("(a: B | A, b: C) => void") } },
    ),
  );
  assert.deepEqual(listed(diff), {
    "View.members.go": "removed",
    "View.members.stay": "runtime",
    "View.props.behind": "runtime",
    "View.props.capped": "runtime",
    "View.props.gone": "removed",
    "View.props.old": "types only",
    "View.props.type": "runtime",
    "View.props.value": "runtime",
  });
  assert.deepEqual(diff.quiet, []);
});

test("expanded types are ignored until both surfaces recorded them", () => {
  const old = { schema: "react-native-roku-rn-surface/v1" };
  const before = surface("0.1", { a: prop("Settings") }, old);
  const after = surface("0.2", { a: prop("Settings", { expandedHash: "two" }) });
  assert.deepEqual(diffSurfaces(before, after).changes, []);
  const renamed = surface("0.2", { a: prop("Renamed", { expandedHash: "two" }) });
  assert.deepEqual(listed(diffSurfaces(before, renamed)), { "View.props.a": "runtime" });
});

test("an item missing from rewritten TV declarations asks for a source check", () => {
  const before = surface("0.1", { tv: prop("boolean", { tvos: true }) }, { tv: "legacy-types" });
  const after = surface("0.2", {});
  assert.equal(diffSurfaces(before, after).changes[0].check, "tv-declarations");
  const sameSource = surface("0.2", {}, { tv: "legacy-types" });
  assert.equal(diffSurfaces(before, sameSource).changes[0].check, undefined);
});

// The committed 0.86 and 0.88 surfaces and the work list written by hand from them.
test("every item the 0.88 work list acted on is still listed, and moved props are not", () => {
  const diff = diffSurfaces(
    JSON.parse(read("0.86/surface.json")),
    JSON.parse(read("0.88/surface.json")),
    { from: JSON.parse(read("0.86/status.json")) },
  );
  let section;
  const acted = [];
  for (const line of read("diffs/0.86-to-0.88-work-list.md").split("\n")) {
    if (line.startsWith("## ")) section = line.slice(3);
    const id = /^- `([^`]+)`$/.exec(line)?.[1];
    if (id && section !== "No change") acted.push(id);
  }
  assert.equal(acted.length, 94);
  const changed = new Set(diff.changes.map((change) => change.id));
  assert.deepEqual(
    acted.filter((id) => !changed.has(id)),
    [],
  );
  assert.deepEqual(diff.quietCounts, { moved: 648, reordered: 10, alias: 0, platform: 99 });
  assert.deepEqual(
    diff.quiet.filter((value) => changed.has(value.id)),
    [],
  );
  assert.equal(diff.classifiedEntriesAffected, 362);
  assert.equal(diff.changes.filter((change) => change.check).length, 191);
});

test("unions compare equal in any order and nothing else does", () => {
  const same = (a, b) => assert.equal(unionsInOrder(a), unionsInOrder(b), a);
  const differ = (a, b) => assert.notEqual(unionsInOrder(a), unionsInOrder(b), a);
  same('"b" | "a" | undefined', 'undefined | "a" | "b"');
  same("((e: B | A) => void) | null", "null | ((e: A | B) => void)");
  same("Readonly<{ a?: Y | X; b: Array<Q | P>; }>", "Readonly<{ a?: X | Y; b: Array<P | Q>; }>");
  same("(a: A) => C | B", "(a: A) => B | C");
  differ('"a|b"', '"b|a"');
  differ("(a: A, b: B) => void", "(b: B, a: A) => void");
  differ("Map<A, B>", "Map<B, A>");
  differ("A | B[]", "B | A[]");
  differ("(() => A) | B", "() => A | B");
  differ("{ a: X; b: Y; }", "{ a: Y; b: X; }");
});

// A stand-in for the parts of the TypeScript checker the expander uses.
const ts = {
  TypeFlags: { Object: 1 },
  SymbolFlags: { Optional: 1, Class: 2, Interface: 4 },
  SyntaxKind: { ReadonlyKeyword: 1, GetAccessor: 2 },
};
const named = (text, more = {}) => ({
  text,
  flags: 0,
  isUnion: () => false,
  isIntersection: () => false,
  getCallSignatures: () => [],
  properties: [],
  indexes: [],
  ...more,
});
const object = (text, members, more = {}) =>
  named(text, {
    flags: 1,
    properties: Object.entries(members).map(([name, type]) => ({ name, type, flags: 0 })),
    ...more,
  });
const union = (...types) => named("union", { types, isUnion: () => true });
const checker = {
  typeToString: (type) => type.text,
  getTypeOfSymbolAtLocation: (symbol) => symbol.type,
  getPropertiesOfType: (type) => type.properties,
  getIndexInfosOfType: (type) => type.indexes,
};
const expander = (depth) => typeExpander({ ts, checker, depth, isExternal: (s) => s.external });

test("an alias expands to the same text whatever it and its members are called", () => {
  const expand = expander();
  const number = named("number"),
    string = named("string");
  const call = (parameter, result) =>
    object(
      "Handler",
      {},
      {
        getCallSignatures: () => [
          {
            getParameters: () => [{ name: parameter, type: union(string, number), flags: 0 }],
            getReturnType: () => result,
          },
        ],
      },
    );
  assert.equal(expand(call("event", number)), "(number | string) => number");
  assert.equal(expand(call("e", number)), expand(call("event", number)));
  assert.equal(expand(object("Old", { b: string, a: number })), "{ a: number; b: string }");
  assert.equal(
    expand(object("New", { a: number, b: string })),
    expand(object("Old", { b: string, a: number })),
  );
});

test("expansion stops at cycles, at its depth and at types from outside React Native", () => {
  const node = object("Node", {});
  node.properties.push({ name: "next", type: node, flags: 1 });
  assert.equal(expander()(node), "{ next?: Node }");
  const deep = object("Outer", { a: object("Middle", { b: object("Inner", { c: named("1") }) }) });
  assert.equal(expander(2)(deep), "{ a: { b: Inner } }");
  const element = object(
    "ReactElement",
    { key: named("string") },
    {
      symbol: { flags: 4, external: true },
    },
  );
  assert.equal(expander()(element), "ReactElement");
  // Readonly<...> is declared by the language, but its shape is React Native's.
  const mapped = object(
    "Readonly<Props>",
    { a: named("1") },
    {
      symbol: { flags: 0, external: true },
    },
  );
  assert.equal(expander()(mapped), "{ a: 1 }");
  const list = object("List", { own: named("1") });
  list.properties.push({ name: "push", type: named("Push"), flags: 0, external: true });
  assert.equal(expander()(list), "{ own: 1 }");
});

test("a shared type is expanded once for each depth, however often it is used", () => {
  let reads = 0;
  const counted = typeExpander({
    ts,
    checker: { ...checker, getPropertiesOfType: (type) => (reads++, type.properties) },
    isExternal: () => false,
  });
  // Ten levels of the same child ten times over is 10^4 reads without a memo.
  let type = named("leaf");
  for (let level = 0; level < 10; level++)
    type = object(`L${level}`, Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, type])));
  counted(type);
  assert.equal(reads, 4);
});

test("a text cut by the depth limit is not reused where more depth is left", () => {
  const expand = expander(2);
  const shared = object("Shared", { c: object("Leaf", { d: named("1") }) });
  assert.equal(expand(object("Outer", { a: shared })), "{ a: { c: Leaf } }");
  assert.equal(expand(shared), "{ c: { d: 1 } }");
});

const one = named("1"),
  two = named("2");
const call = (parameter, result, more = {}) => ({
  getParameters: () => [{ name: "value", type: parameter, flags: 0 }],
  getReturnType: () => result,
  ...more,
});
const callable = (...signatures) => object("Read", {}, { getCallSignatures: () => signatures });

test("a change the written name hides stays visible: readonly, getter and tuple flags", () => {
  const expand = expander();
  const holding = (property) =>
    object("Options", {}, { properties: [{ name: "a", type: one, flags: 0, ...property }] });
  const plain = expand(holding({}));
  assert.equal(plain, "{ a: 1 }");
  assert.equal(
    expand(holding({ declarations: [{ modifiers: [{ kind: 1 }] }] })),
    "{ readonly a: 1 }",
  );
  assert.equal(expand(holding({ declarations: [{ kind: 2 }] })), "{ readonly a: 1 }");
  assert.equal(expand(holding({ links: { checkFlags: 8 } })), "{ readonly a: 1 }");
  const tuples = typeExpander({
    ts,
    checker: { ...checker, isTupleType: () => true, getTypeArguments: () => [one, two] },
    isExternal: () => false,
  });
  const tuple = (target) => tuples(object("Pair", {}, { target }));
  assert.notEqual(tuple({ elementFlags: [1, 1] }), tuple({ elementFlags: [1, 2] }));
  assert.notEqual(tuple({ elementFlags: [1, 1] }), tuple({ elementFlags: [1, 1], readonly: true }));
});

test("generic bounds, type guards, constructors and overload order are kept", () => {
  const expand = expander();
  const parameter = (bound) => named("T", { getConstraint: () => bound });
  const generic = (bound) => {
    const type = parameter(bound);
    return callable(call(type, one, { getTypeParameters: () => [type] }));
  };
  assert.equal(expand(generic(one)), "<T extends 1>(T) => 1");
  assert.notEqual(expand(generic(one)), expand(generic(two)));
  const guarded = typeExpander({
    ts,
    checker: {
      ...checker,
      getTypePredicateOfSignature: () => ({ kind: 1, parameterIndex: 0, type: two }),
    },
    isExternal: () => false,
  });
  assert.equal(guarded(callable(call(one, named("boolean")))), "(1) => 1:0 is 2");
  const constructor = object("Factory", {}, { getConstructSignatures: () => [call(one, two)] });
  assert.equal(expand(constructor), "{ new (1) => 2 }");
  const first = call(one, one),
    second = call(two, two);
  assert.notEqual(expand(callable(first, second)), expand(callable(second, first)));
  const both = (...types) => named("both", { types, isIntersection: () => true });
  assert.notEqual(
    expand(both(callable(first), callable(second))),
    expand(both(callable(second), callable(first))),
  );
  const made = (value) => object("Factory", {}, { getConstructSignatures: () => [value] });
  assert.notEqual(expand(both(made(first), made(second))), expand(both(made(second), made(first))));
});
