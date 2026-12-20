/**
 * Roku implementation of the `ExpoAsset` native module.
 *
 * `downloadAsync(url, md5Hash, type)` is the only member (ios/AssetModule.swift). On iOS
 * it returns a file address as it is and otherwise downloads the file into the cache
 * and answers the local address. A Roku channel's images and fonts are packaged with
 * it and are addressed as `pkg:/...`, so every asset the app imports is already
 * where it will be used, and the address is the answer.
 *
 * An `http(s)` address is also answered as it is: Roku's Poster node loads
 * it itself, so `Asset.localUri` is then the remote address and not a file.
 * That is the one difference from iOS and Android; an app that needs the bytes on disk has no
 * file API here to put them in.
 */
export default function createExpoAsset() {
  return {
    downloadAsync: async (url: string, _md5Hash?: string | null, _type?: string): Promise<string> =>
      url,
  };
}
