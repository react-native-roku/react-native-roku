import { createElement } from "react";
import { expect, it } from "vitest";
import { registerPackagedImage, type ImageSource } from "../react-native/image";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { Asset, useAssets } from "./expoAsset";

// The bundler gives an imported image a placeholder registered to its packaged file.
const cover = registerPackagedImage(
  "data:image/png;base64,iVBORw0KGgo=",
  "pkg:/images/asset-0123456789abcdef01234567.png",
);

it("resolves imported files to their packaged addresses, already on the device", async () => {
  const asset = Asset.fromModule(cover);
  expect(asset).toMatchObject({
    uri: "pkg:/images/asset-0123456789abcdef01234567.png",
    localUri: "pkg:/images/asset-0123456789abcdef01234567.png",
    name: "asset-0123456789abcdef01234567",
    type: "png",
    downloaded: true,
  });
  expect(await asset.downloadAsync()).toBe(asset);
  const loaded = await Asset.loadAsync([
    cover,
    { uri: "https://example.com/poster.jpg", width: 10, height: 20 },
  ]);
  expect(loaded.map((entry) => [entry.uri, entry.type, entry.width])).toEqual([
    ["pkg:/images/asset-0123456789abcdef01234567.png", "png", null],
    ["https://example.com/poster.jpg", "jpg", 10],
  ]);
  expect((await Asset.loadAsync(cover))[0]!.name).toBe("asset-0123456789abcdef01234567");
  expect(Asset.fromURI("pkg:/fonts/Inter.ttf")).toMatchObject({ name: "Inter", type: "ttf" });
  expect(() => Asset.fromModule(42)).toThrow("C08_IMAGE_ASSET");
  // An image import is typed as Image's source in a Roku app; it must be accepted.
  const imported: ImageSource = { uri: cover };
  expect((await Asset.loadAsync(imported))[0]!.type).toBe("png");
});

it("useAssets returns the assets at once", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 8 }) },
  });
  function App() {
    const [assets, error] = useAssets([cover]);
    if (!assets) return null;
    return createElement(Text, {}, `${assets.length} ${assets[0]!.type} ${error}`);
  }
  try {
    root.render(createElement(App));
    await root.whenCommitted();
    expect([...scene.nodes.values()].some((node) => node.fields.text === "1 png undefined")).toBe(
      true,
    );
  } finally {
    root.unmount();
  }
});

it("returns an unresolved asset error to the app and accepts a later valid asset", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 8 }) },
  });
  function App({ module }: { module: number | string }) {
    const [assets, error] = useAssets(module);
    return createElement(Text, {}, error?.message ?? assets?.[0]?.name ?? "loading");
  }
  try {
    root.render(createElement(App, { module: 42 }));
    await root.whenCommitted();
    expect(
      [...scene.nodes.values()].some((node) =>
        String(node.fields.text).includes("C08_IMAGE_ASSET"),
      ),
    ).toBe(true);
    await expect(Asset.loadAsync(42)).rejects.toThrow("C08_IMAGE_ASSET");
    root.render(createElement(App, { module: cover }));
    await root.whenCommitted();
    expect(
      [...scene.nodes.values()].some(
        (node) => node.fields.text === "asset-0123456789abcdef01234567",
      ),
    ).toBe(true);
  } finally {
    root.unmount();
  }
});
