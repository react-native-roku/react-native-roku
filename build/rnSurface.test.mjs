import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { packageRoot } from "./index.mjs";
import {
  buildSurface,
  chooseTypesEntry,
  extractModule,
  fetchPackage,
  formatJson,
  minorOf,
  runtimeNames,
  surfaceItems,
} from "../scripts/rnSurface.mjs";
import { diffSurfaces, renderDiffMarkdown } from "../scripts/rnDiff.mjs";
import { checkLedger, countLedger, seedLedger } from "../scripts/rnLedger.mjs";
import { createRequire } from "node:module";

const reactTypes = dirname(
  createRequire(join(packageRoot, "package.json")).resolve("@types/react/package.json"),
);
const temporary = (prefix) => mkdtempSync(join(tmpdir(), prefix));
function write(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

// Small stand-ins for react-native and react-native-tvos: no network, no real packages.
const rnTypes = `
import * as React from "react";
export interface BaseProps {
  /** Shared by every component. */
  testID?: string;
}
export interface ViewProps extends BaseProps {
  accessible?: boolean;
  /** @platform android */
  nativeID?: string;
  onLayout?: (event: { width: number }) => void;
}
export declare const View: (props: ViewProps) => React.ReactNode;
export declare class Legacy extends React.Component<ViewProps> {
  static defaultSize: number;
  scrollTo(offset: number): void;
}
export declare const Alert: { alert(title: string): void; prompt?: (title: string) => void };
export declare function useThing(value: number): string;
export declare const VERSION: string;
export declare function unstable_helper(): void;
export type { ViewProps as AliasOfViewProps };
export type StyleThing = { a: number };
export interface OnlyAType { b: string }
`;
const tvTypes = `
export * from "./rn";
export * from "./tv";
`;
const tvAugment = `
import * as React from "react";
declare module "react-native" {
  interface ViewProps {
    tvFocusable?: boolean;
  }
  export const useTVEventHandler: (handle: () => void) => void;
  export type HWEvent = { eventType: string };
}
export {};
`;
const indexJs = `
module.exports = {
  get View() { return require("./View"); },
  get Alert() { return 1; },
  "Legacy": 2,
} as Api;
if (__DEV__) {
  Object.defineProperty(module.exports, "Slider", { get() {} });
}
`;

function fixturePackages(root, { rnVersion = "0.99.1", tvVersion = "0.99.1-0" } = {}) {
  const rn = join(root, "build-rn/package");
  const tv = join(root, "build-tv/package");
  write(rn, {
    "package.json": JSON.stringify({ name: "react-native", version: rnVersion, types: "types" }),
    "index.js": indexJs,
    "types/index.d.ts": rnTypes,
  });
  // The fork lists every export of the legacy entry and adds its own.
  write(tv, {
    "package.json": JSON.stringify({
      name: "react-native-tvos",
      version: tvVersion,
      types: "types",
    }),
    "index.js": indexJs,
    "types/rn.d.ts": rnTypes,
    "types/tv.d.ts": tvAugment,
    "types/index.d.ts": tvTypes,
  });
  const pack = (name, directory) => {
    const archive = join(root, `${name}.tgz`);
    execFileSync("tar", ["-czf", archive, "-C", dirname(directory), "package"]);
    return readFileSync(archive);
  };
  return {
    "react-native": { version: rnVersion, bytes: pack("rn", rn) },
    "react-native-tvos": { version: tvVersion, bytes: pack("tv", tv) },
  };
}

function registryFor(packages) {
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(url);
    for (const [name, { version, bytes }] of Object.entries(packages)) {
      if (url === `https://registry.npmjs.org/${name}/${version}`)
        return Response.json({
          dist: {
            tarball: `https://registry.invalid/${name}.tgz`,
            integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64"),
          },
        });
      if (url === `https://registry.invalid/${name}.tgz`) return new Response(bytes);
    }
    return new Response("missing", { status: 404 });
  };
  return { fetchImpl, requests };
}

test("minorOf reads the minor of react-native and react-native-tvos versions", () => {
  assert.equal(minorOf("0.86.2"), "0.86");
  assert.equal(minorOf("0.86.2-0"), "0.86");
  assert.equal(minorOf("0.86"), "0.86");
  assert.throws(() => minorOf("v1"), /Not a React Native version/);
});

test("chooseTypesEntry prefers the strict snapshot and falls back to the legacy types", () => {
  const root = temporary("rn-entry-");
  try {
    write(root, {
      "strict/package.json": JSON.stringify({
        name: "x",
        version: "1.0.0",
        types: "types",
        exports: {
          ".": {
            "react-native-strict-api": "./types_generated/index.d.ts",
            types: "./types/index.d.ts",
          },
        },
      }),
      "strict/types_generated/index.d.ts": "",
      "strict/types/index.d.ts": "",
      // Newer layout: the strict snapshot is the default `types` condition.
      "newer/package.json": JSON.stringify({
        name: "x",
        version: "1.0.0",
        exports: {
          ".": {
            "react-native-legacy-deep-imports": "./types_DEPRECATED/index.d.ts",
            types: "./types_generated/index.d.ts",
          },
        },
      }),
      "newer/types_generated/index.d.ts": "",
      "newer/types_DEPRECATED/index.d.ts": "",
      // The package names the strict entry but does not ship it (react-native-tvos 0.86).
      "missing/package.json": JSON.stringify({
        name: "x",
        version: "1.0.0",
        types: "types",
        exports: {
          ".": {
            "react-native-strict-api": "./types_generated/index.d.ts",
            types: "./types/index.d.ts",
          },
        },
      }),
      "missing/types/index.d.ts": "",
      "none/package.json": JSON.stringify({ name: "x", version: "1.0.0" }),
    });
    assert.deepEqual(chooseTypesEntry(join(root, "strict")), {
      kind: "strict-api",
      entry: "types_generated/index.d.ts",
    });
    assert.deepEqual(chooseTypesEntry(join(root, "newer")), {
      kind: "strict-api",
      entry: "types_generated/index.d.ts",
    });
    assert.deepEqual(chooseTypesEntry(join(root, "missing")), {
      kind: "legacy-types",
      entry: "types/index.d.ts",
    });
    assert.throws(() => chooseTypesEntry(join(root, "none")), /ships no declaration entry/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("runtimeNames reads the export list and removal stubs without running index.js", () => {
  assert.deepEqual(runtimeNames(indexJs), {
    exported: ["Alert", "Legacy", "View"],
    removedStubs: ["Slider"],
  });
});

test("extractModule classifies exports and tags each prop with its declaring interface", () => {
  const root = temporary("rn-extract-");
  try {
    write(root, { "types/index.d.ts": rnTypes });
    const surface = extractModule({
      entry: join(root, "types/index.d.ts"),
      paths: { react: reactTypes },
    });
    const kinds = Object.fromEntries(
      Object.entries(surface.values).map(([name, value]) => [name, value.kind]),
    );
    assert.deepEqual(kinds, {
      Alert: "object",
      Legacy: "component",
      VERSION: "constant",
      View: "component",
      unstable_helper: "function",
      useThing: "hook",
    });
    assert.deepEqual(Object.keys(surface.values), [...Object.keys(surface.values)].sort());
    const view = surface.values.View.props;
    assert.deepEqual(Object.keys(view), ["accessible", "nativeID", "onLayout", "testID"]);
    assert.equal(view.testID.source, "BaseProps");
    assert.equal(view.accessible.source, "ViewProps");
    assert.equal(view.nativeID.platform, "android");
    assert.equal(view.onLayout.type, "((event: { width: number; }) => void) | undefined");
    // A class component: React's own members are left out, the class's are kept.
    assert.deepEqual(Object.keys(surface.values.Legacy.instanceMembers), ["scrollTo"]);
    assert.deepEqual(Object.keys(surface.values.Legacy.members), ["defaultSize"]);
    assert.deepEqual(Object.keys(surface.values.Alert.members), ["alert", "prompt"]);
    assert.equal(surface.values.Alert.members.prompt.optional, true);
    assert.equal(surface.values.unstable_helper.stability, "unstable");
    assert.deepEqual(surface.types, [
      "AliasOfViewProps",
      "BaseProps",
      "OnlyAType",
      "StyleThing",
      "ViewProps",
    ]);
    assert.deepEqual(surface.diagnostics, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("extractModule expands aliases, so a rename matches and a new field does not", () => {
  const root = temporary("rn-expand-");
  try {
    const settings = (file, alias, fields) => {
      write(root, {
        [file]: `
type Mode = "on" | "off";
type ${alias} = { ${fields} };
export declare const Settings: { current: ${alias}; frozen: Readonly<${alias}> };
`,
      });
      return extractModule({ entry: join(root, file) }).values.Settings.members;
    };
    const before = settings("before.d.ts", "Options", "b?: Mode; a: number");
    const renamed = settings("renamed.d.ts", "Choices", "a: number; b?: Mode");
    const grown = settings("grown.d.ts", "Options", "b?: Mode; a: number; c: string");
    assert.equal(before.current.type, "Options");
    assert.match(before.current.expanded, /a: number.*b\?: .*"off".*"on"/);
    for (const name of ["current", "frozen"]) {
      assert.equal(renamed[name].expandedHash, before[name].expandedHash, name);
      assert.notEqual(grown[name].expandedHash, before[name].expandedHash, name);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("extractModule writes unions in declaration order although an alias is expanded first", () => {
  const root = temporary("rn-order-");
  try {
    write(root, {
      "order.d.ts": `
type Last = { edge: "end" };
export declare const Settings: { first: Last; second: "start" | "center" | "end" };
`,
    });
    const { first, second } = extractModule({ entry: join(root, "order.d.ts") }).values.Settings
      .members;
    assert.equal(first.type, "Last");
    assert.match(first.expanded, /"end"/);
    assert.equal(second.type, '"start" | "center" | "end"');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("extractModule keeps what an unchanged name hides", () => {
  const root = temporary("rn-hidden-");
  try {
    const hashOf = (file, declarations, member = "current") => {
      write(root, { [file]: `${declarations}\n` });
      const module = extractModule({ entry: join(root, file) });
      return module.values.Settings.members[member].expandedHash;
    };
    const current = (file, options) =>
      hashOf(
        file,
        `type Options = ${options};\nexport declare const Settings: { current: Options };`,
      );
    assert.notEqual(
      current("a.d.ts", "{ a: number }"),
      current("b.d.ts", "{ readonly a: number }"),
    );
    assert.notEqual(current("c.d.ts", "[number, number]"), current("d.d.ts", "[number, number?]"));
    const set = (file, bound) =>
      hashOf(
        file,
        `export declare const Settings: { set<T extends ${bound}>(value: T): void };`,
        "set",
      );
    assert.notEqual(set("e.d.ts", "string"), set("f.d.ts", "number"));
    const read = (file, first, second) =>
      hashOf(
        file,
        `type Read = { ${first}; ${second} };\nexport declare const Settings: { current: Read };`,
      );
    const wide = "(x: string | number): number",
      narrow = "(x: string): string";
    assert.notEqual(read("g.d.ts", wide, narrow), read("h.d.ts", narrow, wide));
    const factory = (file, order) =>
      hashOf(
        file,
        [
          "type Wide = new (x: string | number) => { wide: true };",
          "type Narrow = new (x: string) => { narrow: true };",
          `type Factory = ${order};`,
          "export declare const Settings: { current: Factory };",
        ].join("\n"),
      );
    assert.notEqual(factory("i.d.ts", "Wide & Narrow"), factory("j.d.ts", "Narrow & Wide"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("extractModule follows the types inside an outside container such as Promise", () => {
  const root = temporary("rn-container-");
  try {
    const read = (file, { name = "Size", width = "number", container = "Promise" } = {}) => {
      write(root, {
        [file]: `
type ${name} = { width: ${width} };
interface Local<T> { value: T }
declare class Box<T> { private value: T }
export declare const Settings: {
  read(): ${container}<${name}>;
  keyed: Map<string, ${name}[]>;
  boxed: Box<${name}>;
  local: Local<${name}>;
  plain: Promise<string>;
};
`,
      });
      return extractModule({ entry: join(root, file) }).values.Settings.members;
    };
    const before = read("a.d.ts");
    const renamed = read("b.d.ts", { name: "Dimensions" });
    const changed = read("c.d.ts", { width: "string" });
    assert.match(before.read.signatures[0], /Promise<Size>/);
    assert.match(before.read.expanded, /Promise<\{ width: number \}>/);
    for (const name of ["read", "keyed", "boxed", "local"]) {
      assert.equal(renamed[name].expandedHash, before[name].expandedHash, name);
      assert.notEqual(changed[name].expandedHash, before[name].expandedHash, name);
    }
    // The container is still part of the type.
    assert.notEqual(
      read("d.d.ts", { container: "PromiseLike" }).read.expandedHash,
      before.read.expandedHash,
    );
    assert.equal(before.plain.expanded, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fetchPackage verifies the registry integrity, rejects links and reuses a verified cache", async () => {
  const root = temporary("rn-fetch-");
  try {
    const packages = fixturePackages(root);
    const { fetchImpl, requests } = registryFor(packages);
    const cacheRoot = join(root, "cache");
    const first = await fetchPackage({
      name: "react-native",
      version: "0.99.1",
      cacheRoot,
      fetchImpl,
    });
    assert.match(first.integrity, /^sha512-/);
    assert.match(readFileSync(join(first.directory, "package.json"), "utf8"), /"react-native"/);
    const count = requests.length;
    await fetchPackage({ name: "react-native", version: "0.99.1", cacheRoot, fetchImpl });
    assert.equal(requests.length, count, "a verified cache needs no network");

    const tampered = async (url) => {
      const response = await fetchImpl(url);
      return url.endsWith(".tgz") ? new Response(Buffer.from("not the tarball")) : response;
    };
    await assert.rejects(
      fetchPackage({
        name: "react-native-tvos",
        version: "0.99.1-0",
        cacheRoot: join(root, "other"),
        fetchImpl: tampered,
      }),
      /Integrity mismatch/,
    );

    const linked = join(root, "linked/package");
    write(linked, { "package.json": "{}" });
    symlinkSync("/etc/hosts", join(linked, "escape"));
    const bytes = (() => {
      execFileSync("tar", [
        "-czf",
        join(root, "linked.tgz"),
        "-C",
        join(root, "linked"),
        "package",
      ]);
      return readFileSync(join(root, "linked.tgz"));
    })();
    const linkRegistry = registryFor({ linked: { version: "1.0.0", bytes } });
    await assert.rejects(
      fetchPackage({
        name: "linked",
        version: "1.0.0",
        cacheRoot: join(root, "third"),
        fetchImpl: linkRegistry.fetchImpl,
      }),
      /symbolic links/,
    );
    await assert.rejects(
      fetchPackage({
        name: "absent",
        version: "1.0.0",
        cacheRoot: join(root, "fourth"),
        fetchImpl,
      }),
      /Registry has no absent@1.0.0/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("buildSurface marks what react-native-tvos adds and is deterministic", async () => {
  const root = temporary("rn-build-");
  try {
    const packages = fixturePackages(root);
    const { fetchImpl } = registryFor(packages);
    const options = {
      version: "0.99.1",
      tvosVersion: "0.99.1-0",
      cacheRoot: join(root, "cache"),
      packageRoot,
      fetchImpl,
    };
    const surface = await buildSurface(options);
    assert.equal(surface.header.minor, "0.99");
    assert.equal(surface.header.reactNative.typesSource.kind, "legacy-types");
    assert.match(surface.header.reactNative.typesSource.why, /types_generated/);
    assert.deepEqual(surface.header.reactNativeTvos.exports, ["useTVEventHandler"]);
    assert.deepEqual(surface.header.reactNativeTvos.types, ["HWEvent"]);
    assert.equal(surface.exports.useTVEventHandler.tvos, true);
    assert.equal(surface.exports.View.props.tvFocusable.tvos, true);
    assert.equal(surface.exports.View.props.accessible.tvos, undefined);
    assert.equal(surface.exports.View.tvos, undefined);
    assert.deepEqual(surface.runtime.removedStubs, ["Slider"]);
    assert.deepEqual(surface.runtime.runtimeOnly, []);
    assert.deepEqual(surface.counts, {
      exports: 7,
      tvosExports: 1,
      props: surface.counts.props,
      members: surface.counts.members,
      typeOnlyExports: 6,
    });
    assert.equal(await formatJson(await buildSurface(options)), await formatJson(surface));
    const without = await buildSurface({ ...options, tvosVersion: null });
    assert.equal(without.header.reactNativeTvos, null);
    assert.equal(without.exports.useTVEventHandler, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const surfaceOf = (minor, version, exportsValue, extra = {}) => ({
  header: {
    minor,
    reactNative: { version, typesSource: { kind: "strict-api" } },
    reactNativeTvos: { version: version + "-0" },
  },
  exports: exportsValue,
  typeOnlyExports: extra.types ?? [],
});
const prop = (type, source = "ViewProps", more = {}) => ({ source, optional: true, type, ...more });
const before = surfaceOf(
  "0.1",
  "0.1.0",
  {
    Gone: { kind: "object", members: { go: { kind: "method", signatures: ["() => void"] } } },
    Kept: { kind: "function", signatures: ["(a: string) => void"] },
    View: {
      kind: "component",
      props: {
        a: prop("string"),
        b: prop("number"),
        c: prop("boolean", "ViewProps"),
        d: prop("string", "Old"),
      },
      members: { m: { kind: "method", signatures: ["() => void"] } },
    },
  },
  { types: ["OldType", "SameType"] },
);
const after = surfaceOf(
  "0.2",
  "0.2.0",
  {
    Kept: { kind: "function", signatures: ["(a: string, b: number) => void"] },
    New: { kind: "hook", signatures: ["() => void"] },
    View: {
      kind: "component",
      props: { a: prop("string"), c: prop("string"), d: prop("string", "New"), e: prop("string") },
      members: {
        m: { kind: "method", signatures: ["() => void"] },
        n: { kind: "method", signatures: ["() => void"] },
      },
    },
  },
  { types: ["NewType", "SameType"] },
);
const ledgerOf = (status) => ({
  exports: {
    Gone: { status, tests: [], members: { go: { status, tests: [] } } },
    View: {
      status: "partial",
      tests: [],
      props: { b: { status, tests: [] }, c: { status: "unclassified", tests: [] } },
    },
  },
});

test("diffSurfaces reports added, removed and changed items and the ledger entries they affect", () => {
  const diff = diffSurfaces(before, after, { from: ledgerOf("partial") });
  const find = (id) => diff.changes.find((change) => change.id === id);
  assert.equal(find("Gone").change, "removed");
  assert.deepEqual(find("Gone").affects, { ledger: "from", status: "partial" });
  assert.equal(
    find("Gone.members.go"),
    undefined,
    "a removed export is one change, not one per member",
  );
  assert.equal(find("New").change, "added");
  assert.deepEqual(find("New").affects, { ledger: "to", status: "unclassified" });
  assert.equal(find("Kept").change, "changed");
  assert.deepEqual(find("Kept").fields, ["signatures"]);
  assert.equal(find("View.props.b").change, "removed");
  assert.equal(find("View.props.b").affects.status, "partial");
  assert.equal(find("View.props.e").change, "added");
  assert.equal(find("View.props.c").change, "changed");
  assert.equal(find("View.props.c").affects.status, "unclassified");
  assert.equal(find("View.props.d"), undefined, "a prop that only moved interface is not a change");
  assert.equal(diff.summary.props.rehomed, 1);
  assert.equal(find("View.members.n").change, "added");
  assert.deepEqual(diff.typeOnlyExportChanges, { added: ["NewType"], removed: ["OldType"] });
  assert.equal(diff.classifiedEntriesAffected, 2);
  assert.deepEqual(diff.warnings, []);
  assert.deepEqual(diffSurfaces(before, after, { from: ledgerOf("partial") }), diff);
  const markdown = renderDiffMarkdown(diff);
  assert.match(markdown, /# React Native 0.1 to 0.2/);
  assert.match(markdown, /\| `Gone` \| object \| partial \|/);
  assert.match(markdown, /\| `New` \| hook \| new: unclassified \|/);
  assert.match(markdown, /`View\.props\.c` \| type: boolean → string/);
});

test("diffSurfaces warns when the declaration sources differ", () => {
  const legacy = structuredClone(after);
  legacy.header.reactNative.typesSource.kind = "legacy-types";
  assert.match(diffSurfaces(before, legacy).warnings[0], /different declaration sources/);
});

const surface = {
  header: {
    minor: "0.2",
    reactNative: {
      version: "0.2.0",
      typesSource: { kind: "strict-api", entry: "types_generated/index.d.ts" },
    },
    reactNativeTvos: null,
  },
  counts: { typeOnlyExports: 4 },
  runtime: { removedStubs: ["Slider"], runtimeOnly: [], declaredOnly: [] },
  legacyOnlyExports: [],
  exports: {
    Alert: { kind: "object", members: { alert: {}, prompt: {} } },
    Color: { kind: "function" },
    View: { kind: "component", props: { a: {}, b: {} } },
  },
};
const registryModule = {
  deviceJourneys: { smoke: {} },
  exports: {
    View: {
      status: "partial",
      props: ["a"],
      members: [],
      limitations: "No b.",
      deviceJourneys: ["smoke"],
    },
    Color: { status: "unsupported", limitations: "Throws C05_PLATFORM_COLOR." },
  },
};

test("seedLedger takes statuses from the registry and leaves the rest unclassified", () => {
  const ledger = seedLedger({ surface, registryModule, root: packageRoot });
  assert.equal(ledger.exports.View.status, "partial");
  assert.deepEqual(ledger.exports.View.limitations, ["No b."]);
  assert.equal(ledger.exports.View.props.a.status, "partial");
  assert.equal(ledger.exports.View.props.b.status, "unclassified");
  assert.deepEqual(ledger.exports.Color, {
    status: "unsupported",
    tests: [],
    error: "C05_PLATFORM_COLOR",
    alternative: "Throws C05_PLATFORM_COLOR.",
    seed: "registry",
  });
  assert.equal(ledger.exports.Alert.status, "unclassified");
  assert.deepEqual(countLedger(ledger).exports, {
    total: 3,
    supported: 0,
    partial: 1,
    "no-op": 0,
    unsupported: 1,
    unclassified: 1,
  });
  assert.deepEqual(countLedger(ledger).props, {
    total: 2,
    supported: 0,
    partial: 1,
    "no-op": 0,
    unsupported: 0,
    unclassified: 1,
  });
  assert.equal(surfaceItems(surface).length, 3 + 2 + 2);
  // A later minor keeps what is still the same item and drops what is gone.
  ledger.exports.View.props.b = {
    status: "no-op",
    tests: [],
    limitations: ["Ignored on purpose."],
  };
  const next = structuredClone(surface);
  delete next.exports.View.props.a;
  next.exports.View.props.z = {};
  const carried = seedLedger({ surface: next, previous: ledger, root: packageRoot });
  assert.deepEqual(Object.keys(carried.exports.View.props), ["b", "z"]);
  assert.equal(carried.exports.View.props.b.status, "no-op");
  assert.equal(carried.exports.View.props.z.status, "unclassified");
});

test("checkLedger finds missing and unknown items, absent tests and unsupported items without a code", () => {
  const ledger = seedLedger({ surface, registryModule, root: packageRoot });
  const errorCodes = new Set(["C05_PLATFORM_COLOR"]);
  const run = (change, options = {}) => {
    const copy = structuredClone(ledger);
    change?.(copy);
    return checkLedger({
      surface,
      ledger: copy,
      root: packageRoot,
      errorCodes,
      registryModule,
      ...options,
    }).problems;
  };
  assert.deepEqual(run(), []);
  assert.deepEqual(run(null, { strict: true }).length, 4);
  // The gate: an unclassified export fails, an unclassified prop or member does not.
  assert.deepEqual(run(null, { requireExports: true }), ["Alert: unclassified"]);
  const propErrors = run(null, { requiredPropComponents: ["View"] });
  assert.ok(propErrors.length > 0 && propErrors.every((error) => error.startsWith("View.props.")));
  assert.deepEqual(
    run(
      (value) =>
        (value.exports.Alert = { ...value.exports.Alert, status: "no-op", limitations: ["x"] }),
      {
        requireExports: true,
      },
    ),
    [],
  );
  assert.match(
    run((value) => delete value.exports.Alert.members.prompt).join("\n"),
    /Missing item Alert\.members\.prompt/,
  );
  assert.match(
    run((value) => (value.exports.Ghost = { status: "unclassified", tests: [] })).join("\n"),
    /Unknown item Ghost/,
  );
  assert.match(
    run((value) => (value.exports.View.props.q = { status: "unclassified", tests: [] })).join("\n"),
    /Unknown item View\.props\.q/,
  );
  assert.match(
    run((value) => (value.exports.Alert.tests = ["src/nope.test.ts"])).join("\n"),
    /test src\/nope\.test\.ts does not exist/,
  );
  assert.match(
    run((value) => delete value.exports.Color.alternative).join("\n"),
    /unsupported export needs an alternative/,
  );
  assert.match(
    run((value) => delete value.exports.Color.error).join("\n"),
    /unsupported needs an error code/,
  );
  assert.match(
    run((value) => (value.exports.Color.error = "C99_NOT_RAISED")).join("\n"),
    /not raised anywhere in src/,
  );
  assert.match(
    run((value) => (value.exports.Alert = { status: "partial", tests: [] })).join("\n"),
    /partial needs limitations/,
  );
  assert.match(
    run((value) => (value.exports.Alert = { status: "supported", tests: [] })).join("\n"),
    /supported needs at least one test/,
  );
  assert.match(
    run((value) => (value.exports.Alert = { status: "bogus", tests: [] })).join("\n"),
    /status must be one of/,
  );
  assert.match(
    run((value) => (value.exports.View.status = "unclassified")).join("\n"),
    /registry says partial but the ledger says unclassified/,
  );
  assert.match(
    run((value) => (value.exports.View.deviceJourneys = ["nope"])).join("\n"),
    /unknown device journey nope/,
  );
});

test("renderReport totals the ledger, lists unclassified exports by kind and checks the priorities", async () => {
  const { renderReport } = await import("../scripts/rnReport.mjs");
  const ledger = seedLedger({ surface, registryModule, root: packageRoot });
  const priorities = {
    tvLikelyUsed: [{ tier: 1, names: ["View"], why: "Every screen." }],
    notApplicable: [
      { name: "Alert", reason: "No dialogs." },
      { name: "View", reason: "Some future line.", minors: ["0.3"] },
    ],
  };
  const report = renderReport({ surface, ledger, registryModule, priorities });
  assert.match(report, /# React Native 0\.2: gap report/);
  assert.match(report, /\| exports \| 3 \| 0 \| 1 \| 0 \| 1 \| 1 \|/);
  assert.match(report, /\*\*object\*\* \(1\): `Alert`/);
  assert.match(report, /\| `View` \| component \| partial \| yes \| 1 of 2 \|/);
  assert.match(report, /\| `Alert` \| object \| unclassified \|  \| No dialogs\. \|/);
  assert.doesNotMatch(report, /Some future line/);
  const later = { ...surface, header: { ...surface.header, minor: "0.3" } };
  assert.match(
    renderReport({ surface: later, ledger, registryModule, priorities }),
    /Some future line/,
  );
  assert.throws(
    () =>
      renderReport({
        surface,
        ledger,
        registryModule,
        priorities: { ...priorities, tvLikelyUsed: [{ tier: 1, names: ["Nope"], why: "" }] },
      }),
    /Nope/,
  );
});

test("intake records private files and detects a move, edit or removal", async (t) => {
  const { privateSurface } = await import("../scripts/rnSurface.mjs");
  const root = temporary("rn-private-");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, { "Libraries/Host.js": "export default {}" });
  const name = "react-native/Libraries/Host";
  const baseline = privateSurface(root, [name]);
  assert.equal(baseline[name].file, "Libraries/Host.js");
  const surface = (native) => ({
    header: { minor: "0.88", reactNative: { typesSource: { kind: "strict-api" } } },
    privateImports: { native },
    exports: {},
    types: [],
    typeOnlyExports: [],
  });
  writeFileSync(join(root, "Libraries/Host.js"), "export default 42");
  const check = () =>
    diffSurfaces(surface(baseline), surface(privateSurface(root, [name]))).warnings.join("\n");
  assert.match(check(), /Review private native import .*Libraries\/Host/);
  rmSync(join(root, "Libraries/Host.js"));
  assert.match(check(), /Host.js → absent/);
  write(root, { "Libraries/Host/index.js": "export default {}" });
  assert.match(check(), /Host.js → Libraries\/Host\/index.js/);
});
