/** Each experiment branch registers the switches implemented by its runtime. */
export const experimentNames = Object.freeze(["direct-commit"]);

export function performanceOptions(
  { experiments = [], perfTrace = false } = {},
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
  return { experiments: [...new Set(experiments)].sort(), perfTrace };
}

export function environmentPerformanceOptions(environment = process.env) {
  return performanceOptions({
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
    ...(experiments.includes("direct-commit") && environment.RNR_DISABLE_MASK_REPAINT === "1"
      ? { __RNR_DISABLE_MASK_REPAINT__: "true" }
      : {}),
    ...Object.fromEntries(
      supported.map((name) => [
        "__RNR_EXPERIMENT_" + name.replaceAll("-", "_").toUpperCase() + "__",
        JSON.stringify(experiments.includes(name)),
      ]),
    ),
  };
}
