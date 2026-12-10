import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const source = realpathSync(fileURLToPath(new URL("../src", import.meta.url)));
const normalizeColors = createRequire(import.meta.url).resolve("@react-native/normalize-colors");
const shared = new Set(
  [
    "layout/textLayout",
    "layout/textSegmentation",
    "react-native/NativeSystemState",
    "services/dateEnglish",
  ].map((file) => resolve(source, file)),
);

/** Resolve these leaves once in the SDK's final module graph. The standalone
 * frontend in browser preview has no SDK graph and bundles its own copies. */
export function sharedRuntimeModules() {
  return {
    name: "react-native-roku:shared-runtime-modules",
    setup(build) {
      build.onResolve(
        {
          filter:
            /^(?:@react-native\/normalize-colors|\.{1,2}\/(?:.*\/)?(?:textLayout|textSegmentation|NativeSystemState|dateEnglish))$/,
          namespace: "file",
        },
        ({ importer, kind, path, resolveDir }) => {
          if (kind !== "import-statement" || !importer.startsWith(source + sep)) return;
          if (path === "@react-native/normalize-colors")
            return { path: normalizeColors, external: true };
          const target = resolve(resolveDir, path);
          if (shared.has(target)) return { path: target + ".ts", external: true };
        },
      );
    },
  };
}
