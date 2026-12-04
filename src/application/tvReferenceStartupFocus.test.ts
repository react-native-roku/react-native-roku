import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import StartupFocus from "../../examples/tv-reference/startup-focus/Entry";
import { TextRasterCache } from "../graphics/TextRasterCache";
import { FontResources } from "../layout/FontResources";
import { routeOf } from "../scene/focusRouterEvent";
import { resolveUiResolution } from "../scene/uiResolution";
import { RokuKeySession } from "../services/RokuKeySession";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { mountApplication } from "./mountApplication";

const viewport = { width: 1920, height: 1080 };

it.each([1, 2 / 3])(
  "finds the first unprompted tab after a split launch at %s density",
  async (scale) => {
    vi.useFakeTimers();
    const keys = new RokuKeySession();
    const scene = new RoutedSceneGraph((event) =>
      keys.handle(String(event.key), event.press === true, app.remote, routeOf(event)),
    );
    const screen = { width: viewport.width * scale, height: viewport.height * scale };
    const uiResolution = resolveUiResolution(screen, screen)!.resolution;
    const ready = vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 140)));
    const draw = vi.fn(async (_specs, name: string) => {
      await new Promise<void>((resolve) => setTimeout(resolve, 220));
      return `tmp:/${name}.png`;
    });
    const text = new FontResources(
      scene,
      {
        ready,
        metrics: () => ({ lineHeight: 24, width: (value) => Array.from(value).length * 11 }),
      },
      {
        defaultFamily: "Inter",
        assets: { InterRegular: "pkg:/InterRegular.ttf", InterBold: "pkg:/InterBold.ttf" },
        families: { Inter: { normal: { 400: "InterRegular", 700: "InterBold" } } },
      },
    );
    const app = mountApplication(
      {
        scene,
        viewport,
        uiResolution,
        text,
        textRaster: new TextRasterCache({
          draw,
          async mask() {
            throw Error("The startup probe does not use masks");
          },
          async write() {
            throw Error("The startup probe does not use packed pixels");
          },
          async delete() {},
          dispose() {},
        }),
      },
      {
        webRuntime: "host",
        errorScreen: false,
        createContent: () => ({ element: h(StartupFocus) }),
      },
    );

    try {
      await vi.advanceTimersByTimeAsync(70);
      scene.router.flush();
      expect(app.inputSnapshot().focusedID).toBeNull();
      await vi.advanceTimersByTimeAsync(650);
      await app.whenCommitted();
      scene.router.flush();
      if (process.env.RNR_TEST_ENGINE !== "direct") expect(ready).toHaveBeenCalled();
      expect(draw).toHaveBeenCalled();
      expect(app.inputSnapshot().focusedID).toBe("startup:tab:0");
      expect(scene.router.keyEvents).toHaveLength(0);

      for (const [key, id] of [
        ["right", "startup:tab:1"],
        ["left", "startup:tab:0"],
      ]) {
        scene.router.press(key);
        scene.router.press(key, false);
        scene.router.flush();
        await vi.advanceTimersByTimeAsync(100);
        await app.whenCommitted();
        scene.router.flush();
        expect(app.inputSnapshot().focusedID).toBe(id);
      }
    } finally {
      await app.dispose();
      vi.useRealTimers();
    }
  },
);
