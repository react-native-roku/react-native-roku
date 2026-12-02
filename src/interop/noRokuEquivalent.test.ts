import { createElement, createRef, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { makeMutable } from "../animation/sharedValue";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text, View } from "../react-native/primitives";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import * as Cast from "./googleCast";
import * as Maps from "./maps";
import * as Share from "./share";
import * as Skia from "./skia";
import WebView from "./webView";
import YoutubeIframe, { getYoutubeMeta, PLAYER_STATES } from "./youtubeIframe";

const warnings = developmentWarnings();
const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) };
const all = (node: RecordedSceneNode): RecordedSceneNode[] => [node, ...node.children.flatMap(all)];

async function mount(element: ReactElement, effects = false) {
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, {
      strictMode: false,
      viewport: { width: 800, height: 600 },
      text,
      graphics: { effects },
    });
  root.render(element);
  await root.whenCommitted();
  return { scene, root, nodes: () => all(scene.root) };
}
const sized = (nodes: RecordedSceneNode[], width: number, height: number) =>
  nodes.some((node) => node.fields.width === width && node.fields.height === height);
const none = (message: string) => expect(warnings.all().join("\n")).not.toMatch(message);

describe("react-native-webview", () => {
  it("draws an empty view with its style, fires no callback and warns once", async () => {
    const callbacks = {
      onLoad: vi.fn(),
      onLoadEnd: vi.fn(),
      onLoadStart: vi.fn(),
      onMessage: vi.fn(),
      onError: vi.fn(),
    };
    const ref = createRef<{ reload(): void; injectJavaScript(script: string): void }>();
    const { nodes, root } = await mount(
      createElement(
        View,
        null,
        createElement(WebView, {
          ref,
          source: { uri: "https://example.com" },
          style: { width: 300, height: 120, backgroundColor: "red" },
          ...callbacks,
        }),
        createElement(WebView, { style: { width: 10, height: 10 } }),
      ),
    );
    expect(sized(nodes(), 300, 120)).toBe(true);
    for (const callback of Object.values(callbacks)) expect(callback).not.toHaveBeenCalled();
    ref.current!.reload();
    ref.current!.injectJavaScript("1");
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    expect(warnings.all()[0]).toMatch(/react-native-webview has no Roku equivalent/);
    expect(warnings.all()[0]).toMatch(/QR code/);
    root.unmount();
  });
});

describe("react-native-youtube-iframe", () => {
  it("is an empty view of the given size that never becomes ready, with not-available answers", async () => {
    const onReady = vi.fn(),
      onChangeState = vi.fn(),
      onError = vi.fn();
    const ref = createRef<{
      getDuration(): Promise<number>;
      getCurrentTime(): Promise<number>;
      isMuted(): Promise<boolean>;
      getAvailablePlaybackRates(): Promise<number[]>;
    }>();
    const { nodes, root } = await mount(
      createElement(YoutubeIframe, {
        ref,
        height: 200,
        width: 360,
        viewContainerStyle: { backgroundColor: "red" },
        videoId: "iee2TATGMyI",
        play: true,
        onReady,
        onChangeState,
        onError,
      }),
    );
    expect(sized(nodes(), 360, 200)).toBe(true);
    expect(onReady).not.toHaveBeenCalled();
    expect(onChangeState).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    await expect(ref.current!.getDuration()).resolves.toBe(0);
    await expect(ref.current!.getCurrentTime()).resolves.toBe(0);
    await expect(ref.current!.isMuted()).resolves.toBe(false);
    expect(PLAYER_STATES.PLAYING).toBe("playing");
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    root.unmount();
  });
  it("getYoutubeMeta asks the oEmbed endpoint", async () => {
    const fetchMock = vi.fn(async () => ({ json: async () => ({ title: "t" }) }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getYoutubeMeta("abc")).resolves.toEqual({ title: "t" });
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("youtube.com/oembed"));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("v=abc"));
  });
});

describe("react-native-maps", () => {
  it("draws the map view and its children, markers draw nothing, camera commands do nothing", async () => {
    const onMapReady = vi.fn(),
      onRegionChangeComplete = vi.fn();
    const ref = createRef<Maps.MapViewHandle>();
    const { nodes, root } = await mount(
      createElement(
        Maps.default,
        {
          ref,
          style: { width: 400, height: 250, backgroundColor: "red" },
          initialRegion: { latitude: 1, longitude: 2, latitudeDelta: 1, longitudeDelta: 1 },
          onMapReady,
          onRegionChangeComplete,
        },
        createElement(Maps.Marker, { coordinate: { latitude: 1, longitude: 2 } }),
        createElement(Maps.Polyline, { coordinates: [] }),
        createElement(Text, null, "overlay text"),
      ),
    );
    expect(sized(nodes(), 400, 250)).toBe(true);
    expect(nodes().some((node) => node.fields.text === "overlay text")).toBe(true);
    expect(onMapReady).not.toHaveBeenCalled();
    expect(onRegionChangeComplete).not.toHaveBeenCalled();
    ref.current!.animateToRegion({
      latitude: 0,
      longitude: 0,
      latitudeDelta: 1,
      longitudeDelta: 1,
    });
    ref.current!.fitToCoordinates([]);
    await expect(ref.current!.getMarkersFrames()).resolves.toEqual({});
    await expect(ref.current!.takeSnapshot({})).rejects.toThrow(/C32_PLATFORM_API/);
    await expect(ref.current!.pointForCoordinate({ latitude: 1, longitude: 1 })).rejects.toThrow(
      /Roku has no map view/,
    );
    expect(Maps.PROVIDER_GOOGLE).toBe("google");
    expect(Maps.MAP_TYPES.SATELLITE).toBe("satellite");
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    root.unmount();
  });
  it("AnimatedRegion animates its four numbers", async () => {
    vi.useFakeTimers();
    try {
      const region = new Maps.AnimatedRegion({
        latitude: 0,
        longitude: 0,
        latitudeDelta: 1,
        longitudeDelta: 1,
      });
      const finished = vi.fn();
      region
        .timing({ latitude: 10, longitude: -10, duration: 100, easing: (t: number) => t })
        .start(finished);
      await vi.advanceTimersByTimeAsync(200);
      expect(region.__getValue()).toEqual({
        latitude: 10,
        longitude: -10,
        latitudeDelta: 1,
        longitudeDelta: 1,
      });
      expect(finished).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("react-native-google-cast", () => {
  it("answers not available and not connected everywhere", async () => {
    expect(await Cast.CastContext.getCastState()).toBe("noDevicesAvailable");
    expect(await Cast.default.getCastState()).toBe(Cast.CastState.NO_DEVICES_AVAILABLE);
    expect(await Cast.CastContext.getPlayServicesState()).toBeNull();
    expect(await Cast.CastContext.showCastDialog()).toBe(false);
    expect(await Cast.CastContext.getDiscoveryManager().getDevices()).toEqual([]);
    expect(await Cast.CastContext.getSessionManager().getCurrentCastSession()).toBeNull();
    expect(await Cast.CastContext.getSessionManager().startSession("device")).toBe(false);
    const subscription = Cast.CastContext.onCastStateChanged(vi.fn());
    expect(() => subscription.remove()).not.toThrow();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });
  it("hooks return the not-connected values and CastButton draws an empty view", async () => {
    const seen: Record<string, unknown> = {};
    function Probe() {
      seen.state = Cast.useCastState();
      seen.devices = Cast.useDevices();
      seen.session = Cast.useCastSession();
      seen.client = Cast.useRemoteMediaClient();
      seen.device = Cast.useCastDevice();
      seen.status = Cast.useMediaStatus();
      seen.position = Cast.useStreamPosition();
      seen.channel = Cast.useCastChannel("urn:x-cast:test");
      return createElement(Cast.CastButton, {
        style: { width: 24, height: 24, backgroundColor: "red" },
      });
    }
    const { nodes, root } = await mount(createElement(Probe));
    expect(seen).toEqual({
      state: "noDevicesAvailable",
      devices: [],
      session: null,
      client: null,
      device: null,
      status: null,
      position: null,
      channel: null,
    });
    expect(sized(nodes(), 24, 24)).toBe(true);
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    root.unmount();
  });
  it("actions on a session that cannot exist reject instead of pretending to play", async () => {
    const client = new Cast.RemoteMediaClient();
    await expect(client.loadMedia({})).rejects.toThrow(/C32_PLATFORM_API/);
    await expect(client.play()).rejects.toThrow(/Cast session/);
    expect(await client.getMediaStatus()).toBeNull();
  });
});

describe("@shopify/react-native-skia", () => {
  it("draws filled shapes with shared transforms and clips them to the Canvas size", async () => {
    const ref = createRef<Skia.CanvasHandle>();
    const transform = makeMutable([{ translateX: 8 }]);
    const canvasSize = makeMutable({ width: 0, height: 0 });
    const { nodes, root } = await mount(
      createElement(
        Skia.Canvas,
        { ref, style: { width: 100, height: 80 }, onSize: canvasSize },
        createElement(Skia.Fill, { color: "#123456" }),
        createElement(
          Skia.Group,
          { color: "blue", origin: { x: 10, y: 15 }, transform: [{ rotate: Math.PI / 2 }] },
          createElement(Skia.Rect, { x: 20, y: 30, width: 30, height: 22, transform }),
          createElement(Skia.Circle, { c: { x: 40, y: 40 }, r: 10, color: "red" }),
        ),
      ),
      true,
    );
    expect(canvasSize.value).toEqual({ width: 100, height: 80 });
    expect(
      nodes().some(
        (node) =>
          node.fields.color === "0x123456FF" &&
          node.fields.width === 100 &&
          node.fields.height === 80,
      ),
    ).toBe(true);
    const box = nodes().find((node) => node.fields.color === "0x0000FFFF");
    expect(box?.fields).toMatchObject({ width: 30, height: 22 });
    expect(box?.parent?.fields.translation).toEqual([28, 30]);
    expect(box?.parent?.parent?.fields).toMatchObject({
      rotation: -Math.PI / 2,
      scaleRotateCenter: [10, 15],
    });
    expect(nodes().find((node) => node.fields.color === "0xFF0000FF")?.fields).toMatchObject({
      width: 20,
      height: 20,
    });
    expect(nodes().find((node) => node.type === "effect")?.fields).toMatchObject({
      borderRadius: [10, 10, 10, 10],
    });
    root.runSync(() => {
      transform.value = [{ translateX: 13 }];
    });
    await root.whenCommitted();
    expect(box?.parent?.fields.translation).toEqual([33, 30]);
    expect(warnings.count("C32_PLATFORM_API")).toBe(0);
    root.unmount();
  });
  it("keeps supported shapes visible and warns once when a filter or snapshot is unavailable", async () => {
    const ref = createRef<Skia.CanvasHandle>();
    const { nodes, root } = await mount(
      createElement(
        Skia.Canvas,
        { ref, style: { width: 100, height: 100 } },
        createElement(
          Skia.Group,
          { blendMode: "hardLight" },
          createElement(Skia.BlurMask, { blur: 10 }),
          createElement(Skia.Circle, { cx: 50, cy: 50, r: 40, color: "red" }),
        ),
      ),
      true,
    );
    expect(sized(nodes(), 80, 80)).toBe(true);
    expect(ref.current!.makeImageSnapshot()).toBeNull();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    expect(warnings.all()[0]).toMatch(/react-native-svg/);
    root.unmount();
  });
  it("loading hooks answer null, the factory is inert and the geometry helpers are real", () => {
    expect(Skia.useImage("x.png")).toBeNull();
    expect(Skia.useFont("x.ttf", 12)).toBeNull();
    const paint = (Skia.Skia as unknown as { Paint(): { setColor(color: unknown): void } }).Paint();
    expect(() => paint.setColor(1)).not.toThrow();
    expect(Skia.vec(1)).toEqual({ x: 1, y: 1 });
    expect(Skia.rect(1, 2, 3, 4)).toEqual({ x: 1, y: 2, width: 3, height: 4 });
    expect(Skia.center(Skia.rect(0, 0, 10, 20))).toEqual({ x: 5, y: 10 });
    expect(Skia.dist(Skia.vec(0, 0), Skia.vec(3, 4))).toBe(5);
    expect(Skia.polar2Canvas({ radius: 4, theta: Math.PI / 2 }, Skia.vec(5, 9))).toEqual({
      x: 5,
      y: 5,
    });
    expect(Skia.mix(0.5, 0, 10)).toBe(5);
    expect(Skia.TileMode.Clamp).not.toBe(Skia.TileMode.Repeat);
  });
});

describe("react-native-share", () => {
  it("open rejects as when the person did not share, or resolves dismissed with failOnCancel false", async () => {
    await expect(Share.default.open({ message: "hi" })).rejects.toThrow("User did not share");
    await expect(Share.default.open({ message: "hi", failOnCancel: false })).resolves.toEqual({
      dismissedAction: true,
      success: false,
      message: expect.any(String),
    });
    await expect(
      Share.default.shareSingle({ social: Share.Social.Whatsapp }),
    ).resolves.toMatchObject({
      success: false,
    });
    await expect(Share.default.isPackageInstalled("com.x")).resolves.toMatchObject({
      isInstalled: false,
    });
    expect(Share.default.Social.WHATSAPP).toBe(Share.Social.Whatsapp);
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    none("undefined");
  });
});
