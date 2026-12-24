import { createElement, type ComponentPropsWithoutRef, type PropsWithChildren } from "react";
import type { ViewProps } from "react-native";
import { expect, expectTypeOf, it } from "vitest";
import { View } from "./index";

// Screen and ScreenStack extend ViewProps directly. The gesture root adds
// PropsWithChildren around its native view props.
interface ScreenProps extends ViewProps {
  readonly activityState?: number;
}

interface RootViewNativeProps extends ViewProps {
  readonly unstable_forceActive?: boolean;
}

type RootProps = PropsWithChildren<RootViewNativeProps>;

it("exposes the View style type to native wrappers through react-native", () => {
  expectTypeOf<RootProps["style"]>().toEqualTypeOf<
    ComponentPropsWithoutRef<typeof View>["style"]
  >();
  expectTypeOf<42>().not.toMatchTypeOf<RootProps["style"]>();
  const screen: ScreenProps = { style: { flex: 1 } };
  const root: RootProps = {
    children: createElement(View, screen),
    style: [{ width: 1920, height: 1080 }, false],
  };
  const element = createElement(View, root);
  expect(element.props.style).toBe(root.style);
  expect(element.props.children).toBe(root.children);
});
