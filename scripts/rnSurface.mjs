// Generator for the public surface of React Native.
//
// The surface of one React Native minor is the set of runtime values that the
// `react-native` entry exports (components with every prop, API objects,
// classes, hooks, functions, constants), plus the names of its type-only
// exports. react-native-tvos is read the same way and what it adds is marked.
//
// Package files are untrusted data. They are downloaded as tarballs, verified
// against the registry's integrity value, extracted into a cache and only read
// as text by the TypeScript compiler. Nothing from them is installed, imported
// or run.
import { privateImportAdapters } from "../build/privateImports.mjs";
import { compare, sortedObject, SURFACE_SCHEMA } from "./rnShared.mjs";
import { typeExpander } from "./rnTypeText.mjs";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { createRequire } from "node:module";
import ts from "@typescript/typescript6";

export { compare, sortedObject, SURFACE_SCHEMA };
const GENERATOR = "scripts/rnSurface.mjs";

// ---------------------------------------------------------------------------
// Fetching and verifying packages

export const registryUrl = (name, version) =>
  `https://registry.npmjs.org/${name.replace("/", "%2f")}/${version}`;

/** `0.86.2` -> `0.86`; also accepts `0.86` and tvOS `0.86.2-0`. */
export function minorOf(version) {
  const match = /^(\d+)\.(\d+)(?:\.|$)/.exec(version);
  if (!match) throw Error(`Not a React Native version: ${version}`);
  return `${match[1]}.${match[2]}`;
}

function safeDirectory(name, version) {
  return `${name.replace("/", "__")}@${version}`;
}

/**
 * Download `name@version` into `<cacheRoot>/<name>@<version>/` and return the
 * extracted `package/` directory. The tarball's sha512 is compared with the
 * registry's `dist.integrity` before anything is extracted, and the extracted
 * tree must contain no symbolic links. A directory that was verified before is
 * reused. `fetchImpl` is injectable so tests never touch the network.
 */
export async function fetchPackage({ name, version, cacheRoot, fetchImpl = fetch }) {
  const directory = resolve(cacheRoot, safeDirectory(name, version));
  const marker = join(directory, "verified.json");
  if (existsSync(marker)) {
    const record = JSON.parse(readFileSync(marker, "utf8"));
    return { ...record, directory: join(directory, "package") };
  }
  const response = await fetchImpl(registryUrl(name, version));
  if (!response.ok) throw Error(`Registry has no ${name}@${version} (HTTP ${response.status})`);
  const metadata = await response.json();
  const { tarball, integrity } = metadata.dist ?? {};
  if (!tarball || !/^sha512-/.test(integrity ?? ""))
    throw Error(`Registry gave no sha512 integrity for ${name}@${version}`);
  const download = await fetchImpl(tarball);
  if (!download.ok) throw Error(`Cannot download ${tarball} (HTTP ${download.status})`);
  const bytes = Buffer.from(await download.arrayBuffer());
  const actual = "sha512-" + createHash("sha512").update(bytes).digest("base64");
  if (actual !== integrity)
    throw Error(`Integrity mismatch for ${name}@${version}: expected ${integrity}, got ${actual}`);
  const staging = directory + ".partial";
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const archive = join(staging, "package.tgz");
  writeFileSync(archive, bytes);
  // Extract only. `tar` refuses absolute paths and `..` segments by default.
  execFileSync("tar", ["-xzf", archive, "-C", staging, "--no-same-owner"], { stdio: "pipe" });
  rmSync(archive);
  const unpacked = join(staging, "package");
  if (!existsSync(unpacked)) throw Error(`${name}@${version} has no package/ directory`);
  const links = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (lstatSync(path).isSymbolicLink()) links.push(relative(staging, path));
      else if (entry.isDirectory()) walk(path);
    }
  };
  walk(unpacked);
  if (links.length) {
    rmSync(staging, { recursive: true, force: true });
    throw Error(`${name}@${version} contains symbolic links: ${links.slice(0, 5).join(", ")}`);
  }
  const record = { name, version, tarball, integrity };
  writeFileSync(join(staging, "verified.json"), JSON.stringify(record, null, 2) + "\n");
  rmSync(directory, { recursive: true, force: true });
  renameSync(staging, directory);
  return { ...record, directory: join(directory, "package") };
}

// ---------------------------------------------------------------------------
// Choosing the declaration entry

/**
 * React Native 0.80+ publishes `types_generated/`: a snapshot of the public
 * API translated from the Flow sources, selected by the
 * `react-native-strict-api` export condition. It is the closest thing to an
 * official statement of the public surface, so it is preferred. Older
 * releases, and react-native-tvos (whose package lists the strict entry but
 * does not ship the directory), have only the hand-maintained legacy `types/`.
 */
export function chooseTypesEntry(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  const root = manifest.exports?.["."] ?? {};
  // From 0.88 the strict snapshot is the default `types` condition and the old
  // declarations moved behind `react-native-legacy-deep-imports`.
  const strict =
    root["react-native-strict-api"] ??
    (typeof root.types === "string" && root.types.includes("types_generated") ? root.types : null);
  if (typeof strict === "string" && existsSync(resolve(directory, strict)))
    return { kind: "strict-api", entry: strict.replace(/^\.\//, "") };
  const legacy = legacyTypesEntry(directory);
  if (legacy) return legacy;
  throw Error(`${manifest.name}@${manifest.version} ships no declaration entry`);
}

/** The hand-maintained legacy declarations, if the package still ships them. */
export function legacyTypesEntry(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  const root = manifest.exports?.["."] ?? {};
  const candidates = [
    root["react-native-legacy-deep-imports"],
    typeof root.types === "string" && !root.types.includes("types_generated") ? root.types : null,
    manifest.types && join(manifest.types, "index.d.ts"),
    manifest.types,
    "types/index.d.ts",
    "types_DEPRECATED/index.d.ts",
  ].filter((value) => typeof value === "string" && value.endsWith(".d.ts"));
  for (const candidate of candidates)
    if (existsSync(resolve(directory, candidate)))
      return { kind: "legacy-types", entry: candidate.replace(/^\.\//, "") };
  return null;
}

// ---------------------------------------------------------------------------
// Reading declarations

const IGNORED_MEMBERS = new Set(["prototype", "displayName", "defaultProps", "propTypes"]);
const COMPONENT_RETURN = /ReactNode|ReactElement|JSX\.Element|ReactPortal/;
const TYPE_CAP = 240;
const FORMAT =
  ts.TypeFormatFlags.NoTruncation |
  ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope |
  ts.TypeFormatFlags.WriteArrowStyleSignature;

const cap = (text, length = TYPE_CAP) =>
  text.length > length ? text.slice(0, length - 1) + "…" : text;
const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);
/** A type text, capped for reading; a hash of the whole text keeps a change past the cap visible. */
const typeFields = (text) => ({
  type: cap(text),
  ...(text.length > TYPE_CAP ? { typeHash: hash(text) } : {}),
});
const signatureFields = (checker, signatures) => {
  const texts = signatures.map((signature) =>
    checker.signatureToString(signature, undefined, FORMAT),
  );
  return {
    signatures: texts.map((text) => cap(text, 600)),
    ...(texts.some((text) => text.length > 600) ? { signaturesHash: hash(texts.join("\n")) } : {}),
  };
};
const isReactDeclaration = (declaration) =>
  /[\\/]@types[\\/]react[\\/]|[\\/]typescript[\\/]lib[\\/]/.test(
    declaration.getSourceFile().fileName,
  );

/**
 * Build a TypeScript program over `entry` with `react-native` resolving to the
 * entry itself (the tvOS declarations augment `react-native`) and the other
 * bare imports resolved to explicit directories.
 */
function createProgram({ entry, paths }) {
  const mapping = { "react-native": [entry] };
  for (const [name, target] of Object.entries(paths)) mapping[name] = [target];
  return ts.createProgram([entry], {
    target: ts.ScriptTarget.ES2022,
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts"],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
    typeRoots: [],
    baseUrl: "/",
    paths: Object.fromEntries(
      Object.entries(mapping).flatMap(([name, [target]]) => [
        [name, [target]],
        [name + "/*", [target + "/*"]],
      ]),
    ),
  });
}

const platformOf = (symbol) => {
  const tag = symbol.getJsDocTags().find((value) => value.name === "platform");
  const text = tag?.text?.map((part) => part.text).join("");
  return text?.trim().split(/\s+/)[0] || undefined;
};
const deprecatedOf = (symbol) => symbol.getJsDocTags().some((value) => value.name === "deprecated");

function sourceName(symbol) {
  const declaration = symbol.declarations?.[0];
  if (!declaration) return "(synthetic)";
  let node = declaration.parent;
  while (node) {
    if (
      ts.isInterfaceDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    )
      return node.name?.text ?? "(anonymous)";
    if (ts.isModuleDeclaration(node) && !ts.isModuleBlock(node.parent ?? node))
      return node.name.text;
    node = node.parent;
  }
  return "(anonymous)";
}

const compareName = ([a], [b]) => compare(a, b);

const expanders = new WeakMap();
const isOutsideReactNative = (declaration) =>
  isReactDeclaration(declaration) ||
  /[\\/]lib\.[\w.]*d\.ts$/.test(declaration.getSourceFile().fileName);
/**
 * The expanded form of a type. The hash covers its whole text and is what a diff
 * compares; the capped text is for reading and is left out when the written type
 * already says the same.
 */
function expandedFields(checker, type, location) {
  const expand = expanders.get(checker);
  if (!expand) return {};
  const text = expand(type, location);
  return {
    ...(text === checker.typeToString(type, undefined, FORMAT) ? {} : { expanded: cap(text, 600) }),
    expandedHash: hash(text),
  };
}

function describeProperty(checker, symbol, location) {
  const type = checker.getTypeOfSymbolAtLocation(symbol, location);
  const signatures = type.getCallSignatures();
  const optional = Boolean(symbol.flags & ts.SymbolFlags.Optional);
  const base = {
    ...(platformOf(symbol) ? { platform: platformOf(symbol) } : {}),
    ...(deprecatedOf(symbol) ? { deprecated: true } : {}),
  };
  if (signatures.length && !checker.getPropertiesOfType(type).length)
    return {
      kind: "method",
      ...(optional ? { optional: true } : {}),
      ...base,
      ...signatureFields(checker, signatures),
      ...expandedFields(checker, type, location),
    };
  const isObject =
    Boolean(type.flags & ts.TypeFlags.Object) &&
    !signatures.length &&
    checker.getPropertiesOfType(type).some((value) => !IGNORED_MEMBERS.has(value.name));
  return {
    kind: isObject ? "object" : "property",
    ...(optional ? { optional: true } : {}),
    ...base,
    ...typeFields(checker.typeToString(type, undefined, FORMAT)),
    ...expandedFields(checker, type, location),
  };
}

function describeMembers(checker, type, location, { skipReact = true } = {}) {
  const entries = [];
  for (const member of checker.getPropertiesOfType(type)) {
    if (IGNORED_MEMBERS.has(member.name) || member.name.startsWith("__")) continue;
    if (skipReact && member.declarations?.every(isReactDeclaration)) continue;
    entries.push([member.name, describeProperty(checker, member, location)]);
  }
  return sortedObject(entries);
}

function describeProps(checker, propsType, location) {
  const entries = [];
  for (const prop of checker.getPropertiesOfType(propsType)) {
    if (prop.name === "key" || prop.name === "ref") continue;
    const type = checker.getTypeOfSymbolAtLocation(prop, location);
    entries.push([
      prop.name,
      {
        source: sourceName(prop),
        ...(prop.flags & ts.SymbolFlags.Optional ? { optional: true } : {}),
        ...(platformOf(prop) ? { platform: platformOf(prop) } : {}),
        ...(deprecatedOf(prop) ? { deprecated: true } : {}),
        ...typeFields(checker.typeToString(type, undefined, FORMAT)),
        ...expandedFields(checker, type, location),
      },
    ]);
  }
  return sortedObject(entries);
}

function isTypeOnlyAlias(symbol) {
  const declaration = symbol.declarations?.[0];
  if (!declaration) return false;
  if (ts.isExportSpecifier(declaration))
    return declaration.isTypeOnly || Boolean(declaration.parent.parent.isTypeOnly);
  if (ts.isNamespaceExport(declaration)) return Boolean(declaration.parent.isTypeOnly);
  return false;
}

/**
 * Classify one value export. `name` decides hooks and components; the type
 * decides the rest.
 */
function describeValue(checker, name, symbol, location) {
  let type = checker.getTypeOfSymbolAtLocation(symbol, location);
  // `ComponentType<P>` is a union of a class and a function component: read the
  // first member that can be called or constructed.
  if (type.isUnion())
    type =
      type.types.find(
        (member) => member.getCallSignatures().length || member.getConstructSignatures().length,
      ) ?? type;
  const calls = type.getCallSignatures();
  const constructs = type.getConstructSignatures();
  const flags = { ...(deprecatedOf(symbol) ? { deprecated: true } : {}) };
  const primitive =
    ts.TypeFlags.StringLike |
    ts.TypeFlags.NumberLike |
    ts.TypeFlags.BooleanLike |
    ts.TypeFlags.BigIntLike |
    ts.TypeFlags.ESSymbolLike |
    ts.TypeFlags.Undefined |
    ts.TypeFlags.Null;
  if (type.flags & primitive)
    return {
      kind: "constant",
      ...flags,
      ...typeFields(checker.typeToString(type, undefined, FORMAT)),
    };
  const stability = /^(unstable|experimental)_/.exec(name)?.[1];
  if (stability) flags.stability = stability;

  const instance = constructs[0]?.getReturnType();
  const propsOfInstance = instance && checker.getPropertyOfType(instance, "props");
  if (instance && propsOfInstance && checker.getPropertyOfType(instance, "render")) {
    const propsType = checker.getTypeOfSymbolAtLocation(propsOfInstance, location);
    return {
      kind: "component",
      ...flags,
      props: describeProps(checker, propsType, location),
      members: describeMembers(checker, type, location),
      instanceMembers: describeMembers(checker, instance, location, { skipReact: true }),
    };
  }
  const first = calls[0];
  if (
    /^[A-Z]/.test(name) &&
    first &&
    first.parameters.length <= 2 &&
    COMPONENT_RETURN.test(checker.typeToString(first.getReturnType(), undefined, FORMAT)) &&
    first.parameters.length
  ) {
    const propsType = checker.getTypeOfSymbolAtLocation(first.parameters[0], location);
    // A class-like return (for a ref) is reflected through the ref prop type.
    return {
      kind: "component",
      ...flags,
      props: describeProps(checker, propsType, location),
      members: describeMembers(checker, type, location),
      instanceMembers: {},
    };
  }
  if (constructs.length)
    return {
      kind: "class",
      ...flags,
      ...signatureFields(checker, constructs),
      members: describeMembers(checker, type, location),
      instanceMembers: describeMembers(checker, instance, location, { skipReact: true }),
    };
  if (calls.length) {
    const members = describeMembers(checker, type, location);
    return {
      kind: /^use[A-Z]/.test(name) ? "hook" : "function",
      ...flags,
      ...signatureFields(checker, calls),
      ...(Object.keys(members).length ? { members } : {}),
    };
  }
  const members = describeMembers(checker, type, location);
  const namespaceLike = Boolean(symbol.flags & ts.SymbolFlags.ValueModule);
  if (Object.keys(members).length)
    return {
      kind: symbol.flags & ts.SymbolFlags.Enum ? "enum" : namespaceLike ? "namespace" : "object",
      ...flags,
      members,
    };
  return {
    kind: checker.getIndexInfosOfType(type).length ? "object" : "constant",
    ...flags,
    ...typeFields(checker.typeToString(type, undefined, FORMAT)),
  };
}

/**
 * Read the module at `entry`. Returns `{ values, types }`: `values` maps each
 * runtime export to its description, `types` lists type-only export names.
 */
export function extractModule({ entry, paths = {} }) {
  const program = createProgram({ entry: resolve(entry), paths });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(resolve(entry));
  const moduleSymbol = source && checker.getSymbolAtLocation(source);
  if (!moduleSymbol) throw Error(`Cannot read declarations from ${entry}`);
  const read = () => {
    const values = [];
    const types = [];
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      const name = exported.name;
      if (name === "default" || name === "export=") continue;
      const typeOnly = isTypeOnlyAlias(exported);
      const target =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      const location = target.valueDeclaration ?? target.declarations?.[0] ?? source;
      if (!typeOnly && target.flags & ts.SymbolFlags.Value)
        values.push([name, describeValue(checker, name, target, location)]);
      else types.push(name);
    }
    return { values, types };
  };
  // The compiler writes union members in the order it first met them. Expanding an
  // alias meets members early and would reorder the written types that follow, so
  // the first pass writes every type before anything is expanded.
  read();
  expanders.set(
    checker,
    typeExpander({
      ts,
      checker,
      format: FORMAT,
      isExternal: (symbol) => Boolean(symbol.declarations?.every(isOutsideReactNative)),
    }),
  );
  const { values, types } = read();
  return {
    values: sortedObject(values),
    types: [...new Set(types)].sort(compare),
    diagnostics: program
      .getSemanticDiagnostics()
      .filter((value) => value.code === 2307 || value.code === 2792)
      .map((value) => ts.flattenDiagnosticMessageText(value.messageText, "\n"))
      .sort(compare),
  };
}

// ---------------------------------------------------------------------------
// Runtime names from index.js (parsed, never executed)

/** Names in `module.exports = { ... }`, and names removed behind throwing stubs. */
export function runtimeNames(indexSource) {
  const file = ts.createSourceFile(
    "index.ts",
    indexSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const exported = new Set();
  const removed = new Set();
  const visit = (node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      node.left.getText(file) === "module.exports"
    ) {
      // `({...} as ReactNativePublicAPI)`: look through casts and parentheses.
      let object = node.right;
      while (
        ts.isAsExpression(object) ||
        ts.isParenthesizedExpression(object) ||
        ts.isSatisfiesExpression(object) ||
        ts.isTypeAssertionExpression(object)
      )
        object = object.expression;
      if (ts.isObjectLiteralExpression(object))
        for (const property of object.properties)
          if (
            property.name &&
            (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
          )
            exported.add(property.name.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(file) === "Object.defineProperty" &&
      node.arguments[0]?.getText(file) === "module.exports" &&
      node.arguments[1] &&
      ts.isStringLiteral(node.arguments[1])
    )
      removed.add(node.arguments[1].text);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { exported: [...exported].sort(compare), removedStubs: [...removed].sort(compare) };
}

// ---------------------------------------------------------------------------
// Assembling a minor's surface

function packageInfo(fetched) {
  return {
    package: fetched.name,
    version: fetched.version,
    integrity: fetched.integrity,
  };
}

function reactTypesDirectory(packageRoot) {
  const require = createRequire(join(packageRoot, "package.json"));
  return dirname(require.resolve("@types/react/package.json"));
}

async function readPackage({ name, version, cacheRoot, fetchImpl, reactTypes }) {
  const fetched = await fetchPackage({ name, version, cacheRoot, fetchImpl });
  const manifest = JSON.parse(readFileSync(join(fetched.directory, "package.json"), "utf8"));
  const listsName =
    name === "react-native-tvos"
      ? "@react-native-tvos/virtualized-lists"
      : "@react-native/virtualized-lists";
  const listsVersion = manifest.dependencies?.[listsName];
  let lists;
  if (listsVersion)
    lists = await fetchPackage({ name: listsName, version: listsVersion, cacheRoot, fetchImpl });
  // The strict snapshot of react-native imports the strict snapshot of
  // @react-native/virtualized-lists; the legacy types import the legacy ones.
  const pathsFor = (kind) => {
    const paths = { react: reactTypes };
    if (lists)
      paths[listsName] =
        kind === "strict-api"
          ? join(lists.directory, chooseTypesEntry(lists.directory).entry)
          : lists.directory;
    return paths;
  };
  return { fetched, manifest, pathsFor, lists };
}

function mergeMembers(base, extra) {
  const merged = { ...base };
  for (const [name, member] of Object.entries(extra))
    if (!merged[name]) merged[name] = { ...member, tvos: true };
  return sortedObject(Object.entries(merged));
}

const WHY_STRICT =
  "react-native ships types_generated/ (a snapshot of the public API translated from the Flow sources and selected by the react-native-strict-api export condition). It is the closest thing to an official list of the public surface, so it is the base.";
const WHY_LEGACY =
  "react-native has no types_generated/ in this release, so the hand-maintained legacy types/ entry is the base.";
const WHY_TVOS =
  "react-native-tvos publishes only the legacy types/ entry (its package.json names the strict entry but the directory is not in the tarball). What it adds is found by reading react-native's legacy types and react-native-tvos's legacy types with the same reader and keeping the difference; those items are marked tvos: true.";

const WHY_TVOS_STRICT =
  "react-native-tvos ships types_generated/ in this release. What it adds is found by reading react-native's strict snapshot and react-native-tvos's strict snapshot with the same reader and keeping the difference; those items are marked tvos: true.";

// Record private import dependencies separately. They are not public React
// Native exports. A removal, move or implementation change needs a review.
export function privateSurface(directory, paths = Object.keys(privateImportAdapters)) {
  return Object.fromEntries(
    [...paths].sort().map((name) => {
      const stem = name.slice("react-native/".length);
      const file = ["", ".js", ".ts", ".tsx", ".d.ts", "/index.js"]
        .map((ext) => stem + ext)
        .find(
          (path) => existsSync(join(directory, path)) && lstatSync(join(directory, path)).isFile(),
        );
      return [
        name,
        file
          ? {
              file,
              sha256: createHash("sha256")
                .update(readFileSync(join(directory, file)))
                .digest("hex"),
            }
          : null,
      ];
    }),
  );
}

/**
 * Build the surface of one React Native version, with react-native-tvos
 * marked on top. `tvosVersion` may be null when the fork has no matching
 * release yet.
 */
export async function buildSurface({
  version,
  tvosVersion = null,
  cacheRoot,
  packageRoot,
  fetchImpl = fetch,
}) {
  const reactTypes = reactTypesDirectory(packageRoot);
  const rn = await readPackage({ name: "react-native", version, cacheRoot, fetchImpl, reactTypes });
  const base = chooseTypesEntry(rn.fetched.directory);
  const primary = extractModule({
    entry: join(rn.fetched.directory, base.entry),
    paths: rn.pathsFor(base.kind),
  });
  const runtime = runtimeNames(readFileSync(join(rn.fetched.directory, "index.js"), "utf8"));

  const values = { ...primary.values };
  const types = new Set(primary.types);
  const tvosOnly = { exports: [], types: [] };
  let tvos = null;
  const privateImports = { native: privateSurface(rn.fetched.directory), tvos: null };
  let legacyOnly = [];
  const legacyEntry = legacyTypesEntry(rn.fetched.directory);
  const legacyOf = () =>
    legacyEntry &&
    extractModule({
      entry: join(rn.fetched.directory, legacyEntry.entry),
      paths: rn.pathsFor("legacy-types"),
    });
  let legacy;
  if (base.kind === "strict-api") {
    // Names that only the legacy declarations export are not public API in the
    // strict snapshot; they are listed for review but are not ledger items.
    legacy = legacyOf();
    if (legacy)
      legacyOnly = Object.keys(legacy.values)
        .filter((name) => !(name in primary.values))
        .sort(compare);
  }
  if (tvosVersion) {
    const tv = await readPackage({
      name: "react-native-tvos",
      version: tvosVersion,
      cacheRoot,
      fetchImpl,
      reactTypes,
    });
    privateImports.tvos = privateSurface(tv.fetched.directory);
    const tvEntry = chooseTypesEntry(tv.fetched.directory);
    const tvSurface = extractModule({
      entry: join(tv.fetched.directory, tvEntry.entry),
      paths: tv.pathsFor(tvEntry.kind),
    });
    // What the fork adds is its declarations minus react-native's declarations
    // of the same kind, so only real additions are marked.
    const rnLegacy = tvEntry.kind === base.kind ? primary : (legacy ?? legacyOf());
    if (!rnLegacy)
      throw Error(
        `react-native ${version} has no ${tvEntry.kind} declarations to compare react-native-tvos with`,
      );
    for (const [name, value] of Object.entries(tvSurface.values)) {
      const upstream = rnLegacy.values[name];
      if (!upstream) {
        tvosOnly.exports.push(name);
        values[name] = { ...value, tvos: true };
        continue;
      }
      const target = values[name];
      if (!target) continue;
      if (target.kind === "component" && value.kind === "component") {
        const added = {};
        for (const [prop, detail] of Object.entries(value.props))
          if (!upstream.props?.[prop] && !target.props[prop])
            added[prop] = { ...detail, tvos: true };
        target.props = sortedObject(Object.entries({ ...target.props, ...added }));
      }
      for (const field of ["members", "instanceMembers"]) {
        if (!value[field]) continue;
        const extra = Object.fromEntries(
          Object.entries(value[field]).filter(
            ([member]) => !upstream[field]?.[member] && !target[field]?.[member],
          ),
        );
        if (Object.keys(extra).length) target[field] = mergeMembers(target[field] ?? {}, extra);
      }
    }
    for (const name of tvSurface.types)
      if (!rnLegacy.types.includes(name) && !types.has(name)) {
        types.add(name);
        tvosOnly.types.push(name);
      }
    tvos = {
      ...packageInfo(tv.fetched),
      virtualizedLists: tv.lists && packageInfo(tv.lists),
      typesSource: {
        kind: tvEntry.kind,
        entry: tvEntry.entry,
        why: tvEntry.kind === "strict-api" ? WHY_TVOS_STRICT : WHY_TVOS,
      },
      exports: tvosOnly.exports.sort(compare),
      types: tvosOnly.types.sort(compare),
    };
  }
  const sortedValues = sortedObject(Object.entries(values));
  const valueNames = Object.keys(sortedValues);
  const typeNames = [...types].filter((name) => !(name in sortedValues)).sort(compare);
  return {
    schema: SURFACE_SCHEMA,
    privateImports,
    header: {
      about:
        "Generated by `pnpm compat:surface`. Do not edit. Every runtime value export of the react-native entry with its props (inherited ones included, each tagged with the interface that declares it), members and signatures; type-only exports are listed by name. tvos: true marks items that react-native-tvos adds to react-native. A type text is the compiler's rendering and names aliases such as ColorValue without expanding them; expanded and expandedHash on a prop or member follow them.",
      generator: GENERATOR,
      minor: minorOf(version),
      reactNative: {
        ...packageInfo(rn.fetched),
        virtualizedLists: rn.lists && packageInfo(rn.lists),
        typesSource: {
          kind: base.kind,
          entry: base.entry,
          why: base.kind === "strict-api" ? WHY_STRICT : WHY_LEGACY,
        },
      },
      reactNativeTvos: tvos,
      reactTypes:
        "@types/react as installed by react-native-roku (only used to resolve React types)",
    },
    counts: {
      exports: valueNames.length,
      tvosExports: valueNames.filter((name) => sortedValues[name].tvos).length,
      props: valueNames.reduce(
        (sum, name) => sum + Object.keys(sortedValues[name].props ?? {}).length,
        0,
      ),
      members: valueNames.reduce(
        (sum, name) =>
          sum +
          Object.keys(sortedValues[name].members ?? {}).length +
          Object.keys(sortedValues[name].instanceMembers ?? {}).length,
        0,
      ),
      typeOnlyExports: typeNames.length,
    },
    exports: sortedValues,
    typeOnlyExports: typeNames,
    runtime: {
      about:
        "Names read from index.js without running it. runtimeOnly: exported at runtime but absent from the declarations. declaredOnly: declared but not exported at runtime. removedStubs: names that throw an explanatory error when read.",
      runtimeOnly: runtime.exported.filter((name) => !(name in sortedValues)).sort(compare),
      declaredOnly: valueNames
        .filter((name) => !runtime.exported.includes(name) && !sortedValues[name].tvos)
        .sort(compare),
      removedStubs: runtime.removedStubs,
    },
    legacyOnlyExports: legacyOnly,
    ...(primary.diagnostics.length ? { unresolvedImports: primary.diagnostics } : {}),
  };
}

/** Text formatted the way the repository's prettier formats it, so a generated file passes `pnpm format:check`. */
export async function formatText(text, parser) {
  const { format, resolveConfig } = await import("prettier");
  const config = (await resolveConfig(resolve("package.json"))) ?? {};
  return format(text, { ...config, parser });
}
export const formatJson = (value) => formatText(JSON.stringify(value), "json");
export const formatMarkdown = (text) => formatText(text, "markdown");

export const surfacePath = (root, minor) =>
  resolve(root, "compatibility/react-native", minor, "surface.json");
export const statusPath = (root, minor) =>
  resolve(root, "compatibility/react-native", minor, "status.json");

export const readSurface = (root, minor) =>
  JSON.parse(readFileSync(surfacePath(root, minor), "utf8"));

/** Count every ledger item (an export, a prop, a member) of a surface. */
export function surfaceItems(surface) {
  const items = [];
  for (const [name, value] of Object.entries(surface.exports)) {
    items.push({ id: name, level: "export", kind: value.kind, export: name });
    for (const field of ["props", "members", "instanceMembers"])
      for (const member of Object.keys(value[field] ?? {}))
        items.push({
          id: `${name}.${field}.${member}`,
          level: field,
          kind: field,
          export: name,
          name: member,
        });
  }
  return items;
}
