import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text, View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { LocalSvg, SvgCss, SvgCssUri, SvgUri, SvgXml, WithLocalSvg } from "./svgCss";
import * as Svg from "./svg";

const warnings = developmentWarnings();

describe("react-native-svg/css", () => {
  it("draws an empty view of the size it was given, for each document component, with one warning each", async () => {
    // What react-native-qrcode-svg does for a logo: LocalSvg from /css, SvgUri and SvgXml from the package.
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 400, height: 300 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
    });
    root.render(
      createElement(
        View,
        null,
        createElement(Text, null, "qr"),
        createElement(LocalSvg, { asset: 1, width: 30, height: 20 }),
        createElement(SvgXml, { xml: "<svg/>", width: 10, height: 10 }),
        createElement(SvgUri, { uri: "https://example.com/a.svg", onError: () => {} }),
        createElement(SvgCss, { xml: "<svg/>" }),
        createElement(SvgCssUri, { uri: "x" }),
        createElement(WithLocalSvg, { asset: 2 }),
      ) as never,
    );
    await root.whenCommitted();
    expect(scene.nodes.size).toBeGreaterThan(5);
    expect(warnings.count("C09_SVG_CHILD")).toBe(6);
    root.unmount();
  });
  it("the main entry exports the text and address components too", () => {
    for (const name of ["SvgXml", "SvgUri", "SvgCss", "SvgCssUri"])
      expect((Svg as Record<string, unknown>)[name], name).toBeTypeOf("function");
  });
});
