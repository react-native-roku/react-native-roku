/**
 * The `ExpoModulesCore` module the library's lazy installer asks for
 * (`TurboModuleRegistry.get('ExpoModulesCore')?.installModules()`). On Roku
 * `setup` has already installed `globalThis.expo`, so this only matters to a launcher that
 * ran the app without `setup`: it installs the global then.
 */
import { installFromRuntime } from "./setup.ts";

/** The part of react-native-roku's platform object this uses: none. */
type RokuPlatform = object;

export default function createExpoModulesCore(_platform: RokuPlatform) {
  return {
    installModules(): void {
      installFromRuntime();
    },
  };
}
