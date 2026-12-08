export interface CompatibilityApi {
  status: string;
  members: string[];
  props: string[];
  openProps: boolean;
  limitations?: string;
  /** Device journeys that exercised this API; not a qualification. */
  deviceJourneys?: string[];
}
export interface CompatibilityModule {
  adapter: string;
  source: string;
  /** Version of the package installed under this import name. */
  version: string;
  limitations: string;
  contracts: string[];
  device: string;
  exports: Record<string, CompatibilityApi>;
}
export interface ReactNativeCompatibilityModule extends CompatibilityModule {
  /** Reviewed upstream React Native release. */
  reactNativeVersion: string;
  /** Reviewed react-native-tvos release installed under the react-native import name. */
  reactNativeTvosVersion: string;
}
export declare const compatibility: {
  schema: string;
  modules: Record<string, CompatibilityModule> & { "react-native": ReactNativeCompatibilityModule };
  contracts: Record<string, { tests: string[]; scope: string }>;
  deviceJourneys?: Record<
    string,
    {
      summary: string;
      device: { model: string; firmware: string; sdk: string };
      evidence: string[];
    }
  >;
};
/** `__@iterator@213` is `__@iterator`: the number is an internal TypeScript symbol id. */
export declare function stableSymbolName(name: string): string;
export declare function stableSymbolNames(names: readonly string[]): string[];
export declare function discoverAdapterSurface(
  root: string,
  modules?: Record<string, CompatibilityModule>,
): Record<string, Record<string, { members: string[]; props: string[]; openProps: boolean }>>;
/** One use of a registered module found by `auditCompatibility`. */
export interface ApiUse {
  kind: "import" | "member" | "component" | "prop" | "spread";
  /** The registered module: `react-native` or a library in the registry. */
  module: string;
  /** The export used (`default` and `*` for default and namespace imports). */
  name: string;
  /** A member of the export (`Animated.Color`), or of a component's path (`Animated.View`). */
  member?: string;
  prop?: string;
  file: string;
  line: number;
  /** The local file that re-exports it, when it was imported through one. */
  via?: string;
}
export declare function auditCompatibility(options: {
  root: string;
  files: string[];
  libraries?: Record<string, unknown>;
  sourceOnly?: boolean;
  workspacePrefixes?: string[];
  onUse?: (use: ApiUse) => void;
  resolveLocal?: (
    specifier: string,
    fromFile: string,
  ) => Map<string, { specifier: string; name: string }> | null | undefined;
  /** Stores each file's findings by its bytes, path and audit inputs. */
  cache?: {
    enabled: boolean;
    get(key: string): Buffer | undefined;
    put(key: string, data: string | Buffer): void;
  };
}): {
  schema: string;
  status: string;
  deviceQualified: boolean;
  imports: Array<{ module: string }>;
  dynamic: unknown[];
  violations: Array<{ id: string; file: string; line: number; message: string; context: string }>;
  limitations: string[];
};
