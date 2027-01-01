import { checkBindingLevel } from "./bindingImports.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { rendererPeer as inspectRendererPeer } from "./dependencyGraph.mjs";
import { RokuUserError } from "./errors.mjs";
import { inspectPackage } from "./packageInspection.mjs";
import { nativeDeclarations, packageFile, readSections } from "./libraryNativeModules.mjs";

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

  const rendererPeer = field && inspectRendererPeer(path, name, manifest);
  checkBindingLevel(name, manifest);
  const declarations = [];
  const replacements = [];
  const steps = [];
  if (field?.buildPlugin !== undefined) {
    packageFile(path, '"react-native-roku.buildPlugin"', field.buildPlugin, directory);
    declarations.push({
      library: name,
      kind: "buildPlugin",
      name: field.buildPlugin,
      absent: false,
    });
  }
  for (const section of readSections(path, field)) {
    const { spec, at, library = name } = section;
    if (
      section.library &&
      (!/^~\d+\.\d+/.test(manifest.peerDependencies?.[library]) ||
        manifest.peerDependenciesMeta?.[library]?.optional !== true)
    )
      steps.push(`Declare ${library} as an optional peer with a tilde range on the tested minor.`);
    if (spec.setup !== undefined) {
      packageFile(path, at("setup"), spec.setup, directory);
      declarations.push({ library, kind: "setup", name: spec.setup, absent: false });
    }
    if (spec.entry !== undefined) {
      packageFile(path, at("entry"), spec.entry, directory);
      replacements.push({ library, kind: "entry", name: library });
    }
    for (const kind of ["subpaths", "files"]) {
      const map = spec[kind];
      if (map === undefined) continue;
      if (!map || typeof map !== "object" || Array.isArray(map))
        throw new RokuUserError(`${path}: ${at(kind)} must map names to files.`);
      for (const [key, target] of Object.entries(map)) {
        packageFile(path, at(kind), target, directory);
        replacements.push({ library, kind, name: key });
      }
    }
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
  if (rendererPeer?.range === null)
    steps.push(
      "Declare the tested react-native-roku versions in peerDependencies before sharing a binding.",
    );
  else if (rendererPeer && !rendererPeer.optional)
    steps.push(
      "If this package also ships on mobile, mark the react-native-roku peer optional in peerDependenciesMeta.",
    );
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
  if (replacements.length)
    steps.push(
      "Disable each replacement in a test app. Keep only those with a failing operation and a removal test.",
    );
  if (modules.length || views.length || scan.platformOnlyFiles.length)
    steps.push(
      "For a required native call, prefer an optional factory in the library. A separate maintainer can supply a companion.",
    );
  if (declarations.length || replacements.length)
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
    ...(rendererPeer && { rendererPeer }),
    declarations,
    replacements,
    review: { nativeModules: modules, nativeComponents: views },
    steps,
  };
}

export function renderLibraryCheck(report) {
  const lines = [`Roku source check for ${JSON.stringify(report.name)}`];
  if (report.rendererPeer) {
    const { version, range, optional, warning, binding } = report.rendererPeer;
    const requirement =
      range === null
        ? "no peer declared"
        : (optional ? "optional peer " : "peer ") + JSON.stringify(range);
    lines.push(`Renderer ${version} — ${requirement}, binding level ${binding}`);
    if (warning) lines.push("Warning: " + warning);
  }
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
  for (const { library, kind, name } of report.replacements)
    lines.push(
      `Review replacement in ${JSON.stringify(library)} — ${kind} ${JSON.stringify(name)}`,
    );
  if (report.incomplete) lines.push("Some files were unreadable or exceeded scan limits.");
  if (report.dynamic) lines.push("Some native names are computed at runtime.");
  return [
    ...lines,
    ...report.steps,
    "Static hints only. See docs/porting-a-library.md for the examples and consumer checks.",
  ].join("\n");
}
