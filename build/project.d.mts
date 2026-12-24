import type { FontFamilyGroups } from "../src/layout/fontFaces.mjs";
import type { RokuBuildProfile } from "./environment.mjs";
type SourcePlatform = "roku" | "tv" | "native" | "android" | "ios" | "default";
/** A single discovery result shared between the custom entry and either bundler. */
export type LibraryBindings = {
  library: {
    readonly packages: ReadonlySet<string>;
    readonly entries: ReadonlyMap<string, string>;
  };
  code: string;
  warnings: string[];
};
export declare function prepareLibraryBindings(
  root: string,
  additionalDependencies?: readonly string[],
): LibraryBindings;
export interface RokuProjectConfig {
  /** Maximum pixel edge for packaged static images, with no cap by default. */
  maxImageDimension?: number;
  name: string;
  /** Packages explicitly trusted to run build-time hooks. */
  buildPlugins?: string[];
  nativeProviders?: {
    nativeModules?: Record<string, string>;
    nativeComponents?: Record<string, string>;
  };
  trustedLibraries?: string[];
  /** Resolve duplicate React context packages with matching versions from the app. */
  sharedPackages?: string[];
  /** Component path or an installed plugin's entry. */
  entry: string;
  routes?: string;
  displayName?: string;
  /**
   * Channel version as "MAJOR.MINOR.BUILD", written to the manifest's
   * major_version, minor_version and build_version. Defaults to the numeric
   * part of the app's package.json version, then "0.1.0".
   */
  version?: string;
  entryMode?: "component" | "registry" | "mount";
  bundler?: "esbuild" | "metro";
  /** Evaluate bound imports at their first read in esbuild builds. Defaults to false. */
  inlineRequires?: boolean;
  /** Public names available to import from @env, read from the app's dotenv file. */
  dotenvImports?: string[];
  /**
   * Run the React Compiler over the app's own source in esbuild builds.
   * Defaults to true; set false to opt out. Metro apps use their Babel config.
   */
  reactCompiler?: boolean;
  /** Use the renderer’s pinned React for all Roku frontend imports, including JSX runtimes. Defaults to false. */
  rendererReact?: boolean;
  /**
   * Signal Roku's AppLaunchComplete beacon once the first React commit is on screen.
   * Defaults to true; set false when the first screen is a placeholder.
   */
  launchCompleteBeacon?: boolean;
  /**
   * Experimental. Receive the remote through a native router that moves focus on the render
   * thread from targets JavaScript prepares, so focus keeps up while JavaScript is busy.
   * Defaults to false.
   */
  focusEngine?: boolean;
  /** Publish focus selectors for lab journeys, using native focus or a single selected button. */
  labFocus?: "native" | "selected-button";
  /** Commit engine. Direct is the default. Planned is deprecated. */
  engine?: "direct" | "planned";
  /** Named performance experiments available in this runtime. */
  experiments?: readonly string[];
  /** Emit renderer category timings to the console. */
  perfTrace?: boolean;
  /** Fail at the chosen compatibility fallbacks in both development and production. */
  strictFallbackCodes?: readonly (
    | "C03_VIEW_ID"
    | "C03_GAP"
    | "C04_RASTER_SIZE"
    | "C05_LIST_VIEWABILITY_PAIRS"
    | "C03_NATIVE_COMPONENT"
    | "C21_MMKV_ENCRYPTION"
  )[];
  /**
   * Set sdk_instant_resume=1 so Home suspends the channel and a later launch resumes it.
   * Defaults to false: on Roku OS 16, Home pressed while the channel is still loading
   * leaves a resumed channel that never finishes starting.
   */
  instantResume?: boolean;
  /** Declare Widevine support in the channel manifest. Defaults to false. */
  widevine?: boolean;
  /** Receive links in a running channel. Defaults to true for file-based route entry points. */
  inputLaunch?: boolean;
  storageNamespace?: string;
  mountOptions?: Record<string, unknown>;
  /** Scene and unset text colors. Light uses a white scene and black text, dark uses a dark scene and white text. */
  colorDefaults?: "light" | "dark";
  background?: string;
  /** Project-relative PNG or JPEG files for the Roku Home icons. */
  icon?: Partial<Record<"hd" | "fhd", string>>;
  /** Project-relative PNG or JPEG files for the native launch splash. */
  splash?: Partial<Record<"sd" | "hd" | "fhd", string>>;
  /** Prefer a native Label for single-style text with tracking or a shadow. Defaults to exact. */
  text?: { fidelity: "exact" | "native"; exactFaces?: readonly string[] };
  fonts?: {
    defaultFamily: string;
    assets: Record<string, string>;
    families?: FontFamilyGroups;
    variants?: readonly "tabular-nums"[];
  };
  viewport?: { width: number; height: number };
  /** Use native HD/FHD design coordinates and device-density paint (default true). */
  nativeUiResolution?: boolean;
  dev?: { port: number };
  /** Where `react-native-roku run` sideloads by default; `--device` and `ROKU_HOST` win. */
  device?: { host?: string };
  /** The app's own Roku version of a package with Android or iOS code: an import
   * path such as "some-package" mapped to a file in the app ("./src/roku/x.ts"). */
  modules?: Record<string, string>;
  /** false, or the order in which a missing Roku file falls back to a platform file. */
  /** Priority of sibling source files for relative imports in each scope. */
  platformFileOrder?: Partial<Record<"app" | "dependencies", SourcePlatform[]>>;
  platformFallback?: false | Array<"android" | "ios">;
}
/** Where `buildRokuProject` writes the channel ZIP for a profile. */
export declare function rokuZipPath(root: string, profile: string): string;
export declare function readRokuConfig(root?: string): RokuProjectConfig & {
  engine: NonNullable<RokuProjectConfig["engine"]>;
  fonts: NonNullable<RokuProjectConfig["fonts"]>;
  viewport: { width: number; height: number };
  colorDefaults: NonNullable<RokuProjectConfig["colorDefaults"]>;
  appearanceDefault?: RokuProjectConfig["colorDefaults"];
  background: string;
  version: string;
  displayName: string;
  bundler: "esbuild" | "metro";
  reactCompiler: boolean;
};
/** The top-level keys `roku.config.json` understands (`$schema` is also allowed). */
export declare const rokuConfigKeys: readonly string[];
/**
 * Warnings that do not stop a build, such as a mistyped key that would be
 * ignored. Each message names the file and key and suggests the closest known key.
 */
export declare function rokuConfigWarnings(root?: string): string[];
export declare function resolveProjectFont(root: string, specifier: string): string;
export declare function generateSdkEntry(options: {
  directory: string;
  name?: string;
  displayName?: string;
  mountModule?: string;
  mountExport?: string;
  mountOptions?: Record<string, unknown>;
  fontsModule?: string;
  defaultFamily?: string;
  fontFamilies?: FontFamilyGroups;
  componentsModule?: string;
  viewport?: { width: number; height: number };
  /** Use native HD/FHD design coordinates and device-density paint (default true). */
  nativeUiResolution?: boolean;
  background?: string;
  storageNamespace?: string;
  launchCompleteBeacon?: boolean;
  focusEngine?: boolean;
  svgAtlasModule?: string;
  cornerMasksModule?: string;
  staticAssetsModule?: string;
  buildIdentity?: {
    inputFingerprint?: string;
    runtimeSha256?: string;
    frontendGraphSha256?: string;
  };
}): { anchor: string; scene: string; entry: string; mainSource: string };
export declare function prepareRokuProject(
  root?: string,
  options?: {
    outputDirectory?: string;
    frontend?: boolean;
    profile?: RokuBuildProfile;
    refresh?: import("./metroRefresh.mjs").RokuMetroRefreshContext;
    preview?: boolean;
  },
): Promise<{
  config: ReturnType<typeof readRokuConfig>;
  directory: string;
  generated: string;
  profile: RokuBuildProfile;
  fonts: ReturnType<typeof import("./fontVariants.mjs").prepareRokuFontAssets>;
  fontMetrics?: Record<
    string,
    import("../dist/types/layout/packagedFontMetrics.js").PackagedFontFace
  >;
  imageAssets: Record<string, import("./assets.cjs").RokuImageAssetRecord>;
  soundAssets: Record<string, { source: string; type: "wav" }>;
  audioAssets: Record<string, { source: string; type: "mp3" }>;
  videoAssets: Record<string, { source: string; type: "mp4" }>;
  imageDirectory: string;
  refreshGraph?: import("./metroRefresh.mjs").RokuMetroRefreshGraph;
  native: { anchor: string; scene: string; entry: string; mainSource: string };
}>;
/** Rewrites let and const in each built `.js` file of `directory` as function-scoped var
 * (Roku's Hermes gives them function scope), composing each `.map`. Custom pipelines that
 * build with `createRokuSdkConfiguration` run it on `dist/sdk/bundle/source/compiled`. */
export declare function lowerBlockScoping(
  directory: string,
  options?: { compact?: boolean },
): string[];
/** Roku SDK `rk` arguments for building the generated host in this profile. */
export declare function rokuSdkBuildArguments(profile?: "production" | "development"): string[];
export declare function buildRokuProject(
  root?: string,
  options?: {
    profile?: RokuBuildProfile;
    /** "stderr" sends the Roku SDK build's own output to stderr (for JSON callers). */
    sdkOutput?: "inherit" | "stderr";
  },
): Promise<{ bundle: string; zip: string; profile: RokuBuildProfile; warnings: string[] }>;
/** The build warning for a Metro configuration that turns inline requires off. */
export declare const inlineRequiresWarning: string;
export declare function doctorRokuProject(root?: string): {
  status: string;
  checks: Array<{ name: string; status: string; message?: string }>;
  deviceQualified: boolean;
  qualification: string;
};
export declare function buildRokuPreview(
  root?: string,
  options?: {
    outputDirectory?: string;
    profile?: RokuBuildProfile;
    refresh?: import("./metroRefresh.mjs").RokuMetroRefreshContext;
  },
): Promise<string>;
export declare function devRokuProject(
  root?: string,
  /** `human` prints one sentence per build state instead of a JSON line. */
  options?: { profile?: RokuBuildProfile; human?: boolean },
): Promise<void>;
export declare function createRokuProjectDevServer(
  root?: string,
  options?: {
    profile?: RokuBuildProfile;
    port?: number;
    onBuild?: (state: import("./dev.mjs").DevState) => void;
  },
): Promise<
  Awaited<ReturnType<typeof import("./dev.mjs").createRokuDevServer>> & {
    workspaceDirectory: string;
  }
>;
export { prepareRokuFontAssets } from "./fontVariants.mjs";

/** The Roku SDK pipeline a react-native-roku channel builds with: `rk build` and
 * `rk dev` emit the channel's JavaScript as a classic script rather than one IIFE, which
 * Hermes on Roku compiles several times faster. `createRokuSdkConfiguration` includes it. */
export declare function rokuSdkPipeline(
  preBuild?: () => Promise<void>,
  performance?: Pick<
    RokuProjectConfig,
    "engine" | "experiments" | "perfTrace" | "strictFallbackCodes" | "colorDefaults"
  > & { appearanceDefault?: RokuProjectConfig["colorDefaults"] },
  profile?: RokuBuildProfile,
): NonNullable<import("@roku-sdk/rsg-ts/roku-config").RokuConfig["pipeline"]>;
export declare function createRokuSdkConfiguration(
  root: string,
  preBuild: () => Promise<void>,
  profile?: RokuBuildProfile,
): import("@roku-sdk/rsg-ts/roku-config").RokuConfig;
