import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { nativeRootEnginePlugin } from "./nativeRootEngine.mjs";

/**
 * An esbuild plugin for the Roku SDK build that emits the channel's JavaScript as a
 * classic script instead of one IIFE.
 *
 * Hermes on Roku compiles each function lazily, on its first call, and copies the
 * bindings of every enclosing function scope when it does. Inside the SDK's IIFE that
 * is the whole program's top-level bindings (about 2,500 in Player's TV app), so every
 * first call paid for them: about 5 ms per module on a Roku Ultra, and 15 of the app's
 * 25 s start. At script scope the same bindings are properties of the global object,
 * which the compiler does not copy; the app then starts in about 10 s.
 *
 * esbuild's ESM output is that script when the entry exports nothing: it still turns
 * top-level `let`, `const` and `class` into `var` (global lexical bindings would cost
 * the same as the IIFE). `import.meta` stays the empty object the IIFE gave it, and the
 * plugin refuses output that a classic script cannot run (exports, `import.meta`,
 * top-level `await`) rather than ship a channel that fails to parse.
 *
 * A top-level `var` or function becomes a non-configurable global, so code that later
 * installs a global of the same name must assign it, as `installWebRuntime` does.
 */
export function scriptScopePlugin(defines = {}) {
  return {
    name: "react-native-roku:script-scope",
    setup(build) {
      const options = build.initialOptions;
      // Leave CommonJS (the SDK's component library format) and ESM builds alone.
      if ((options.format ?? "iife") !== "iife" || options.globalName) return;
      options.format = "esm";
      // Remove trace code, including clock reads and log arguments, even in an
      // unminified SDK build. The label belongs only to runtime instrumentation.
      if (defines.__RNR_PERF_TRACE__ === "false")
        options.dropLabels = [...(options.dropLabels ?? []), "RNR_PERF"];
      options.define = { "import.meta": "{}", ...options.define, ...defines };
      nativeRootEnginePlugin.setup(build);
      build.onEnd((result) => {
        if (result.errors.length) return;
        const outputs = result.outputFiles
          ? result.outputFiles
              // Without an outfile, esbuild names the one output "<stdout>".
              .filter((file) => /\.[cm]?js$|^<stdout>$/.test(file.path))
              .map((file) => [file.path, file.text])
          : options.outfile
            ? [[options.outfile, readFileSync(options.outfile, "utf8")]]
            : [];
        for (const [path, text] of outputs) assertClassicScript(text, path);
      });
    },
  };
}

/** Throws unless `text` parses as a classic (non-module) script. Nothing runs. */
export function assertClassicScript(text, path = "the Roku JavaScript") {
  try {
    new Script(text, { filename: path });
  } catch (error) {
    throw Error(
      `${path} must be a classic script for Roku OS: ${error.message}. ` +
        "The entry must not export values or use import.meta or top-level await.",
      { cause: error },
    );
  }
}
