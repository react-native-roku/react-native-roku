import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import {
  performanceDefines,
  performanceOptions,
  resolveEngine,
} from "../build/performanceOptions.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: root, maxBuffer: 128 << 20 });
const revision = (ref) =>
  git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}")
    .toString()
    .trim();
const options = {};
for (const arg of process.argv.slice(2)) {
  if (arg === "--") continue;
  const match = /^--(experiments|compare)=(.+)$/.exec(arg);
  if (!match || match[1] in options)
    throw Error("Usage: pnpm bench:host [--experiments=a,b] [--compare=git-ref]");
  options[match[1]] = match[2];
}
const experiments = options.experiments?.split(",");
const selected = performanceOptions({
  // The title proxy measures the planned engine's layout passes.
  engine: resolveEngine(
    process.env.RNR_ENGINE ?? (experiments?.includes("direct-commit") ? "direct" : "planned"),
    "RNR_ENGINE",
  ),
  experiments,
});
const local = resolve(root, ".local");
mkdirSync(local, { recursive: true });
const work = mkdtempSync(resolve(local, "bench-host-"));

async function replay(source, performance, label) {
  const output = resolve(work, label + ".mjs");
  const defines = performanceDefines(performance);
  await build({
    entryPoints: [resolve(root, "benchmarks/title-workload.mjs")],
    outfile: output,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    alias: {
      "@runtime": resolve(source, "src"),
      ...(defines.__RNR_EXPERIMENT_DIRECT_COMMIT__ === "true"
        ? { "@runtime/react-native/createNativeRoot.ts": resolve(source, "src/direct/index.ts") }
        : {}),
    },
    define: {
      ...defines,
      __DEV__: "false",
      "process.env.NODE_ENV": '"development"',
    },
    // Development React enables Profiler.onRender so even a React commit that
    // makes no native writes is counted. Each replay runs in a fresh process.
    banner: {
      js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);',
    },
  });
  return JSON.parse(execFileSync(process.execPath, [output], { encoding: "utf8", cwd: root }));
}
try {
  const commit = revision("HEAD");
  const result = {
    schema: "rnr-title-proxy/v1",
    commit,
    dirty: Boolean(git("status", "--porcelain", "--untracked-files=normal").toString().trim()),
    experiments: selected.experiments,
    phases: await replay(root, selected, "candidate"),
  };
  if (options.compare) {
    const reference = revision(options.compare);
    // Both bundles use the identical installed toolchain and the identical
    // fixture. Refuse a reference that needs a different dependency graph.
    for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml"]) {
      if (!git("show", reference + ":" + file).equals(readFileSync(resolve(root, file))))
        throw Error("Reference dependency graph differs in " + file);
    }
    const source = resolve(work, "reference");
    mkdirSync(source);
    const archive = git("archive", reference, "src");
    execFileSync("tar", ["-xf", "-", "-C", source], { input: archive });
    const phases = await replay(source, { engine: "planned" }, "baseline");
    result.comparison = {
      reference,
      experiments: [],
      phases,
      delta: Object.fromEntries(
        Object.entries(result.phases).map(([phase, counts]) => [
          phase,
          Object.fromEntries(
            Object.entries(counts).map(([name, value]) => [name, value - phases[phase][name]]),
          ),
        ]),
      ),
    };
  }
  console.log(JSON.stringify(result, null, 2));
} finally {
  rmSync(work, { recursive: true, force: true });
}
