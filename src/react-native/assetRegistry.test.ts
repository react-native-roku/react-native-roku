import { expect, it } from "vitest";
import { AssetRegistry, Image, type PackagerAsset } from "./index";

it("looks up explicitly registered metadata without treating numeric IDs as Roku sources", () => {
  const asset: PackagerAsset = {
    fileSystemLocation: "/assets",
    httpServerLocation: "/assets",
    width: 16,
    height: 16,
    scales: [1, 2],
    hash: "test-asset",
    name: "mark",
    type: "png",
  };
  const first = AssetRegistry.registerAsset(asset);
  const other = { ...asset, name: "alternate" };
  const second = AssetRegistry.registerAsset(other);

  expect(first).toBeGreaterThan(0);
  expect(second).toBe(first + 1);
  expect(AssetRegistry.getAssetByID(first)).toBe(asset);
  expect(AssetRegistry.getAssetByID(second)).toBe(other);
  expect(AssetRegistry.getAssetByID(0)).toBeUndefined();
  expect(AssetRegistry.getAssetByID(second + 1)).toBeUndefined();
  expect(Image.resolveAssetSource(first)).toBeNull();
});
