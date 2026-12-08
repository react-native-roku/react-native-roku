import type { Plugin } from "esbuild";

export interface RokuImageAssetsOptions {
  root?: string;
  generatedDirectory: string;
  /** Target raster density. The current logical-pixel host defaults to 1. */
  scale?: number;
  /** Limit the longest packaged edge; authored dimensions are preserved. */
  maxImageDimension?: number;
  /** Clear owned metadata before a new build. Physical assets remain reusable. */
  reset?: boolean;
}
export interface RokuPackagedImage {
  uri: string;
  width: number;
  height: number;
}
export interface RokuImageAssetRecord {
  source: string;
  width: number;
  height: number;
}
export interface RokuUnavailableAsset {
  uri: "";
  type: string;
}
export interface RokuPackagedSound {
  uri: string;
  type: "wav";
}
export interface RokuPackagedAudio {
  readonly uri: string;
  readonly type: "mp3";
}
export interface RokuPackagedVideo {
  uri: string;
  type: "mp4";
}
export interface RokuPackagedFont {
  font: true;
  uri: string;
  type: string;
}
export type RokuAssetRecord = RokuImageAssetRecord | { source: string; type: "wav" };
export interface RokuMetroRasterAsset {
  files: readonly string[];
  scales: readonly number[];
  type: string;
  name?: string;
  width?: number;
  height?: number;
  rokuSource?:
    | RokuPackagedImage
    | RokuUnavailableAsset
    | RokuPackagedSound
    | RokuPackagedAudio
    | RokuPackagedVideo
    | RokuPackagedFont;
}
export declare function createRokuImageAssets(options: RokuImageAssetsOptions): {
  packageImage(content: Uint8Array, source: string, extension: string): Promise<RokuPackagedImage>;
  assetWarnings(usedSources?: ReadonlySet<string>): string[];
  prepareEmbeddedSource(
    path: string,
    source: string,
    options?: { inline?: boolean },
  ): Promise<string>;
  inventory(usedSources?: ReadonlySet<string>): Map<string, RokuImageAssetRecord>;
  restoreMetroAssets(descriptors: readonly RokuMetroRasterAsset[]): Promise<void>;
  metroConfiguration(): { assetPlugins: string[]; assetRegistryPath: string };
  writeSdkModule(
    path: string,
    usedSources?: ReadonlySet<string>,
  ): Map<string, RokuImageAssetRecord>;
  writeSdkModule(
    path: string,
    usedSources: ReadonlySet<string> | undefined,
    options: { includeSounds: true },
  ): Map<string, RokuAssetRecord>;
  writeAudioAssets(
    packageDirectory: string,
    usedSources?: ReadonlySet<string>,
  ): Map<string, { source: string; type: "mp3" }>;
  writeVideoAssets(
    packageDirectory: string,
    usedSources?: ReadonlySet<string>,
  ): Map<string, { source: string; type: "mp4" }>;
  /** Standalone esbuild compilation. Custom Babel owners call prepareEmbeddedSource themselves. */
  esbuildPlugin(): Plugin;
};
export declare function packageRokuMetroAsset<T extends RokuMetroRasterAsset>(
  descriptor: T,
  options: RokuImageAssetsOptions,
): Promise<
  T & {
    rokuSource:
      | RokuPackagedImage
      | RokuUnavailableAsset
      | RokuPackagedSound
      | RokuPackagedAudio
      | RokuPackagedVideo
      | RokuPackagedFont;
  }
>;
