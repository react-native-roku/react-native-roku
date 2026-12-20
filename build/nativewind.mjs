import { execFile } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** NativeWind 4 normally runs these two transforms in its Metro configuration. */
export function nativewindProjectPlugin(root) {
  const config = ["js", "cjs", "mjs", "ts"]
    .map((ext) => resolve(root, `tailwind.config.${ext}`))
    .find(existsSync);
  if (!config) return undefined;
  const manifest = resolve(root, "package.json");
  if (!existsSync(manifest)) return undefined;
  const { dependencies, devDependencies } = JSON.parse(readFileSync(manifest, "utf8"));
  if (!dependencies?.nativewind && !devDependencies?.nativewind) return undefined;
  const require = createRequire(manifest);
  let native;
  let cli;
  try {
    native = require.resolve("nativewind/package.json");
    if (!require(native).version.startsWith("4.")) return undefined;
    cli = require.resolve("tailwindcss/lib/cli.js");
  } catch (error) {
    if (error?.code !== "MODULE_NOT_FOUND") throw error;
    return undefined;
  }
  const nativewindRequire = createRequire(realpathSync(native));
  const appRoot = realpathSync(root);
  function inApplication(path) {
    const file = relative(appRoot, path);
    return (
      !isAbsolute(file) &&
      file !== ".." &&
      !file.startsWith(".." + sep) &&
      !file.split(sep).includes("node_modules")
    );
  }
  return {
    name: "react-native-roku:nativewind-project",
    setup(builder) {
      builder.onResolve({ filter: /^react\/jsx-(?:dev-)?runtime$/ }, ({ importer, path }) => {
        if (!importer || !inApplication(importer)) return undefined;
        return { path: require.resolve(path.replace(/^react\//, "nativewind/")) };
      });
      builder.onLoad({ filter: /[.]css$/ }, async ({ path }) => {
        if (
          !inApplication(path) ||
          !/@tailwind\s+(?:utilities|components|base)\s*;/.test(readFileSync(path, "utf8"))
        )
          return undefined;
        try {
          const { cssToReactNativeRuntime } = nativewindRequire(
            "react-native-css-interop/css-to-rn",
          );
          const { stdout } = await run(
            process.execPath,
            [cli, "--input", path, "--config", config],
            {
              cwd: appRoot,
              env: { ...process.env, NATIVEWIND_OS: "roku" },
              maxBuffer: 16 * 1024 * 1024,
              timeout: 30_000,
            },
          );
          const css = cssToReactNativeRuntime(Buffer.from(stdout), {
            inlineRem: 14,
            ignorePropertyWarningRegex: ["^--tw-"],
            grouping: ["^group(/.*)?"],
          });
          return {
            loader: "js",
            contents: `import {StyleSheet} from "nativewind";StyleSheet.registerCompiled(${JSON.stringify(css)});`,
            watchFiles: [path, config],
          };
        } catch (error) {
          return {
            loader: "empty",
            warnings: [
              { text: `NativeWind could not compile ${relative(appRoot, path)}: ${error.message}` },
            ],
            watchFiles: [path, config],
          };
        }
      });
    },
  };
}

/** The pinned 0.2.6 standalone observable hooks subscribe during render but
 * omit unmount cleanup. Keep this correction target-scoped and reject drift. */
export function retainNativewindHookLifetimes(source) {
  const colorNeedle =
    "    (0, observable_1.cleanupEffect)(effect);\n    return {\n        colorScheme:";
  const variableNeedle = "    let value = (0, styles_1.getVariable)(name, context, effect);";
  if (source.split(colorNeedle).length !== 2 || source.split(variableNeedle).length !== 2)
    throw Error(
      "Review the pinned NativeWind observable-hook lifetimes before updating the Roku adapter",
    );
  return source
    .replace(
      colorNeedle,
      `    (0, react_1.useEffect)(() => {\n        appearance_observables_1.colorScheme.get(effect);\n        return () => (0, observable_1.cleanupEffect)(effect);\n    }, [effect]);\n${colorNeedle}`,
    )
    .replace(
      variableNeedle,
      `    (0, react_1.useEffect)(() => {\n        const current = (0, styles_1.getVariable)(name, context, effect);\n        if (current && typeof current === "object" && "get" in current) current.get(effect);\n        return () => (0, observable_1.cleanupEffect)(effect);\n    }, [effect, name, context]);\n${variableNeedle}`,
    );
}

/** Resolve only the approved portable NativeWind engine's native-style leaves. */
export function nativewindLeaf(specifier, importer, require) {
  if (
    !specifier.startsWith(".") ||
    !/[\\/]node_modules[\\/](?:nativewind|react-native-css-interop)[\\/]/.test(importer)
  )
    return null;
  const base = resolve(dirname(importer), specifier),
    extension = extname(base);
  const candidates = extension
    ? [base.slice(0, -extension.length) + ".native" + extension]
    : [base + ".native.js", resolve(base, "index.native.js")];
  for (const path of candidates) {
    try {
      return require.resolve(path);
    } catch {}
  }
  return null;
}

/** Pinned NativeWind registration interop; consumer-specific CSS stays outside. */
export function prepareNativewindInterop(
  source,
  interopModule = "react-native-roku/interop/nativewind",
) {
  const needle = "exports.interopComponents.set(baseComponent, component);";
  const registration = "exports.interopComponents = new Map();";
  for (const value of [needle, registration])
    if (source.split(value).length !== 2)
      throw Error(
        "Review the pinned NativeWind component registry before updating the Roku adapter",
      );
  return retainNativewindHookLifetimes(source)
    .replace(
      needle,
      `if (baseComponent === require("react-native").Pressable) component = require(${JSON.stringify(interopModule)}).withPressableStyleCallbacks(component);\n${needle}`,
    )
    .replace(
      registration,
      `${registration}\nrequire(${JSON.stringify(interopModule)}).installStyleInterop(component => exports.interopComponents.get(component) || component);`,
    );
}

export function prepareNativewindPreferences(source) {
  const needle = ".isReduceMotionEnabled()?.then(exports.isReduceMotionEnabled.set);";
  if (source.split(needle).length !== 2)
    throw Error("Review the pinned NativeWind preference probe before updating the Roku adapter");
  return source.replace(
    needle,
    '.isReduceMotionEnabled()?.then(exports.isReduceMotionEnabled.set, error => { if (error?.code !== "C25_PREFERENCE_PENDING") throw error; console.warn("ROKU_PREFERENCE_PENDING", error.message); });',
  );
}

/** TextInput already owns focus events. A synthetic no-op press for its focus
 * styles must not turn the adapter's internal text display into pressable text.
 * Keep authored press props explicit, and preserve the other component paths. */
export function prepareNativewindInputState(source) {
  const needle = `            handlers.onPress = (event) => {
                sharedState.originalProps?.onPress?.(event);
            };`;
  if (source.split(needle).length !== 2)
    throw Error("Review the pinned NativeWind state-event bridge before updating the Roku adapter");
  return source.replace(
    needle,
    `            if (component !== react_native_1.TextInput || sharedState.originalProps?.onPress) {
${needle}
            }`,
  );
}
