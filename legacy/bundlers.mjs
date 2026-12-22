import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { findPackage } from "../build/packageResolution.mjs";
import { resolveRuntime } from "../build/index.mjs";
import { expoConfigFiles } from "../build/appManifest.mjs";
import { expoConstantsSource, writeExpoConstantsModule } from "./expoConstants.mjs";
import { usesAdapter } from "../build/libraryNativeModules.mjs";
import { expoSymbolViewFile, prepareExpoSymbolView } from "./expoSymbolFonts.mjs";
import { expoAvPlaybackFile, prepareExpoAvPlayback } from "./expoAvPlayback.mjs";
import { storeAndCrashEntry } from "./storeAndCrashEntries.mjs";
import { firebaseNativeModuleWeb, prepareFirebaseNativeModules } from "./firebase.mjs";
/** An installed Roku v6 video package opts an app into the same component for both import names. */
export function installedVideoEntry(root) {
  const name = "react-native-video-roku";
  const found = findPackage(name, root);
  if (found?.manifest.name !== name) return undefined;
  // A parent installation can be either a workspace hoist or an unrelated checkout.
  // A project must name the fork to opt into replacing its canonical video import.
  if (found.directory !== resolve(root, "node_modules", name)) {
    const manifestPath = resolve(root, "package.json");
    if (!existsSync(manifestPath)) return undefined;
    const project = JSON.parse(readFileSync(manifestPath, "utf8"));
    const sections = [
      "dependencies",
      "optionalDependencies",
      "peerDependencies",
      "devDependencies",
    ];
    if (!sections.some((section) => Object.hasOwn(project[section] ?? {}, name))) return undefined;
  }
  const entry = found.manifest.roku;
  if (typeof entry !== "string" || !entry || isAbsolute(entry)) return undefined;
  const path = resolve(found.directory, entry);
  const inside = relative(found.directory, path);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) return undefined;
  try {
    return statSync(path).isFile() ? path : undefined;
  } catch {
    return undefined;
  }
}

export function transform(path, src) {
  if (expoAvPlaybackFile.test(path)) return prepareExpoAvPlayback(src, path);
  if (expoSymbolViewFile.test(path)) return prepareExpoSymbolView(src);
  if (firebaseNativeModuleWeb.test(path)) return prepareFirebaseNativeModules(src);
  return src;
}
import { writeEnvConfigModule, envConfigSource } from "./envConfig.mjs";
import { envConfigPath } from "../build/envConfig.mjs";
export function bundler(root, library, ownModules, metro) {
  const supplied = library.packages;
  const constants =
    metro &&
    usesAdapter(library, "expo-constants") &&
    !ownModules.has("expo-constants") &&
    !supplied.has("expo-constants")
      ? writeExpoConstantsModule(root)
      : undefined;
  const video =
    library.legacyAdapters && !supplied.has("react-native-video") && installedVideoEntry(root);
  return {
    resolve(name, importer, fallback) {
      if (fallback && name === "react-native-config")
        return metro
          ? { path: writeEnvConfigModule(root) }
          : { path: name, namespace: "roku-env-config" };
      if (video && (name === "react-native-video" || name === "react-native-video-roku"))
        return { path: video };
      const sdk = library.legacyAdapters && storeAndCrashEntry(name, importer, root);
      if (sdk) return { path: sdk };
      if (name === "expo-constants" && fallback)
        return metro
          ? constants
            ? { path: constants }
            : undefined
          : { path: name, namespace: "roku-expo-constants" };
    },
    setup(builder) {
      builder.onLoad({ filter: /.*/, namespace: "roku-env-config" }, () => ({
        loader: "js",
        contents: envConfigSource(root),
        watchFiles: [envConfigPath(root)],
        resolveDir: root,
      }));
      if (library.legacyAdapters)
        builder.onLoad({ filter: expoAvPlaybackFile }, ({ path }) => ({
          loader: "jsx",
          contents: prepareExpoAvPlayback(readFileSync(path, "utf8"), path),
        }));
      if (library.legacyAdapters)
        builder.onLoad({ filter: expoSymbolViewFile }, ({ path }) => ({
          loader: "jsx",
          contents: prepareExpoSymbolView(readFileSync(path, "utf8")),
        }));
      // React Native Firebase's web fallback gets an empty [DEFAULT] app and a Crashlytics
      // that records nothing (build/firebase.mjs).
      if (library.legacyAdapters)
        builder.onLoad({ filter: firebaseNativeModuleWeb }, (args) => ({
          loader: "js",
          contents: prepareFirebaseNativeModules(readFileSync(args.path, "utf8")),
        }));
      builder.onLoad({ filter: /.*/, namespace: "roku-expo-constants" }, () => ({
        loader: "js",
        contents:
          expoConstantsSource(root) ??
          `export { default } from ${JSON.stringify(resolveRuntime("expo-constants"))};
export * from ${JSON.stringify(resolveRuntime("expo-constants"))};`,
        watchFiles: ["package.json", ...expoConfigFiles].map((file) => resolve(root, file)),
        resolveDir: root,
      }));
    },
  };
}
