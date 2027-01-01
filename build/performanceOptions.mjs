import { RokuUserError } from "./errors.mjs";

const directCommit = "direct-commit";
export const experimentNames = Object.freeze([directCommit]);
export function resolveEngine(engine = "direct", setting = '"engine" in roku.config.json') {
  if (engine !== "direct")
    throw new RokuUserError(
      `${setting} must be "direct". Remove the setting to use Direct. Got ${JSON.stringify(engine)}.`,
    );
  return engine;
}

export function performanceOptions(
  { engine, experiments = [], perfTrace = false } = {},
  supported = experimentNames,
) {
  if (typeof perfTrace !== "boolean") throw Error("perfTrace must be a boolean");
  if (!Array.isArray(experiments)) throw Error("experiments must be an array of names");
  for (const name of experiments) {
    if (
      typeof name !== "string" ||
      !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name) ||
      !supported.includes(name)
    )
      throw Error(`Unknown Roku experiment: ${String(name)}`);
  }
  engine = resolveEngine(engine);
  // Older projects may still opt in to what is now the only renderer.
  const enabled = new Set(experiments);
  enabled.delete(directCommit);
  return { experiments: [...enabled].sort(), perfTrace, engine };
}

export function environmentPerformanceOptions(environment = process.env) {
  return performanceOptions({
    engine: resolveEngine(environment.RNR_ENGINE, "RNR_ENGINE"),
    experiments: environment.RNR_EXPERIMENTS ? environment.RNR_EXPERIMENTS.split(",") : [],
    perfTrace: environment.RNR_PERF_TRACE === "1",
  });
}

export function performanceDefines(
  options,
  supported = experimentNames,
  environment = process.env,
) {
  const { experiments, perfTrace } = performanceOptions(options, supported);
  return {
    __RNR_PERF_TRACE__: JSON.stringify(perfTrace),
    ...(environment.RNR_DISABLE_MASK_REPAINT === "1"
      ? { __RNR_DISABLE_MASK_REPAINT__: "true" }
      : {}),
    ...Object.fromEntries(
      supported
        .filter((name) => name !== directCommit)
        .map((name) => [
          "__RNR_EXPERIMENT_" + name.replaceAll("-", "_").toUpperCase() + "__",
          JSON.stringify(experiments.includes(name)),
        ]),
    ),
  };
}
