// Review the declarations a library author actually compiles against. A version
// note signs off the whole public surface, including type-only and alias exports.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "@typescript/typescript6";
import paths from "../build/bindingImports.json" with { type: "json" };
import { buildDeclarations } from "./declarations.mjs";

const root = resolve(import.meta.dirname, "..");
const reportFile = resolve(root, "build/bindingAPI.json");
const notesFile = resolve(root, "compatibility/binding-releases.json");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const write = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
const pkg = read(resolve(root, "package.json"));
const digest = (report) => createHash("sha256").update(JSON.stringify(report)).digest("hex");

export function declarations(files, previous, version, renderer) {
  const program = ts.createProgram(Object.values(files), {
    types: [],
    skipLibCheck: true,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
  });
  const checker = program.getTypeChecker();
  const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
  const entries = {};
  for (const [path, file] of Object.entries(files)) {
    const source = program.getSourceFile(file);
    assert.ok(source, "Missing binding declaration " + file);
    const names = {};
    for (const alias of checker.getExportsOfModule(checker.getSymbolAtLocation(source))) {
      const name = alias.name;
      const symbol = alias.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(alias) : alias;
      assert.ok(symbol.declarations?.length, "Missing declaration " + path + "#" + name);
      const type = symbol.declarations
        .map((d) => printer.printNode(ts.EmitHint.Unspecified, d, d.getSourceFile()).trim())
        .join("\n");
      // Type-only re-exports can also refer to a class with a value at its origin.
      const value =
        Boolean(symbol.flags & ts.SymbolFlags.Value) && !checker.getTypeOnlyAliasDeclaration(alias);
      const since = previous.entries[path]?.[name]?.since ?? renderer;
      names[name] = { since, value, type };
    }
    entries[path] = Object.fromEntries(
      Object.keys(names)
        .sort()
        .map((name) => [name, names[name]]),
    );
  }
  // Earlier renderers could load a legacy registration, but rejected the
  // explicit binding key. A package using that key must also cover its introduction.
  return { version, levels: { 1: "0.88.4-rc.1" }, entries };
}

export function review(report, notes) {
  let previous = [0, 0, 0];
  for (const item of notes) {
    assert.match(item.version, /^\d+\.\d+\.\d+$/);
    const parts = item.version.split(".").map(Number);
    const difference = parts.findIndex((part, i) => part !== previous[i]);
    assert.ok(
      difference >= 0 && parts[difference] > previous[difference],
      "Choose a newer binding API version",
    );
    assert.ok(
      item.renderer && item.note.trim() && /^[0-9a-f]{64}$/.test(item.sha256),
      "Each binding release needs a renderer version, note and digest",
    );
    previous = parts;
  }
  const last = notes.at(-1);
  assert.equal(last?.version, report.version, "Missing binding API version note");
  assert.equal(
    last.sha256,
    digest(report),
    'Binding API changed. Review the types and run pnpm bindings:record VERSION "NOTE".',
  );
}

if (import.meta.main) {
  const [action, version, note, ...extra] = process.argv.slice(2);
  const record = action === "--record";
  assert.ok(
    !extra.length && (record ? version && note?.trim() : action === "--check" && !version),
    'Use pnpm bindings:check or pnpm bindings:record VERSION "NOTE"',
  );
  const previous = read(reportFile);
  const notes = read(notesFile);
  buildDeclarations();
  const files = Object.fromEntries(
    paths.map((path) => [
      path,
      resolve(root, pkg.exports["." + path.slice(pkg.name.length)].types),
    ]),
  );
  const report = declarations(files, previous, version ?? previous.version, pkg.version);
  if (record) notes.push({ version, renderer: pkg.version, note, sha256: digest(report) });
  review(report, notes);
  if (record) {
    write(reportFile, report);
    write(notesFile, notes);
  } else assert.deepEqual(previous, report, "The checked-in binding API report is stale");
  console.log(
    "Binding API",
    report.version,
    Object.values(report.entries).reduce((n, t) => n + Object.keys(t).length, 0),
    "exports",
  );
}
