import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { Image, ImageBackground, type ImageErrorEvent, type ImageProps } from "./image";
import { imageProbeTimeoutMs } from "./imageProbe";
import resolveAssetSource from "./privateImports/resolveAssetSource";
import { View } from "./primitives";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { developmentWarnings } from "../host/degrade.fixture";
import type { NativeGraphics } from "../graphics/surfaces";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";

function fixture(graphics?: NativeGraphics) {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: graphics ? { width: 1920, height: 1080 } : { width: 800, height: 600 },
    graphics,
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  const render = (props: Partial<ImageProps> = {}) =>
    root.render(createElement(Image, { style: { width: 80, height: 60 }, ...props }));
  /** Posters the image functions attach outside the rendered tree. */
  const probes = () =>
    scene.root.children.filter((node) => node.type === "poster" && !node.fields.translation);
  const finish = (node: RecordedSceneNode, width = 640, height = 360) => {
    scene.emit(node, "bitmapWidth", width);
    scene.emit(node, "bitmapHeight", height);
    scene.emit(node, "loadStatus", "ready");
  };
  return { scene, root, render, probes, finish };
}
const live: Array<ReturnType<typeof fixture>> = [];
function mounted(graphics?: NativeGraphics) {
  const f = fixture(graphics);
  live.push(f);
  return f;
}
afterEach(() => {
  vi.useRealTimers();
  for (const f of live.splice(0)) {
    f.root.unmount();
    expect(f.scene.nodes.size).toBe(1);
    expect(f.scene.listenerCount).toBe(0);
  }
});

describe("Image events", () => {
  it("waits for real bitmap dimensions after malformed Poster observations", async () => {
    const f = mounted();
    const onLoad = vi.fn();
    const onDisplay = vi.fn();
    f.render({ source: "pkg:/main.png", onLoad, onDisplay });
    await f.root.whenCommitted();
    const poster = [...f.scene.nodes.values()].find((node) => node.type === "poster")!;
    f.scene.emit(poster, "loadStatus", "ready");
    f.scene.emit(poster, "bitmapHeight", 50);
    for (const width of [0, Infinity, NaN, true, Object.create(null), 1.5]) {
      f.scene.emit(poster, "bitmapWidth", width);
    }
    expect(onLoad).not.toHaveBeenCalled();
    expect(onDisplay).not.toHaveBeenCalled();
    expect(warnings.count("C08_IMAGE_LOAD")).toBe(1);
    f.scene.emit(poster, "bitmapWidth", "100");
    expect(onLoad.mock.calls[0][0].source).toMatchObject({ width: 100, height: 50 });
    expect(onDisplay).toHaveBeenCalledTimes(1);
  });

  it.each([
    { options: { cache: "only-if-cached" as const }, code: "C08_IMAGE_CACHE" },
    { options: { method: "POST" }, code: "C08_IMAGE_LOAD" },
    { options: { body: "private-body" }, code: "C08_IMAGE_LOAD" },
  ])("does not silently replace $options with an ordinary GET", async ({ options, code }) => {
    const f = mounted();
    const uri = "https://example.invalid/a.png";
    const calls: string[] = [];
    const props: ImageProps = {
      source: { uri, ...options },
      onError: (event) => calls.push(event.nativeEvent.error),
      onLoad: () => calls.push("load"),
      onLoadEnd: () => calls.push("end"),
    };
    for (let pass = 0; pass < 2; pass++) {
      f.render(props);
      await f.root.whenCommitted();
      expect([...f.scene.nodes.values()].some((node) => node.type === "poster")).toBe(false);
    }
    expect(calls).toEqual([expect.stringContaining("Skipping"), "end"]);
    expect(warnings.count(code)).toBe(1);
    expect(warnings.all().join(" ")).not.toContain("private-body");
    f.render({ ...props, source: { uri, method: "get" } });
    await f.root.whenCommitted();
    const poster = [...f.scene.nodes.values()].find((node) => node.type === "poster")!;
    expect(poster.fields.uri).toBe(uri);
    f.finish(poster);
    expect(calls.slice(2)).toEqual(["load", "end"]);
  });

  it("skips a cache-only remote placeholder without blocking the main image", async () => {
    const f = mounted();
    const onError = vi.fn();
    f.render({
      source: "pkg:/main.png",
      placeholder: { uri: "https://example.invalid/banner.png", cache: "only-if-cached" },
      onError,
    });
    await f.root.whenCommitted();
    const poster = [...f.scene.nodes.values()].find((node) => node.type === "poster")!;
    expect(poster.fields.uri).toBe("pkg:/main.png");
    expect(poster.fields.loadingBitmapUri ?? "").toBe("");
    expect(onError).not.toHaveBeenCalled();
    expect(warnings.count("C08_IMAGE_CACHE")).toBe(1);
  });

  it("leaves cache preferences to the Poster when a network load is allowed", async () => {
    const f = mounted();
    const uri = "https://example.invalid/a.png";
    for (const cache of ["default", "reload", "force-cache"] as const) {
      f.render({ source: { uri, cache } });
      await f.root.whenCommitted();
      const poster = [...f.scene.nodes.values()].find((node) => node.type === "poster")!;
      expect(poster.fields.uri).toBe(uri);
      expect(warnings.count("C08_IMAGE_CACHE")).toBe(cache === "default" ? 0 : 1);
    }
  });

  it("reports a failed load in the React Native shape and keeps the old field", () => {
    const f = mounted(),
      errors: ImageErrorEvent[] = [];
    f.render({ source: { uri: "https://example.invalid/a.png" }, onError: (e) => errors.push(e) });
    const poster = [...f.scene.nodes.values()].find((node) => node.type === "poster")!;
    f.scene.emit(poster, "loadStatus", "failed");
    expect(errors).toHaveLength(1);
    expect(errors[0].nativeEvent.error).toContain("https://example.invalid/a.png");
    expect(errors[0].error).toBe(errors[0].nativeEvent.error);
  });
});

describe("Image.getSize and prefetch", () => {
  it("rejects blank sizes and never counts a missing prefetch entry as a load", async () => {
    const f = mounted();
    await expect(Image.getSize("   ") as Promise<unknown>).rejects.toMatchObject({
      code: "C08_IMAGE_ASSET",
    });
    await expect(Image.prefetch("  ")).resolves.toBe(false);
    await expect(Image.prefetch(new Array<string>(1))).resolves.toBe(false);
    await expect(Image.prefetch(null as never)).resolves.toBe(false);
    expect(f.probes()).toHaveLength(0);
    expect(warnings.count("C08_IMAGE_ASSET")).toBe(1);
  });

  it("warns once without logging image addresses when no failure callback is given", async () => {
    const f = mounted();
    const success = vi.fn();
    for (const suffix of ["one", "two"]) {
      Image.getSize("https://example.invalid/size.png?token=" + suffix, success);
      f.scene.emit(f.probes()[0], "loadStatus", "failed");
      await Promise.resolve();
    }
    expect(success).not.toHaveBeenCalled();
    expect(warnings.count("C08_IMAGE_LOAD")).toBe(1);
    expect(warnings.all().join(" ")).not.toContain("token=");
  });

  it("resolves the size of the decoded bitmap and removes its Poster", async () => {
    const f = mounted();
    const size = Image.getSize("https://example.invalid/size.png") as Promise<unknown>;
    const [poster] = f.probes();
    expect(poster.fields).toMatchObject({ uri: "https://example.invalid/size.png", opacity: 0 });
    f.finish(poster, 1920, 1080);
    expect(await size).toEqual({ width: 1920, height: 1080 });
    expect(f.probes()).toHaveLength(0);
  });

  it("waits for both readiness and a positive size", async () => {
    const f = mounted();
    let result: unknown;
    void (Image.getSize("https://example.invalid/late.png") as Promise<unknown>).then(
      (size) => (result = size),
    );
    const [poster] = f.probes();
    f.scene.emit(poster, "loadStatus", "ready");
    f.scene.emit(poster, "bitmapWidth", 100);
    await Promise.resolve();
    expect(result).toBeUndefined();
    f.scene.emit(poster, "bitmapHeight", 50);
    await vi.waitFor(() => expect(result).toEqual({ width: 100, height: 50 }));
  });

  it("calls the success or the failure callback and returns nothing", async () => {
    const f = mounted();
    const success = vi.fn(),
      failure = vi.fn();
    expect(Image.getSize("https://example.invalid/ok.png", success, failure)).toBeUndefined();
    f.finish(f.probes()[0], 30, 20);
    await vi.waitFor(() => expect(success).toHaveBeenCalledWith(30, 20));
    Image.getSize("https://example.invalid/bad.png", success, failure);
    f.scene.emit(f.probes()[0], "loadStatus", "failed");
    await vi.waitFor(() => expect(failure).toHaveBeenCalledTimes(1));
    expect(failure.mock.calls[0][0]).toMatchObject({ code: "C08_IMAGE_LOAD" });
    expect(success).toHaveBeenCalledTimes(1);
  });

  it("shares one load between callers of the same address", async () => {
    const f = mounted();
    const a = Image.getSize("https://example.invalid/same.png") as Promise<unknown>,
      b = Image.getSize("https://example.invalid/same.png") as Promise<unknown>;
    expect(f.probes()).toHaveLength(1);
    f.finish(f.probes()[0]);
    expect(await a).toEqual(await b);
  });

  it("rejects instead of throwing when no screen is mounted or the address is empty", async () => {
    const f = mounted();
    await expect(Image.getSize("") as Promise<unknown>).rejects.toMatchObject({
      code: "C08_IMAGE_ASSET",
    });
    f.root.unmount();
    live.length = 0;
    let result: Promise<unknown> | void = undefined;
    expect(() => (result = Image.getSize("https://example.invalid/x.png"))).not.toThrow();
    await expect(result).rejects.toMatchObject({ code: "C08_IMAGE_NO_ROOT" });
  });

  it("loads without request headers, which the Poster cannot send", async () => {
    const f = mounted();
    const withHeaders = Image.getSizeWithHeaders("https://example.invalid/h.png", {
      Authorization: "x",
    }) as Promise<unknown>;
    expect(f.probes()).toHaveLength(1);
    f.finish(f.probes()[0], 3, 4);
    expect(await withHeaders).toEqual({ width: 3, height: 4 });
    const size = Image.getSizeWithHeaders("https://example.invalid/h2.png", {}) as Promise<unknown>;
    f.finish(f.probes()[0], 8, 9);
    expect(await size).toEqual({ width: 8, height: 9 });
  });

  it("retries the same image after synchronous Poster allocation failure", async () => {
    const f = mounted();
    const url = "https://example.invalid/retry.png";
    vi.spyOn(f.scene, "create").mockImplementationOnce((type) => {
      expect(type).toBe("poster");
      throw new Error("Poster was unavailable");
    });
    await expect(Image.prefetch(url)).resolves.toBe(false);
    expect(f.probes()).toHaveLength(0);
    const retry = Image.getSize(url) as Promise<unknown>;
    expect(f.probes()).toHaveLength(1);
    f.finish(f.probes()[0], 320, 180);
    await expect(retry).resolves.toEqual({ width: 320, height: 180 });
    expect(f.probes()).toHaveLength(0);
  });

  it("settles a measured image and retries Poster removal through native cleanup faults", async () => {
    const f = mounted();
    const subscribe = f.scene.subscribe.bind(f.scene);
    vi.spyOn(f.scene, "subscribe").mockImplementation((node, field, listener) => {
      const release = subscribe(node, field, listener);
      if (field === "bitmapWidth")
        return () => {
          release();
          throw new Error("width unsubscribe threw");
        };
      if (field === "bitmapHeight")
        return () => {
          release();
          return Promise.reject(new Error("height unsubscribe rejected"));
        };
      return release;
    });
    vi.spyOn(f.scene, "remove").mockImplementationOnce(() => {
      throw new Error("native Poster removal refused");
    });
    const result = Image.getSize("https://example.invalid/cleanup.png") as Promise<unknown>;
    f.finish(f.probes()[0], 320, 180);
    await expect(result).resolves.toEqual({ width: 320, height: 180 });
    expect(f.scene.listenerCount).toBe(0);
    expect(f.probes()).toHaveLength(1);
    expect(warnings.count("C08_IMAGE_CLEANUP")).toBe(1);
    f.root.unmount();
    expect(f.probes()).toHaveLength(0);
  });

  it("retires a partially subscribed Poster when native subscription fails", async () => {
    const f = mounted();
    const subscribe = f.scene.subscribe.bind(f.scene);
    vi.spyOn(f.scene, "subscribe").mockImplementation((node, field, listener) => {
      if (field === "bitmapHeight") throw new Error("native height subscription failed");
      return subscribe(node, field, listener);
    });
    await expect(Image.prefetch("https://example.invalid/subscribe.png")).resolves.toBe(false);
    expect(f.scene.listenerCount).toBe(0);
    expect(f.scene.nodes.size).toBe(1);
  });

  it("resolves prefetch true only after every image loaded", async () => {
    const f = mounted();
    let done: boolean | undefined;
    void Image.prefetch(["https://example.invalid/1.png", "https://example.invalid/2.png"]).then(
      (value) => (done = value),
    );
    expect(f.probes()).toHaveLength(2);
    f.finish(f.probes()[0]);
    await Promise.resolve();
    expect(done).toBeUndefined();
    f.finish(f.probes()[0]);
    await vi.waitFor(() => expect(done).toBe(true));
  });

  it("resolves prefetch false when an image fails, and never for nothing to load", async () => {
    const f = mounted();
    const result = Image.prefetch("https://example.invalid/missing.png");
    f.scene.emit(f.probes()[0], "loadStatus", "failed");
    expect(await result).toBe(false);
    expect(await Image.prefetch([])).toBe(false);
  });

  it("uses the same Poster load and result for prefetchWithMetadata and prefetch", async () => {
    const f = mounted();
    const url = "https://example.invalid/metadata.png";
    const withMetadata = Image.prefetchWithMetadata(url, "catalog", 42);
    const withoutMetadata = Image.prefetch(url);
    expect(f.probes()).toHaveLength(1);
    expect(f.probes()[0].fields.uri).toBe(url);
    f.finish(f.probes()[0]);
    await expect(Promise.all([withMetadata, withoutMetadata])).resolves.toEqual([true, true]);
    expect(f.probes()).toHaveLength(0);

    const missing = Image.prefetchWithMetadata(
      "https://example.invalid/missing.png",
      "catalog",
      42,
    );
    f.scene.emit(f.probes()[0], "loadStatus", "failed");
    await expect(missing).resolves.toBe(false);
  });

  it("gives up on an image that never reports", async () => {
    vi.useFakeTimers();
    const f = mounted();
    const size = Image.getSize("https://example.invalid/hang.png") as Promise<unknown>;
    const settled = expect(size).rejects.toMatchObject({ code: "C08_IMAGE_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs);
    await settled;
    expect(f.probes()).toHaveLength(0);
  });

  it("rejects a pending load when the screen unmounts", async () => {
    const f = mounted();
    const size = Image.getSize("https://example.invalid/closing.png") as Promise<unknown>;
    const settled = expect(size).rejects.toMatchObject({ code: "C08_IMAGE_RETIRED" });
    f.root.unmount();
    live.length = 0;
    await settled;
    expect(f.scene.nodes.size).toBe(1);
    expect(f.scene.listenerCount).toBe(0);
  });

  it("makes no claim about what the device cache holds", async () => {
    const f = mounted();
    expect(await Image.queryCache([])).toEqual({});
    expect(warnings.count("C08_IMAGE_CACHE")).toBe(0);
    expect(await Image.queryCache(["https://example.invalid/a.png"])).toEqual({});
    expect(await Image.clearMemoryCache()).toBe(false);
    expect(await Image.clearDiskCache()).toBe(false);
    expect(warnings.count("C08_IMAGE_CACHE")).toBe(1);
    expect(warnings.all().join(" ")).not.toContain("example.invalid");
    expect(f.probes()).toHaveLength(0);
  });
});

describe("Image.resolveAssetSource", () => {
  it("resolves a static asset, a uri object, a string and a list", () => {
    expect(
      Image.resolveAssetSource({ uri: "pkg:/images/a.png", width: 10, height: 20, scale: 2 }),
    ).toEqual({ uri: "pkg:/images/a.png", width: 10, height: 20, scale: 2 });
    expect(Image.resolveAssetSource({ uri: "https://example.invalid/b.png" })).toEqual({
      uri: "https://example.invalid/b.png",
      width: 0,
      height: 0,
      scale: 1,
    });
    expect(Image.resolveAssetSource("https://example.invalid/c.png").uri).toBe(
      "https://example.invalid/c.png",
    );
    expect(Image.resolveAssetSource([{ uri: "a" }, { uri: "b" }]).uri).toBe("a");
    expect(Image.resolveAssetSource(null)).toBeNull();
  });

  it("keeps the result readable when a descriptor or list has no usable URI", () => {
    for (const resolve of [Image.resolveAssetSource, resolveAssetSource]) {
      expect(resolve({ uri: " " }).uri).toBe("");
      expect(resolve([{ uri: " " }]).uri).toBe("");
      expect(resolve([{}, { uri: "" }]).uri).toBe("");
      expect(resolve([])).toEqual({ uri: "", width: 0, height: 0, scale: 1 });
      expect(resolve([{ uri: "" }, { uri: "pkg:/ok.png" }]).uri).toBe("pkg:/ok.png");
      expect(resolve(undefined)).toBeNull();
    }
    expect(warnings.count("C08_IMAGE_ASSET")).toBe(1);
  });

  it("resolves a bare asset number to nothing, as an unknown asset does", () => {
    expect(Image.resolveAssetSource(7)).toBeNull();
  });
});

describe("Image props", () => {
  const poster = (f: ReturnType<typeof fixture>) =>
    [...f.scene.nodes.values()].find((node) => node.type === "poster")!;

  it("resolves flattened fit styles in React Native order unless contentFit wins", () => {
    const f = mounted();
    const mode = (props: Partial<ImageProps>) => {
      f.render({ source: "pkg:/a.png", ...props });
      return poster(f).fields.loadDisplayMode;
    };
    const style = { width: 80, height: 60, resizeMode: "stretch" };
    expect(mode({ style })).toBe("scaleToFill");
    expect(mode({ style, resizeMode: "contain" })).toBe("scaleToFit");
    const fitted = [style, { objectFit: "scale-down" }];
    expect(mode({ style: fitted, resizeMode: "repeat" })).toBe("scaleToFit");
    expect(mode({ style: fitted, contentFit: "scale-down" })).toBe("limitSize");
    expect(warnings.count("C08_IMAGE_FIT")).toBe(0);
    expect(mode({ style: [style, { objectFit: "bad" }] })).toBe("scaleToFill");
    expect(warnings.count("C08_IMAGE_FIT")).toBe(1);
  });

  it("warns once for tiling and never sends an inherited property as a fit mode", () => {
    const f = mounted();
    const source = "pkg:/a.png";
    for (const mode of ["constructor", "__proto__", "toString"]) {
      f.render({ source, contentFit: mode as never });
      expect(poster(f).fields.loadDisplayMode).toBe("scaleToZoom");
    }
    expect(warnings.count("C08_IMAGE_FIT")).toBe(1);
    f.render({ source, resizeMode: "repeat" });
    f.render({ source, style: { width: 80, height: 60, resizeMode: "repeat" } });
    expect(poster(f).fields.loadDisplayMode).toBe("noScale");
    expect(warnings.count("C08_IMAGE_FIT")).toBe(2);
    expect(warnings.all()).toContainEqual(expect.stringContaining("pre-tiled"));
  });

  it("shows defaultSource or loadingIndicatorSource while loading", () => {
    const f = mounted();
    f.render({ source: "https://example.invalid/a.png", defaultSource: { uri: "pkg:/d.png" } });
    expect(poster(f).fields.loadingBitmapUri).toBe("pkg:/d.png");
    f.render({
      source: "https://example.invalid/a.png",
      loadingIndicatorSource: { uri: "pkg:/l.png" },
    });
    expect(poster(f).fields.loadingBitmapUri).toBe("pkg:/l.png");
  });

  it("blends tintColor from the prop or the style", () => {
    const f = mounted();
    f.render({ source: "pkg:/a.png", tintColor: "#ff0000" });
    expect(poster(f).fields.blendColor).toBe("0xFF0000FF");
    f.render({ source: "pkg:/a.png", style: { width: 8, height: 8, tintColor: "#00ff00" } });
    expect(poster(f).fields.blendColor).toBe("0x00FF00FF");
    f.render({ source: "pkg:/a.png" });
    expect(poster(f).fields.blendColor ?? null).toBeNull();
  });

  it("accepts the props Roku cannot honor and every resize mode", () => {
    const f = mounted();
    f.render({
      source: "pkg:/a.png",
      blurRadius: 4,
      fadeDuration: 0,
      progressiveRenderingEnabled: true,
      crossOrigin: "anonymous",
      referrerPolicy: "no-referrer",
      srcSet: "a 1x",
      onProgress: () => {},
      testID: "img",
    });
    const fits = { cover: "scaleToZoom", contain: "scaleToFit", stretch: "scaleToFill" } as const;
    for (const [mode, native] of Object.entries(fits)) {
      f.render({ source: "pkg:/a.png", resizeMode: mode as keyof typeof fits });
      expect(poster(f).fields.loadDisplayMode).toBe(native);
    }
    for (const mode of ["center", "repeat"] as const) {
      f.render({ source: "pkg:/a.png", resizeMode: mode });
      expect(poster(f).fields.loadDisplayMode).toBe("noScale");
    }
  });

  it("uses src ahead of source and skips empty candidates before choosing by size", () => {
    const f = mounted();
    const valid = { uri: "pkg:/valid.png", width: 40, height: 30 };
    f.render({ src: "pkg:/preferred.png", source: valid });
    expect(poster(f).fields.uri).toBe("pkg:/preferred.png");
    const source = [{ uri: "", width: 80, height: 60 }, {}, valid];
    f.render({ source });
    expect(poster(f).fields.uri).toBe(valid.uri);
    expect(Image.resolveAssetSource(source).uri).toBe(valid.uri);
    f.render({ source: { uri: "   " } });
    expect(poster(f)).toBeUndefined();
    expect(warnings.count("C08_IMAGE_ASSET")).toBe(1);
  });

  it("keeps invalid and missing candidate sizes from hiding a sized image", () => {
    const f = mounted();
    const first = { uri: "pkg:/unknown.png" };
    const sized = { uri: "pkg:/sized.png", width: 800, height: 600 };
    const source = [
      { uri: "pkg:/invalid.png", width: NaN, height: 60 },
      { uri: "pkg:/invalid2.png", width: Object.create(null) as number, height: 60 },
      first,
      sized,
    ];
    f.render({ source });
    expect(poster(f).fields.uri).toBe(sized.uri);
    f.render({ source: [first, sized] });
    expect(poster(f).fields.uri).toBe(sized.uri);
    f.render({ source: [first, sized], style: { width: "100%", height: 30 } });
    expect(poster(f).fields.uri).toBe(first.uri);
    f.render({ source: source.slice(0, 2) });
    expect(poster(f).fields.uri).toBe(source[0].uri);
    expect(warnings.count("C08_IMAGE_ASSET")).toBe(1);
  });

  it("takes default dimensions from one source before applying the style", async () => {
    const f = mounted();
    const source = { uri: "pkg:/icon.png", width: 32, height: 24, scale: 2 };
    f.render({ source, style: undefined });
    await f.root.whenCommitted();
    expect(poster(f).fields).toMatchObject({ width: 32, height: 24 });
    f.render({ source: [source], style: [{ width: 50 }, { width: 64 }] });
    await f.root.whenCommitted();
    expect(poster(f).fields).toMatchObject({ width: 64, height: 24 });
    f.render({ source, style: undefined, width: 90, height: 45 });
    await f.root.whenCommitted();
    expect(poster(f).fields).toMatchObject({ width: 32, height: 24 });
    f.render({ source, src: "pkg:/next.png", style: undefined, width: 90, height: 45 });
    await f.root.whenCommitted();
    expect(poster(f).fields).toMatchObject({ uri: "pkg:/next.png", width: 90, height: 45 });
  });

  it.each([
    { edges: { inset: 0 }, width: 220, height: 130 },
    { edges: { insetInline: 5 }, width: 210, height: 24 },
    { edges: { insetBlock: 3 }, width: 32, height: 124 },
    { edges: { insetInlineStart: 2, insetInlineEnd: 6 }, width: 212, height: 24 },
    { edges: { insetBlockStart: 2, insetBlockEnd: 6 }, width: 32, height: 122 },
    { edges: { start: 5, right: 10 }, width: 205, height: 24 },
    { edges: { inset: 0, width: 50 }, width: 50, height: 130 },
    { edges: { inset: 5, left: "bad", top: "auto" }, width: 210, height: 120 },
    { edges: { inset: "invalid" }, width: 32, height: 24 },
  ])("lets $edges size an absolute image before its source", async ({ edges, width, height }) => {
    const f = mounted();
    f.root.render(
      createElement(
        View,
        { style: { width: 220, height: 130 } },
        createElement(Image, {
          style: [{ position: "absolute" }, edges],
          source: { uri: "pkg:/tile.png", width: 32, height: 24 },
        }),
      ),
    );
    await f.root.whenCommitted();
    expect(poster(f).fields).toMatchObject({ width, height });
  });

  it("lets an ImageBackground fill its frame even when the asset is smaller", async () => {
    const f = mounted();
    f.root.render(
      createElement(ImageBackground, {
        source: { uri: "pkg:/tile.png", width: 32, height: 24 },
        style: { width: 220, height: 130 },
      }),
    );
    await f.root.whenCommitted();
    expect(poster(f).fields).toMatchObject({ width: 220, height: 130 });
  });

  it("reads src, width and height, and picks the list entry nearest the view size", () => {
    const f = mounted();
    f.render({ src: "https://example.invalid/s.png", style: undefined, width: 40, height: 30 });
    expect(poster(f).fields).toMatchObject({
      uri: "https://example.invalid/s.png",
      width: 40,
      height: 30,
    });
    f.render({
      source: [
        { uri: "pkg:/small.png", width: 10, height: 10 },
        { uri: "pkg:/big.png", width: 400, height: 300 },
      ],
      style: { width: 380, height: 280 },
    });
    expect(poster(f).fields.uri).toBe("pkg:/big.png");
  });

  it("uses alt as the accessibility label unless one is given", async () => {
    const f = mounted();
    let host!: NativeHostContextValue;
    const Probe = () => {
      host = useNativeHost();
      return null;
    };
    const show = async (props: Partial<ImageProps>) => {
      f.root.render(
        createElement(
          View,
          {},
          createElement(Probe),
          createElement(Image, { source: "pkg:/a.png", nativeID: "pic", ...props }),
        ),
      );
      await f.root.whenCommitted();
      return host.placement("pic")?.accessibilityLabel;
    };
    expect(await show({ alt: "A cat", accessible: true })).toBe("A cat");
    expect(await show({ alt: "A cat", accessibilityLabel: "Our cat" })).toBe("Our cat");
  });
});

const warnings = developmentWarnings();

it("owns image-size callback errors independently of the image load outcome", async () => {
  const f = mounted();
  const loadFailure = vi.fn();
  const success = vi.fn(() => {
    throw Error("size callback failed");
  });
  Image.getSize("https://example.invalid/fault-success.png", success, loadFailure);
  f.finish(f.probes()[0], 32, 24);
  const failedObserver = vi.fn(async () => {
    throw Error("failure callback rejected");
  });
  Image.getSize("https://example.invalid/fault-error.png", vi.fn(), failedObserver);
  f.scene.emit(f.probes()[0], "loadStatus", "failed");
  await vi.waitFor(() => {
    expect(success).toHaveBeenCalledExactlyOnceWith(32, 24);
    expect(failedObserver).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "C08_IMAGE_LOAD" }),
    );
    expect(warnings.count("C08_IMAGE_CALLBACK")).toBe(1);
  });
  expect(loadFailure).not.toHaveBeenCalled();
  expect(f.probes()).toHaveLength(0);
});

describe("bitmap decode bounds", () => {
  it("submits the fitted frame's decode size before the source and caps large frames at the viewport", async () => {
    const f = mounted();
    for (const [width, height, expectedWidth, expectedHeight] of [
      [120, 90, 120, 90],
      [1600, 300, 800, 150],
    ]) {
      const source = "https://example.invalid/" + width + ".jpg";
      f.render({
        style: { width, height },
        source: { uri: source },
        contentFit: "cover",
        enforceEarlyResizing: true,
      });
      await f.root.whenCommitted();
      const poster = [...f.scene.nodes.values()].find(
        (n) => n.type === "poster" && n.fields.uri === source,
      )!;
      expect(poster.fields).toMatchObject({
        width,
        height,
        loadWidth: expectedWidth,
        loadHeight: expectedHeight,
        loadDisplayMode: "scaleToZoom",
      });
      const fields = f.scene.operations
        .filter((op) => op.node === poster.id && op.operation === "set")
        .map((op) => op.field);
      expect(fields.indexOf("loadWidth")).toBeLessThan(fields.indexOf("uri"));
      expect(fields.indexOf("loadHeight")).toBeLessThan(fields.indexOf("uri"));
    }
  });

  it("honors RN resizeMethod on a persistent image when the frame changes", async () => {
    const f = mounted(),
      uri = "https://example.invalid/resizing.jpg";
    let initialID: number | undefined;
    for (const width of [160, 280]) {
      f.render({ source: { uri }, resizeMethod: "resize", style: { width, height: 90 } });
      await f.root.whenCommitted();
      const poster = [...f.scene.nodes.values()].find(
        (node) => node.type === "poster" && node.fields.uri === uri,
      )!;
      initialID ??= poster.id;
      expect(poster.id).toBe(initialID);
      expect(poster.fields).toMatchObject({ loadWidth: width, loadHeight: 90 });
    }
  });

  it("uses the fitted bounds of an ImageBackground child for RN resizeMethod", async () => {
    const f = mounted();
    f.root.render(
      createElement(ImageBackground, {
        source: { uri: "pkg:/large.jpg" },
        resizeMethod: "resize",
        style: { width: 220, height: 130 },
      }),
    );
    await f.root.whenCommitted();
    const image = [...f.scene.nodes.values()].find((node) => node.type === "poster");
    expect(image?.fields).toMatchObject({ loadWidth: 220, loadHeight: 130 });
  });

  it("preserves intrinsic decoding for no-scale images and explicit downscaling opt-outs", async () => {
    const f = mounted();
    for (const [i, props] of [
      {},
      { enforceEarlyResizing: true, contentFit: "none" },
      { enforceEarlyResizing: true, contentFit: "fill" },
      { enforceEarlyResizing: true, resizeMethod: "none" },
      { enforceEarlyResizing: true, resizeMethod: "scale" },
      { enforceEarlyResizing: true, allowDownscaling: false },
    ].entries()) {
      const uri = "https://example.invalid/original-" + i + ".jpg";
      f.render({ source: { uri }, ...props } as ImageProps);
      await f.root.whenCommitted();
      const poster = [...f.scene.nodes.values()].find(
        (n) => n.type === "poster" && n.fields.uri === uri,
      )!;
      expect(poster.fields.loadWidth ?? 0).toBe(0);
      expect(poster.fields.loadHeight ?? 0).toBe(0);
    }
  });

  it("bounds hidden prefetch decoding and keeps intrinsic size lookups independent", async () => {
    const f = mounted();
    const uri = "https://example.invalid/original.jpg";
    const first = Image.prefetch(uri),
      duplicate = Image.prefetch(uri);
    const size = Image.getSize(uri) as Promise<{ width: number; height: number }>;
    const probes = f.probes();
    expect(probes).toHaveLength(2);
    const bounded = probes.find((node) => node.fields.loadDisplayMode === "limitSize")!;
    const intrinsic = probes.find((node) => node !== bounded)!;
    expect(bounded.fields).toMatchObject({ loadWidth: 800, loadHeight: 600 });
    expect(intrinsic.fields.loadWidth ?? 0).toBe(0);
    const order = f.scene.operations
      .filter((op) => op.node === bounded.id && op.operation === "set")
      .map((op) => op.field);
    expect(order.indexOf("loadHeight")).toBeLessThan(order.indexOf("uri"));
    f.finish(bounded, 800, 450);
    f.finish(intrinsic, 3840, 2160);
    await expect(Promise.all([first, duplicate])).resolves.toEqual([true, true]);
    await expect(size).resolves.toEqual({ width: 3840, height: 2160 });
    expect(f.probes()).toHaveLength(0);
  });
});

it("does not decode an unlaid-out Poster and uses its measured frame when it appears", async () => {
  const f = mounted({ effects: true, textureBounds: { width: 1280, height: 720 } });
  const uri = "https://example.invalid/portrait-artwork.jpg";
  f.render({ source: { uri }, style: { width: 0, height: 450 }, contentFit: "cover" });
  await f.root.whenCommitted();
  const poster = [...f.scene.nodes.values()].find((node) => node.type === "poster")!;
  expect(poster.fields).toMatchObject({ uri: "", loadWidth: 0, loadHeight: 0 });
  expect(f.scene.operations).not.toContainEqual(
    expect.objectContaining({ node: poster.id, field: "uri", value: uri }),
  );

  const operations = f.scene.operations.length;
  f.render({ source: { uri }, style: { width: 300, height: 450 }, contentFit: "cover" });
  await f.root.whenCommitted();
  expect(poster.fields).toMatchObject({
    uri,
    width: 300,
    height: 450,
    loadWidth: 200,
    loadHeight: 300,
    loadDisplayMode: "scaleToZoom",
  });
  const writes = f.scene.operations.slice(operations).filter((op) => op.node === poster.id);
  const fields = writes.filter((op) => op.operation === "set").map((op) => op.field);
  expect(fields.indexOf("loadWidth")).toBeLessThan(fields.indexOf("uri"));
  expect(fields.indexOf("loadHeight")).toBeLessThan(fields.indexOf("uri"));
  expect(warnings.count("C03_TEXTURE_BOUNDS")).toBe(1);
});

it("writes physical 720p decode bounds for ordinary Posters and background prefetch", async () => {
  const f = mounted({ effects: true, textureBounds: { width: 1280, height: 720 } });
  const uri = "https://example.invalid/4k.jpg";
  for (const [width, height, loadWidth, loadHeight] of [
    [1920, 1080, 1280, 720],
    [300, 450, 200, 300],
  ]) {
    f.render({ source: { uri }, style: { width, height }, contentFit: "cover" });
    await f.root.whenCommitted();
    const poster = [...f.scene.nodes.values()].find(
      (n) => n.type === "poster" && n.fields.uri === uri,
    )!;
    expect(poster.fields).toMatchObject({
      width,
      height,
      loadWidth,
      loadHeight,
      loadDisplayMode: "scaleToZoom",
    });
    const names = f.scene.operations
      .filter((op) => op.node === poster.id && op.operation === "set")
      .map((op) => op.field);
    expect(names.indexOf("loadWidth")).toBeLessThan(names.indexOf("uri"));
    expect(names.indexOf("loadHeight")).toBeLessThan(names.indexOf("uri"));
  }
  const request = Image.prefetch(uri);
  expect(f.probes()).toHaveLength(1);
  const [probe] = f.probes();
  expect(probe.fields).toMatchObject({
    loadWidth: 1280,
    loadHeight: 720,
    loadDisplayMode: "limitSize",
    opacity: 0,
  });
  f.finish(probe, 1280, 720);
  expect(await request).toBe(true);
  expect(warnings.count("C03_TEXTURE_BOUNDS")).toBe(1);
});
