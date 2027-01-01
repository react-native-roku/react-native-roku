// Child process of the library scan: runs the Roku frontend build of one scratch
// consumer with the react-native-roku installed in it, and writes what happened
// to a JSON file. The scan's own code reads that file; this script never loads
// anything from the library under test except through the bundler.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { buildRenderHarness } from "./hostRender.mjs";
import { pathToFileURL } from "node:url";

const option = (name) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const consumer = resolve(option("consumer") ?? "");
const outFile = resolve(option("out") ?? "");
if (!option("consumer") || !option("out"))
  throw Error(
    "Usage: --consumer=DIR --out=FILE [--profile=production|development] [--harness=FILE]",
  );
const profile = option("profile") ?? "production";
// `--harness=FILE` also bundles the render step's entry with the installed host test runtime.
const harnessFile = option("harness") && resolve(option("harness"));

const platformPackages = new Set(["react", "react-dom", "scheduler", "react-native-roku"]);
const owner = (path) => {
  const parts = path.split(/[\\/]/);
  const index = parts.lastIndexOf("node_modules");
  if (index < 0 || index + 1 >= parts.length) return null;
  const scoped = parts[index + 1].startsWith("@");
  const name = scoped ? `${parts[index + 1]}/${parts[index + 2]}` : parts[index + 1];
  return { name, root: parts.slice(0, index + (scoped ? 3 : 2)).join(sep) };
};
const serializable = (error) => {
  const source = error?.errors ? error : (error?.cause ?? error);
  return {
    message: String(error?.message ?? error).slice(0, 4000),
    errors: (source?.errors ?? []).slice(0, 20).map((item) => ({
      text: String(item.text ?? "").slice(0, 800),
      file: item.location?.file ?? null,
      line: item.location?.line ?? null,
    })),
  };
};

process.chdir(consumer);
const installed = resolve(consumer, "node_modules/react-native-roku/build");
const started = Date.now();
const record = { ok: false };
try {
  const project = await import(pathToFileURL(resolve(installed, "project.mjs")).href);
  const { adapterModules } = await import(pathToFileURL(resolve(installed, "index.mjs")).href);
  // A library whose Roku native code is supplied (by itself or by a companion package) runs
  // its own files, so it is counted as a bundled package and not as a built-in adapter.
  const suppliedPath = resolve(installed, "libraryNativeModules.mjs");
  const registrations = existsSync(suppliedPath)
    ? (await import(pathToFileURL(suppliedPath).href)).libraryNativeModules(consumer)
    : undefined;
  const supplied = registrations?.packages ?? new Set();
  record.registrations = Object.fromEntries(
    [...supplied].map((name) => [
      name,
      {
        ...(option("operation")
          ? {
              providers: [
                ...new Set(
                  [...(registrations.modules ?? []), ...(registrations.components ?? [])]
                    .filter((item) => (item.for?.name ?? item.package) === name)
                    .map((item) => item.package),
                ),
              ],
            }
          : {}),
        modules: (registrations.modules ?? [])
          .filter((item) => !item.absent && (item.for?.name ?? item.package) === name)
          .map((item) => item.name),
        views: (registrations.components ?? [])
          .filter((item) => (item.for?.name ?? item.package) === name)
          .map((item) => item.name),
        overlays: (registrations.overlays ?? [])
          .filter((item) => item.library === name)
          .map((item) => item.key),
      },
    ]),
  );
  const packageOf = (specifier) =>
    specifier
      .split("/")
      .slice(0, specifier.startsWith("@") ? 2 : 1)
      .join("/");
  const adapted = (specifier) => adapterModules[specifier] && !supplied.has(packageOf(specifier));
  try {
    const result = await project.prepareRokuProject(consumer, { profile });
    record.warnings = result.warnings ?? [];
    record.application = resolve(result.generated, "application.mjs");
    // esbuild writes the metafile on its own; the Metro frontend keeps it in its record.
    const metafilePath = resolve(result.generated, "frontend.metafile.json");
    const metroPath = resolve(result.generated, "frontend.metro.json");
    const metafile = existsSync(metafilePath)
      ? JSON.parse(readFileSync(metafilePath, "utf8"))
      : existsSync(metroPath)
        ? JSON.parse(readFileSync(metroPath, "utf8")).metafile
        : null;
    record.bundler = existsSync(metroPath) ? "metro" : "esbuild";
    if (metafile) {
      if (option("operation")) {
        const { auditCompatibility } = await import(
          pathToFileURL(resolve(installed, "compatibility.mjs")).href
        );
        const target = option("operation");
        const audit = auditCompatibility({
          root: consumer,
          files: ["src/App.tsx"],
          libraries: {
            react: { imports: target === "react-native-video" ? ["*", "createRef"] : ["*"] },
            [target]: { imports: [target === "zustand" ? "createStore" : "default"] },
          },
        });
        record.audit = {
          imports: audit.imports,
          violations: audit.violations.map((v) => v.message),
        };
        record.selectedFiles = Object.keys(metafile.inputs)
          .map((file) => file.split("node_modules/").at(-1))
          .filter(
            (file) =>
              file.startsWith(option("operation") + "/") ||
              file.startsWith("@react-native-roku/adapters/"),
          )
          .sort();
      }
      const packages = {};
      const files = [];
      let outputBytes = 0;
      for (const output of Object.values(metafile.outputs ?? {})) {
        outputBytes += output.bytes ?? 0;
        for (const [path, input] of Object.entries(output.inputs ?? {})) {
          if (!(input.bytesInOutput > 0)) continue;
          // The small module that gives a CommonJS library Babel's default import (build/defaultInterop.mjs).
          if (path.startsWith("roku-default-interop:")) continue;
          const who = owner(resolve(consumer, path));
          if (!who || platformPackages.has(who.name) || adapted(who.name)) continue;
          packages[who.name] ??= { files: 0, bytes: 0 };
          packages[who.name].files += 1;
          packages[who.name].bytes += input.bytesInOutput;
          if (files.length < 4000) files.push({ path: resolve(consumer, path), package: who.name });
        }
      }
      const adapters = new Set();
      for (const input of Object.values(metafile.inputs ?? {}))
        for (const item of input.imports ?? [])
          if (item.original && adapted(item.original)) adapters.add(item.original);
      const { findNativeLibraries } = await import(
        pathToFileURL(resolve(installed, "nativeLibraries.mjs")).href
      );
      record.nativeLibraries = findNativeLibraries(metafile, consumer, supplied);
      record.packages = packages;
      record.files = files;
      record.adaptersUsed = [...adapters].sort();
      record.outputBytes = outputBytes;
    }
    record.ok = true;
    if (harnessFile) {
      try {
        await buildRenderHarness(consumer, harnessFile, undefined, option("operation"));
        record.harness = harnessFile;
      } catch (error) {
        record.harnessError = serializable(error).message;
      }
    }
  } catch (error) {
    record.error = serializable(error);
  }
} catch (error) {
  record.error = serializable(error);
  record.error.loader = true;
}
record.ms = Date.now() - started;
writeFileSync(outFile, JSON.stringify(record));
// A bundler worker can keep the process open after the work is done.
process.exit(0);
