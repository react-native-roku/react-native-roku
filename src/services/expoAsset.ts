import { useMemo } from "react";
import { Image } from "../react-native/image";
import { warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";

/**
 * `expo-asset` on Roku. A Roku channel's images and fonts are packaged with it,
 * so every asset is already on the device: `fromModule`, `loadAsync` and
 * `useAssets` resolve an imported file to its packaged address, and
 * `downloadAsync` has nothing to fetch. Apps that preload assets behind their
 * splash screen run unchanged.
 */
export interface AssetDescriptor {
  readonly name: string;
  readonly type: string;
  readonly hash?: string | null;
  readonly uri: string;
  readonly width?: number | null;
  readonly height?: number | null;
}
export type AssetMetadata = AssetDescriptor & {
  readonly httpServerLocation?: string;
  readonly fileHashes?: readonly string[];
  readonly fileUris?: readonly string[];
  readonly scales?: readonly number[];
};
/** An imported file as an image import gives it, a URI, or anything Image accepts. */
type ModuleSource = number | string | NonNullable<Parameters<typeof Image.resolveAssetSource>[0]>;

/** The file name without its extension, and the extension, of an address. */
function nameAndType(uri: string): { name: string; type: string } {
  if (uri.startsWith("data:")) {
    const type = /^data:[^/]+\/([a-z0-9.+-]+)/i.exec(uri)?.[1] ?? "";
    return { name: "", type: type === "jpeg" ? "jpg" : type };
  }
  const file = uri.split(/[?#]/)[0]!.split("/").pop() ?? "";
  const dot = file.lastIndexOf(".");
  return dot > 0
    ? { name: file.slice(0, dot), type: file.slice(dot + 1) }
    : { name: file, type: "" };
}

export class Asset {
  readonly name: string;
  readonly type: string;
  readonly hash: string | null;
  readonly uri: string;
  localUri: string | null;
  width: number | null;
  height: number | null;
  /** Always true: packaged assets are on the device. */
  downloaded = true;
  constructor({ name, type, hash = null, uri, width = null, height = null }: AssetDescriptor) {
    this.name = name;
    this.type = type;
    this.hash = hash;
    this.uri = uri;
    this.localUri = uri;
    this.width = width;
    this.height = height;
  }
  /** The asset of an imported file (`require("./image.png")`). */
  static fromModule(virtualAssetModule: ModuleSource): Asset {
    const resolved = Image.resolveAssetSource(virtualAssetModule as Exclude<ModuleSource, number>);
    // An asset that did not resolve is a bundling mistake, and an Asset needs its address.
    if (resolved == null)
      throw new RokuHostError(
        "C08_IMAGE_ASSET",
        "Image sources require a resolved URI; numeric Metro asset IDs are not valid in the Roku bundle",
      );
    return new Asset({
      ...nameAndType(resolved.uri),
      uri: resolved.uri,
      width: resolved.width || null,
      height: resolved.height || null,
    });
  }
  static fromMetadata(meta: AssetMetadata): Asset {
    return new Asset(meta);
  }
  static fromURI(uri: string): Asset {
    return new Asset({ ...nameAndType(uri), uri });
  }
  /** The assets of imported files; already on the device. */
  static async loadAsync(moduleId: ModuleSource | readonly ModuleSource[]): Promise<Asset[]> {
    const list = Array.isArray(moduleId) ? moduleId : [moduleId as ModuleSource];
    return list.map((module) => Asset.fromModule(module));
  }
  /** Nothing to fetch: resolves with this asset. */
  async downloadAsync(): Promise<this> {
    return this;
  }
}

/** Packaged assets resolve at once, with unresolved sources reported in the error slot. */
export function useAssets(
  moduleIds?: ModuleSource | readonly ModuleSource[],
): [Asset[] | undefined, Error | undefined] {
  const list =
    moduleIds === undefined
      ? []
      : Array.isArray(moduleIds)
        ? moduleIds
        : [moduleIds as ModuleSource];
  const key = list
    .map((module) => (typeof module === "object" ? module.uri : String(module)))
    .join("\n");
  return useMemo((): [Asset[] | undefined, Error | undefined] => {
    try {
      return [list.map((module) => Asset.fromModule(module)), undefined];
    } catch (cause) {
      warnOnce(
        "expo-asset-resolution",
        "C08_IMAGE_ASSET",
        "Expo could not resolve an asset. useAssets returns the error to the app.",
      );
      return [undefined, cause instanceof Error ? cause : new Error(String(cause))];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

export * from "../compatibility/expoAsset";
