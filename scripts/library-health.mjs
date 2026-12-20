#!/usr/bin/env node
// How much of each supported library's native side works on Roku, read from the companion
// packages in packages/ (docs/library-support.md, "Library health").
//
//   node scripts/library-health.mjs            a table
//   node scripts/library-health.mjs --json     the same facts as JSON
//
// For each library a companion serves, the numbers come from the companion's coverage file:
// every native name the library asks for (methods, props, events, globals) is listed there as
// works, partial or not-on-roku, and a test in the companion fails when the installed library
// asks for a name the file does not list. The count of replaced files is library code that
// does not run on Roku because the companion supplies its own file instead.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const statuses = ["works", "partial", "not-on-roku"];
const isEntry = (value) =>
  value !== null && typeof value === "object" && statuses.includes(value.status);
const isTable = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).length > 0 &&
  Object.values(value).every(isEntry);

/** The sections of a companion's "react-native-roku" field, as `[library, section]`. */
function sectionsOf(field) {
  if (!field || typeof field !== "object") return [];
  if (field.libraries && typeof field.libraries === "object")
    return Object.entries(field.libraries);
  if (typeof field.for === "string") {
    const { for: library, ...section } = field;
    return [[library, section]];
  }
  return [];
}

/**
 * The coverage file of `library` in the companion at `directory`: `roku/<library>/coverage.ts`
 * in a companion for several libraries, `roku/coverage.ts` in a companion for one.
 */
function coverageFile(directory, library, alone) {
  const candidates = [
    resolve(directory, "roku", library.replace(/^@[^/]+\//, ""), "coverage.ts"),
    ...(alone ? [resolve(directory, "roku", "coverage.ts")] : []),
  ];
  return candidates.find((file) => existsSync(file));
}

/** Sums the entries of every exported table of a coverage file. */
async function countCoverage(file) {
  const exported = await import(pathToFileURL(file).href);
  const counts = { works: 0, partial: 0, "not-on-roku": 0, total: 0 };
  for (const table of Object.values(exported)) {
    if (!isTable(table)) continue;
    for (const { status } of Object.values(table)) {
      counts[status] += 1;
      counts.total += 1;
    }
  }
  return counts;
}

/**
 * The health facts of every library that a companion under `packagesRoot` serves, sorted by
 * library name: `{ library, companion, version, range, coverage, modules, absent, views,
 * setup, replacedFiles }`. `coverage` is undefined when the companion has no coverage file
 * for the library.
 */
export async function libraryHealth(packagesRoot) {
  const rows = [];
  const names = existsSync(packagesRoot) ? readdirSync(packagesRoot).sort() : [];
  for (const name of names) {
    const directory = resolve(packagesRoot, name);
    const manifestPath = resolve(directory, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const sections = sectionsOf(manifest["react-native-roku"]);
    const served = new Set(sections.map(([library]) => library));
    // A library that needs nothing from native code has a coverage file and no section.
    const rokuDirectory = resolve(directory, "roku");
    if (sections.length > 1 && existsSync(rokuDirectory))
      for (const entry of readdirSync(rokuDirectory, { withFileTypes: true }))
        if (
          entry.isDirectory() &&
          !served.has(entry.name) &&
          Object.hasOwn(manifest.peerDependencies ?? {}, entry.name) &&
          existsSync(resolve(rokuDirectory, entry.name, "coverage.ts"))
        )
          sections.push([entry.name, undefined]);
    for (const [library, section] of sections) {
      const file = coverageFile(directory, library, sections.length === 1);
      const modules = Object.entries(section?.nativeModules ?? {});
      rows.push({
        library,
        companion: manifest.name,
        version: manifest.version,
        range: manifest.peerDependencies?.[library],
        coverage: file ? await countCoverage(file) : undefined,
        modules: modules.filter(([, target]) => target !== null).map(([module]) => module),
        absent: modules.filter(([, target]) => target === null).map(([module]) => module),
        views: Object.keys(section?.nativeComponents ?? {}),
        setup: section?.setup !== undefined,
        replacedFiles: Object.keys(section?.files ?? {}).length,
        supplied: section !== undefined,
      });
    }
  }
  return rows.sort((a, b) => (a.library < b.library ? -1 : a.library > b.library ? 1 : 0));
}

/** The table, one line for each library. */
export function formatHealth(rows) {
  const header = [
    "Library",
    "Written for",
    "Works",
    "Partial",
    "Not on Roku",
    "Replaced files",
    "Companion",
  ];
  const lines = rows.map((row) => [
    row.library + (row.supplied ? "" : " (uses the built-in rewrite)"),
    row.range ?? "any",
    row.coverage ? String(row.coverage.works) : "no record",
    row.coverage ? String(row.coverage.partial) : "",
    row.coverage ? String(row.coverage["not-on-roku"]) : "",
    String(row.replacedFiles),
    `${row.companion}@${row.version}`,
  ]);
  const widths = header.map((title, column) =>
    Math.max(title.length, ...lines.map((line) => line[column].length)),
  );
  const format = (line) =>
    line
      .map((cell, column) => cell.padEnd(widths[column]))
      .join("  ")
      .trimEnd();
  return [format(header), format(widths.map((width) => "-".repeat(width))), ...lines.map(format)]
    .join("\n")
    .concat("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "packages");
  const rows = await libraryHealth(root);
  process.stdout.write(
    process.argv.includes("--json") ? JSON.stringify(rows, null, 2) + "\n" : formatHealth(rows),
  );
}
