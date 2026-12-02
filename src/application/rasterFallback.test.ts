import { createElement, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { TextRasterCache } from "../graphics/TextRasterCache";
import { BitmapLayer } from "../graphics/BitmapLayer";
import type { TextRasterProvider } from "../graphics/textRaster.types";
import { developmentWarnings } from "../host/degrade.fixture";
import { Pressable, Text, View } from "../react-native/primitives";
import { RokuHostError } from "../scene/sceneGraph.types";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { mountApplication } from "./mountApplication";

const warnings = developmentWarnings();
function mount(element: ReactNode, raster: TextRasterProvider) {
  const scene = new RecordingSceneGraph();
  const onError = vi.fn();
  const selected = vi.fn();
  const app = mountApplication(
    {
      scene,
      viewport: { width: 640, height: 360 },
      graphics: { effects: true, composedMasks: true },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: (text) => text.length * 10 }),
      },
      textRaster: raster,
      onError,
    },
    {
      webRuntime: "host",
      createContent: () => ({
        element: createElement(
          View,
          {},
          element,
          createElement(
            Pressable,
            { nativeID: "open", hasTVPreferredFocus: true, onPress: selected },
            createElement(Text, {}, "Open"),
          ),
        ),
      }),
    },
  );
  const nodes = () => [...scene.nodes.values()];
  const stillUsable = async () => {
    await app.whenCommitted();
    expect(onError).not.toHaveBeenCalled();
    expect(nodes().some((n) => n.fields.id === "roku-error-reload")).toBe(false);
    app.input.observeFocus("open", true);
    app.remote({ key: "select", phase: "down" });
    app.remote({ key: "select", phase: "up" });
    expect(selected).toHaveBeenCalledOnce();
  };
  return { app, scene, nodes, stillUsable };
}

const headingStyle = { width: 200, height: 40, fontSize: 20, letterSpacing: 1 };
const timeout = () =>
  new RokuHostError("C04_RASTER_TIMEOUT", "Native text raster operation timed out");
const image = () => ({
  image: { uri: "fixture:/heading.png", width: 100, height: 32, inset: 0 },
  release: vi.fn(),
});

it("retries a refused heading once and keeps a successful bitmap and working input", async () => {
  const lease = image(),
    acquire = vi.fn().mockRejectedValueOnce(timeout()).mockResolvedValue(lease);
  const f = mount(createElement(Text, { style: headingStyle }, "Home"), { acquire, dispose() {} });
  try {
    await f.stillUsable();
    expect(acquire).toHaveBeenCalledTimes(2);
    expect(f.nodes().some((n) => n.fields.uri === lease.image.uri)).toBe(true);
    expect(warnings.warn).not.toHaveBeenCalled();
  } finally {
    await f.app.dispose();
  }
  expect(lease.release).toHaveBeenCalledOnce();
});

it.each([false, true])(
  "draws readable text after two refusals, with one warning (mixed runs %s)",
  async (mixed) => {
    const refuse = vi
      .fn()
      .mockImplementationOnce(() => {
        throw Error("bitmap unavailable");
      })
      .mockRejectedValue(timeout());
    const f = mount(
      createElement(
        Text,
        { style: headingStyle },
        ...(mixed ? ["Ho", createElement(Text, {}, "me")] : ["Home"]),
      ),
      { acquire: refuse, acquireInline: refuse, dispose() {} },
    );
    try {
      await vi.waitFor(() =>
        expect(f.nodes().some((n) => n.type === "label" && n.fields.text === "Home")).toBe(true),
      );
      expect(refuse).toHaveBeenCalledTimes(2);
      await f.stillUsable();
      expect(warnings.all()).toEqual([expect.stringContaining("C04_TEXT_RASTER")]);
    } finally {
      await f.app.dispose();
    }
  },
);

it("omits a refused graphic while preserving its layout and other controls", async () => {
  const pixels = vi.fn().mockRejectedValue(timeout());
  const f = mount(
    createElement(
      View,
      { nativeID: "graphic", style: { width: 72, height: 72 } },
      createElement(BitmapLayer, {
        identity: "icon",
        width: 72,
        height: 72,
        pixels: () => new Uint8Array(72 * 72 * 4),
      }),
    ),
    { acquire: vi.fn(), acquirePixels: pixels, dispose() {} },
  );
  try {
    await vi.waitFor(() => expect(pixels).toHaveBeenCalledTimes(2));
    await f.stillUsable();
    const box = f.nodes().find((n) => n.fields.id === "graphic");
    expect(box).toBeDefined();
    expect(box!.children).toHaveLength(0);
    expect(warnings.all()).toEqual([expect.stringContaining("C09_RASTER_PORT")]);
  } finally {
    await f.app.dispose();
  }
});

it("shows mask contents without rounded corners after both mask writes fail", async () => {
  const pixels = vi.fn().mockRejectedValue(timeout());
  const f = mount(
    createElement(
      View,
      { style: { overflow: "hidden", borderRadius: 10, width: 220, height: 70 } },
      createElement(Text, {}, "Still here"),
    ),
    { acquire: vi.fn(), acquirePixels: pixels, dispose() {} },
  );
  try {
    await vi.waitFor(() => {
      const mask = f.nodes().find((n) => n.type === "maskGroup");
      expect(mask?.children[0]?.fields.visible).toBe(true);
      expect(mask?.fields.maskUri).toBeFalsy();
      expect(f.nodes().some((n) => n.fields.text === "Still here")).toBe(true);
    });
    expect(pixels).toHaveBeenCalledTimes(2);
    await f.stillUsable();
    expect(warnings.all()).toEqual([expect.stringContaining("C03_ROUNDED_CLIP")]);
  } finally {
    await f.app.dispose();
  }
});

it("keeps mixed shadowed headings readable when the native raster format cannot draw their runs", async () => {
  const raster = new TextRasterCache({
    mask: vi.fn(),
    write: vi.fn(),
    delete: vi.fn(),
    dispose() {},
  });
  const draw = vi.spyOn(raster, "acquireInline");
  const heading = (value: string) =>
    createElement(
      Text,
      {
        key: value,
        style: { ...headingStyle, textShadowColor: "black", textShadowRadius: 2 },
        numberOfLines: 1,
      },
      value,
      createElement(Text, { style: { color: "red" } }, " heading"),
    );
  const f = mount(createElement(View, {}, heading("Home"), heading("Library")), raster);
  try {
    await vi.waitFor(() =>
      expect(
        f
          .nodes()
          .filter((n) => n.type === "label")
          .map((n) => n.fields.text),
      ).toEqual(expect.arrayContaining(["Home heading", "Library heading"])),
    );
    expect(draw).toHaveBeenCalledTimes(4);
    expect(warnings.all()).toEqual([expect.stringContaining("C04_TEXT_RASTER")]);
    expect(raster.diagnostics().leased).toBe(0);
    await f.stillUsable();
  } finally {
    await f.app.dispose();
  }
});

it("preserves a pressable heading and its focus identity silently in production", async () => {
  vi.stubGlobal("__DEV__", false);
  const press = vi.fn();
  const refuse = vi.fn().mockRejectedValue(timeout());
  const f = mount(
    createElement(Text, { nativeID: "home-heading", style: headingStyle, onPress: press }, "Home"),
    { acquire: refuse, dispose() {} },
  );
  try {
    await vi.waitFor(() =>
      expect(f.nodes().some((n) => n.type === "label" && n.fields.text === "Home")).toBe(true),
    );
    await f.stillUsable();
    f.app.input.observeFocus("home-heading", true);
    f.app.remote({ key: "select", phase: "down" });
    f.app.remote({ key: "select", phase: "up" });
    expect(press).toHaveBeenCalledOnce();
    expect(refuse).toHaveBeenCalledTimes(2);
    expect(warnings.warn).not.toHaveBeenCalled();
  } finally {
    await f.app.dispose();
  }
});
