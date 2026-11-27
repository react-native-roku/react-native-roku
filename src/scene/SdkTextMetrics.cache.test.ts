import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { SdkSceneGraph } from "./SdkSceneGraph";
import type { SceneNodeRef } from "./sceneGraph.types";
import { layoutText } from "../layout/textLayout";
import { SdkTextMetrics } from "./SdkTextMetrics";

const api = vi.hoisted(() => ({
  getOneLineHeight: vi.fn(() => 16),
  getOneLineWidth: vi.fn((_node: unknown, text: string) => text.length),
}));
vi.mock("@roku-sdk/runtime/font", () => ({ getFontMeasure: () => api }));

it("scopes bounded width reuse to one prepared native font and drops it on retirement", async () => {
  const scene = Object.assign(new RecordingSceneGraph(), { native: (r: SceneNodeRef) => ({ r }) });
  const fonts = new SdkTextMetrics(scene as unknown as SdkSceneGraph, {
    assets: { Inter: "pkg:/fonts/font.ttf" },
    defaultFamily: "Inter",
  });
  try {
    await fonts.prepare({ fontSize: 12 });
    await fonts.prepare({ fontSize: 14 });
    const metrics = fonts.metrics({ fontSize: 12 });
    expect(metrics.width("")).toBe(0);
    expect(fonts.metrics({ fontSize: 12 }).width("")).toBe(0);
    expect(api.getOneLineWidth).toHaveBeenCalledTimes(1);
    fonts.metrics({ fontSize: 14 }).width("");
    expect(api.getOneLineWidth).toHaveBeenCalledTimes(2);
    for (let index = 0; index < 1024; index++) metrics.width(String(index));
    const before = api.getOneLineWidth.mock.calls.length;
    metrics.width("");
    const long = "a".repeat(257);
    metrics.width(long);
    metrics.width(long);
    expect(api.getOneLineWidth).toHaveBeenCalledTimes(before + 3);
    api.getOneLineWidth.mockReturnValueOnce(NaN);
    expect(() => metrics.width("retry")).toThrow();
    expect(metrics.width("retry")).toBe(5);
    fonts.dispose();
    api.getOneLineWidth.mockReturnValueOnce(19);
    expect(metrics.width("")).toBe(19);
  } finally {
    fonts.dispose();
  }
});

it("evicts the least recently used width once a font holds 1024 entries", async () => {
  const scene = Object.assign(new RecordingSceneGraph(), { native: (r: SceneNodeRef) => ({ r }) });
  const fonts = new SdkTextMetrics(scene as unknown as SdkSceneGraph, {
    assets: { Inter: "pkg:/fonts/font.ttf" },
    defaultFamily: "Inter",
  });
  try {
    await fonts.prepare({ fontSize: 12 });
    const metrics = fonts.metrics({ fontSize: 12 });
    for (let index = 0; index < 1024; index++) metrics.width(`title ${index}`);
    // Reading the oldest entry makes "title 1" the least recently used one.
    api.getOneLineWidth.mockClear();
    metrics.width("title 0");
    expect(api.getOneLineWidth).not.toHaveBeenCalled();
    metrics.width("new title");
    expect(api.getOneLineWidth).toHaveBeenCalledTimes(1);
    metrics.width("title 0");
    metrics.width("title 2");
    expect(api.getOneLineWidth).toHaveBeenCalledTimes(1);
    metrics.width("title 1");
    expect(api.getOneLineWidth).toHaveBeenCalledTimes(2);
    expect(api.getOneLineWidth.mock.lastCall?.[1]).toBe("title 1");
  } finally {
    fonts.dispose();
  }
});

it("reads native widths once for a revisited paragraph and drops the layout when Roku loses the font", async () => {
  const scene = Object.assign(new RecordingSceneGraph(), { native: (r: SceneNodeRef) => ({ r }) });
  const fonts = new SdkTextMetrics(scene as unknown as SdkSceneGraph, {
    assets: { Inter: "pkg:/fonts/font.ttf" },
    defaultFamily: "Inter",
  });
  const style = { fontSize: 12 };
  const text = "A feature-length selection with an extended catalog description. ".repeat(3);
  try {
    await fonts.prepare(style);
    api.getOneLineWidth.mockClear();
    const first = layoutText(text, style, fonts.metrics(style), 400);
    const firstReads = api.getOneLineWidth.mock.calls.length;
    expect(firstReads).toBeGreaterThan(0);
    // The same substring is never read twice from Roku in one layout.
    const substrings = api.getOneLineWidth.mock.calls.map((call) => call[1]);
    expect(new Set(substrings).size).toBe(substrings.length);
    expect(layoutText(text, style, fonts.metrics(style), 400)).toBe(first);
    expect(api.getOneLineWidth).toHaveBeenCalledTimes(firstReads);
    // Roku loses the font: the probe fails before any cached layout is served.
    api.getOneLineHeight.mockImplementationOnce(() => {
      throw new Error("Font is not yet loaded");
    });
    let failure: unknown;
    try {
      fonts.metrics(style);
    } catch (error) {
      failure = error;
    }
    expect(fonts.recoverReadiness(failure)).toBe(true);
    expect(() => fonts.metrics(style)).toThrow(/readiness/);
    await fonts.prepare(style);
    api.getOneLineWidth.mockClear();
    const again = layoutText(text, style, fonts.metrics(style), 400);
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
    expect(api.getOneLineWidth.mock.calls.length).toBeGreaterThan(0);
  } finally {
    fonts.dispose();
  }
});
