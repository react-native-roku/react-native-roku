declare const __RNR_STARTUP_TRACE__: boolean;

const flag = "__rnrStartupTrace";
const defined = typeof __RNR_STARTUP_TRACE__ !== "undefined";
// The application bundle is compiled with the build's defines and evaluates before the
// host starts. The Roku SDK compiles the host separately, without them, so a traced
// bundle publishes the setting for the host's copy of this module.
if (defined && __RNR_STARTUP_TRACE__) (globalThis as Record<string, unknown>)[flag] = true;

/**
 * Logs `RNR_T <phase> <ms>` for benchmarks/startup.mjs when the channel was built with
 * RNR_STARTUP_TRACE=1. Other builds define the constant false and never log.
 */
export function startupMark(phase: string): void {
  if (defined ? __RNR_STARTUP_TRACE__ : (globalThis as Record<string, unknown>)[flag] === true)
    console.log("RNR_T " + phase + " " + Date.now());
}
