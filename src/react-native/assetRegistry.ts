export type AssetDestPathResolver = "android" | "generic";

export interface PackagerAsset {
  readonly fileSystemLocation: string;
  readonly httpServerLocation: string;
  readonly width: number | undefined;
  readonly height: number | undefined;
  readonly scales: number[];
  readonly hash: string;
  readonly name: string;
  readonly type: string;
  readonly resolver?: AssetDestPathResolver;
}

const assets: PackagerAsset[] = [];

/** Metadata registered explicitly by app code. Roku builds emit packaged asset sources directly. */
export const AssetRegistry = {
  registerAsset(asset: PackagerAsset): number {
    return assets.push(asset);
  },
  getAssetByID(assetId: number): PackagerAsset | undefined {
    return assets[assetId - 1];
  },
};

export type AssetRegistry = typeof AssetRegistry;
