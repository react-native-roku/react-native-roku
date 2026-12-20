import { basename, dirname, resolve } from "node:path";
import { realpathSync, rmSync } from "node:fs";
import { directReconcilerPlugin } from "./directReconciler.mjs";
import { nativeRootEnginePlugin } from "./nativeRootEngine.mjs";
export { buildRokuMetroModules } from "./metroFrontend.mjs";
export { createRokuMetroRefreshSession, writeRokuRefreshBootstrap } from "./metroRefresh.mjs";

const realPath = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/**
 * Find the metafile key for an output file. esbuild writes keys relative to
 * the real working directory, so a project reached through a symlink (such as
 * macOS /var -> /private/var) yields keys like "../../var/..." that a plain
 * relative() from the symlinked root does not reproduce.
 */
function metafileOutputKey(metafile, root, output) {
  const targets = new Set([output, resolve(realPath(dirname(output)), basename(output))]);
  for (const base of new Set([root, realPath(root)]))
    for (const key of Object.keys(metafile.outputs))
      if (targets.has(resolve(base, key)) || targets.has(resolve(realPath(base), key))) return key;
  return undefined;
}

/** SDK transformations run per input module. Bound frontend modules for every
 * consumer while retaining a single application entry and linker-owned state. */
export async function buildRokuReactModules(
  configuration,
  { partition = true, maxModuleBytes = 2 * 1024 * 1024, inlineRequires = false } = {},
) {
  const { build } = await import("esbuild");
  const root = configuration.absWorkingDir ?? process.cwd();
  if (
    !configuration.outfile ||
    !Array.isArray(configuration.entryPoints) ||
    configuration.entryPoints.length !== 1 ||
    typeof configuration.entryPoints[0] !== "string"
  )
    throw Error("A Roku React frontend needs one file entry and an outfile");
  if (!Number.isSafeInteger(maxModuleBytes) || maxModuleBytes <= 0)
    throw Error("Invalid frontend module budget");
  configuration = {
    ...configuration,
    ...(configuration.define?.__RNR_PERF_TRACE__ === "false" && {
      dropLabels: [...(configuration.dropLabels ?? []), "RNR_PERF"],
    }),
    plugins: [nativeRootEnginePlugin, directReconcilerPlugin, ...(configuration.plugins ?? [])],
  };
  if (inlineRequires) {
    const { inlineRequirePlugins } = await import("./inlineRequires.mjs");
    configuration.plugins = await inlineRequirePlugins(build, configuration);
  }
  let result = await build({ ...configuration, metafile: true });
  if (!partition) return result;
  const written = new Set();
  const remember = (value) => {
    if (configuration.write !== false)
      for (const path of Object.keys(value.metafile.outputs)) written.add(resolve(root, path));
  };
  const finish = (value) => {
    const retained = new Set(
      Object.keys(value.metafile.outputs).map((path) => resolve(root, path)),
    );
    // Only retire files written by this invocation. Other output files and
    // buffered builds remain owned by the caller's generation policy.
    for (const path of written) if (!retained.has(path)) rmSync(path, { force: true });
    return value;
  };
  const oversizedModules = (value) =>
    Object.entries(value.metafile.outputs).filter(
      ([path, file]) => /\.[cm]?js$/.test(path) && file.bytes > maxModuleBytes,
    );
  remember(result);
  if (!oversizedModules(result).length) return finish(result);
  const output = resolve(root, configuration.outfile);
  const weights = Object.entries(
    result.metafile.outputs[metafileOutputKey(result.metafile, root, output)]?.inputs ?? {},
  )
    // A module a plugin made (`roku-default-interop:/path`) is not a file an entry can name.
    .filter(
      ([path]) =>
        /\.[cm]?[jt]sx?$/.test(path) && !path.startsWith("<") && !/^[A-Za-z][\w-]+:/.test(path),
    )
    .sort((a, b) => b[1].bytesInOutput - a[1].bytesInOutput);
  let oversized = [];
  for (const count of [128, 256, 512]) {
    const anchors = weights.slice(0, count).map(([path]) => resolve(root, path));
    result = await build({
      ...configuration,
      metafile: true,
      outfile: undefined,
      outdir: resolve(output, ".."),
      entryPoints: {
        [basename(output).replace(/\.[^.]+$/, "")]: configuration.entryPoints[0],
        ...Object.fromEntries(anchors.map((path, index) => [`partitions/module-${index}`, path])),
      },
      splitting: true,
      outExtension: { ".js": ".mjs" },
      chunkNames: "chunks/[name]-[hash]",
    });
    remember(result);
    oversized = oversizedModules(result);
    if (!oversized.length) return finish(result);
    if (anchors.length === weights.length) break;
  }
  throw Error(
    `Review frontend partitioning before SDK transformation: ${oversized.map(([path, value]) => `${path} (${value.bytes} bytes)`).join(", ")}`,
  );
}
