import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

export const expoConfigFiles = ["app.json", "app.config.js", "app.config.ts"];
const specifier = "expo-constants";

function installedLoader(root) {
  const fromApp = createRequire(resolve(root, "package.json"));
  for (const owner of [null, "expo", specifier]) {
    try {
      const require = owner ? createRequire(fromApp.resolve(owner + "/package.json")) : fromApp;
      return require.resolve("@expo/config");
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND" && error.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED")
        throw error;
    }
  }
}

/**
 * The app's evaluated Expo config (the `expo` section of `app.json`, or what `app.config.js`
 * computes), or undefined when the app has none.
 */
export function expoAppConfig(root) {
  const loader = installedLoader(root);
  const appJson = resolve(root, "app.json");
  // Evaluate dynamic Expo config and strip internal fields. Native prebuild
  // plugins require iOS or Android build inputs that a Roku bundle does not use.
  // Never expose the full native config when the public loader is absent.
  if (!loader && expoConfigFiles.slice(1).some((file) => existsSync(resolve(root, file))))
    throw new Error("Install @expo/config to evaluate dynamic Expo configuration for Roku.");
  return loader
    ? createRequire(import.meta.url)(loader).getConfig(root, {
        isPublicConfig: true,
        skipPlugins: true,
        skipSDKVersionRequirement: true,
      }).exp
    : existsSync(appJson)
      ? staticManifest(JSON.parse(readFileSync(appJson, "utf8")))
      : undefined;
}

function staticManifest(json) {
  if (!json || typeof json !== "object") return undefined;
  if (Object.hasOwn(json, "expo")) return publicStaticConfig(json.expo);
  // A plain React Native app.json usually contains only name and displayName.
  if (typeof json.slug !== "string" || !json.slug.trim() || typeof json.name !== "string")
    return undefined;
  return publicStaticConfig(json);
}

// Keep the static fallback aligned with Expo's public config boundary.
function publicStaticConfig(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) return undefined;
  for (const key of ["_internal", "hooks", "mods"]) delete config[key];
  for (const platform of ["ios", "android"]) delete config[platform]?.config;
  delete config.updates?.codeSigningCertificate;
  delete config.updates?.codeSigningMetadata;
  return config;
}
