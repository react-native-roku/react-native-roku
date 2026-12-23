import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RokuUserError } from "./errors.mjs";
import { inspectPackage } from "./packageInspection.mjs";
import { nativeDeclarations, readSections } from "./libraryNativeModules.mjs";

/** Local source hints. Only the app build can tell which files and providers win. */
export function checkLibrary(directory) {
  const path = join(directory, "package.json");
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new RokuUserError(
      `Cannot read ${path}. Choose a library directory with a valid package.json.`,
    );
  }
  const name = manifest?.name;
  if (typeof name !== "string" || !name) throw new RokuUserError(`${path} needs a package name.`);
  const field = manifest["react-native-roku"];
  if (field !== undefined && (!field || typeof field !== "object" || Array.isArray(field)))
    throw new RokuUserError(`${path}: "react-native-roku" must be an object.`);

  const declarations = [];
  for (const section of readSections(path, field)) {
    for (const { key, itemName, file } of nativeDeclarations(path, section))
      declarations.push({
        library: section.library ?? name,
        kind: key,
        name: itemName,
        absent: file === null,
      });
  }

  const scan = inspectPackage(directory);
  const review = (kind) =>
    scan[kind].filter(
      (item) =>
        !declarations.some(
          (binding) => binding.library === name && binding.kind === kind && binding.name === item,
        ),
    );
  const modules = review("nativeModules");
  const views = review("nativeComponents");
  const steps = [];
  if (modules.length)
    steps.push(
      "Check which module calls the operation reaches. Supply a nativeModules factory only for a missing service.",
    );
  if (views.length)
    steps.push("Check the native view names and events. Use nativeComponents for a missing view.");
  if (scan.platformOnlyFiles.length)
    steps.push(
      "Check platform-only imports in the bundle. Isolate a failing import in a .roku file.",
    );
  if (
    scan.dynamic ||
    scan.incomplete ||
    (scan.hasNativeCode && !scan.nativeComponents.length && !scan.nativeModules.length)
  )
    steps.push("Inspect the operation manually for native calls the scan could not identify.");
  if (declarations.length)
    steps.push(
      "Verify the packed provider in a consumer. Exercise success, unavailable behavior and cleanup.",
    );
  else
    steps.unshift(
      "Try the ordinary import and one real operation unchanged first. If they work, keep the test and stop.",
    );
  return {
    name,
    ...scan,
    declarations,
    review: { nativeModules: modules, nativeComponents: views },
    steps,
  };
}

export function renderLibraryCheck(report) {
  const lines = [`Roku source check for ${JSON.stringify(report.name)}`];
  for (const [label, values] of [
    ["Modules to review", report.review.nativeModules],
    ["Views to review", report.review.nativeComponents],
    ["Platform-only files", report.platformOnlyFiles],
  ])
    if (values.length) {
      const names = values.slice(0, 6).map((value) => JSON.stringify(value));
      if (values.length > names.length)
        names.push(`and ${values.length - names.length} more (see --json)`);
      lines.push(label + ": " + names.join(", "));
    }
  for (const { library, kind, name, absent } of report.declarations)
    lines.push(
      `${JSON.stringify(library)} ${kind} ${JSON.stringify(name)} — ${absent ? "declared absent" : "file found"}`,
    );
  if (report.incomplete) lines.push("Some files were unreadable or exceeded scan limits.");
  if (report.dynamic) lines.push("Some native names are computed at runtime.");
  return [
    ...lines,
    ...report.steps,
    "Static hints only. See docs/porting-a-library.md for the examples and consumer checks.",
  ].join("\n");
}
