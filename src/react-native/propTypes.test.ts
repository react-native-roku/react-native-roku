import { describe, expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import {
  ColorPropType,
  EdgeInsetsPropType,
  ImagePropTypes,
  PointPropType,
  TextPropTypes,
  ViewPropTypes,
} from "./index";

const warnings = developmentWarnings();

describe("removed prop type objects", () => {
  it("are exported with the keys libraries read, and every check passes", () => {
    for (const types of [ViewPropTypes, TextPropTypes, ImagePropTypes]) {
      expect(types.style).toBeTypeOf("function");
      expect(types.style.isRequired({ style: 1 }, "style", "Carousel")).toBeNull();
    }
    expect(ViewPropTypes.onLayout).toBeTypeOf("function");
    expect(TextPropTypes.numberOfLines).toBeTypeOf("function");
    expect(ImagePropTypes.source).toBeTypeOf("function");
    // The shape React's prop-types calls: (props, propName, componentName, location, propFullName, secret).
    for (const check of [ColorPropType, EdgeInsetsPropType, PointPropType])
      expect(check({}, "color", "X")).toBeNull();
  });
  it("say once in development that they check nothing", () => {
    ViewPropTypes.style({}, "style");
    ViewPropTypes.style({}, "style");
    TextPropTypes.style({}, "style");
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });
  it("can be spread into a shape, as snap-carousel-era code does", () => {
    const shape = { ...ViewPropTypes, extra: ColorPropType };
    expect(Object.keys(shape)).toContain("accessibilityLabel");
    expect(Object.keys(shape)).toContain("extra");
  });
});
