// Expo Router's `NativeTabs` (`expo-router/unstable-native-tabs`) on a Roku: the
// platform tab bar of iOS and Android has no Roku equivalent, so the same markup
// (`NativeTabs.Trigger` with `Label`, `Icon` and `Badge` children) draws this
// package's own Tabs. A trigger names a route, its label, an icon given as an image
// source or a `VectorIcon`, and a badge; options that only change how the platform's
// native bar looks are ignored, once, with a development warning.
import {
  Children,
  Fragment,
  cloneElement,
  createElement,
  isValidElement,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import { degraded } from "../host/degrade";
import { Image } from "../react-native/image";
import { Tabs, type TabsProps } from "./navigators";

type Style = Record<string, unknown>;
type IconSource = unknown;

export interface NativeTabsTriggerLabelProps {
  readonly children?: string;
  readonly selectedStyle?: Style;
  readonly hidden?: boolean;
}
export interface NativeTabsTriggerIconProps {
  /** An image source, a `VectorIcon` element, or `{ default, selected }` of those. */
  readonly src?: IconSource;
  readonly selectedColor?: string;
  /** Platform symbols (`sf`, `xcasset`, `drawable`, `md`) have no Roku drawing. */
  readonly sf?: unknown;
  readonly xcasset?: unknown;
  readonly drawable?: unknown;
  readonly md?: unknown;
}
export interface NativeTabsTriggerBadgeProps {
  readonly children?: string;
  readonly hidden?: boolean;
  readonly selectedBackgroundColor?: string;
}
export interface VectorIconProps {
  readonly family: ComponentType<Record<string, unknown>>;
  readonly name: string;
  readonly size?: number;
  readonly color?: string;
}
export interface NativeTabTriggerProps {
  readonly name?: string;
  readonly hidden?: boolean;
  readonly children?: ReactNode;
  readonly [key: string]: unknown;
}
export interface NativeTabsProps {
  readonly screenListeners?: TabsProps["screenListeners"];
  readonly children?: ReactNode;
  readonly tintColor?: string;
  readonly iconColor?: string | { readonly default?: string; readonly selected?: string };
  readonly labelStyle?: Style;
  readonly backgroundColor?: string;
  readonly backBehavior?: "firstRoute" | "initialRoute" | "order" | "history" | "none";
  readonly [key: string]: unknown;
}

/** Elements that only describe a trigger: they draw nothing themselves. */
const part = <P>(name: string) => {
  const Component = (_props: P): null => null;
  Component.displayName = name;
  return Component;
};
export const Label = part<NativeTabsTriggerLabelProps>("NativeTabs.Trigger.Label");
export const Icon = part<NativeTabsTriggerIconProps>("NativeTabs.Trigger.Icon");
export const Badge = part<NativeTabsTriggerBadgeProps>("NativeTabs.Trigger.Badge");
/** Draws an icon from an icon family (`@expo/vector-icons`): the family component with
 * this name, size and color. Inside `Icon src`, the tab bar sets the size and color. */
export function VectorIcon({ family, name, size, color }: VectorIconProps): ReactElement {
  return createElement(family, { name, size, color });
}

const trigger = (_props: NativeTabTriggerProps): null => null;
trigger.displayName = "NativeTabs.Trigger";

function BottomAccessory(_props: { readonly children?: ReactNode }): null {
  degraded(
    "C32_PLATFORM_API",
    "NativeTabs.BottomAccessory is an iOS 26 bar accessory; nothing is drawn for it",
    "native-tabs-accessory",
  );
  return null;
}
BottomAccessory.usePlacement = (): "regular" | "inline" => "regular";

export const NativeTabTrigger = Object.assign(trigger, { Label, Icon, Badge, VectorIcon });

/** Props of NativeTabs and of a trigger that change only how a platform's own bar looks. */
const platformOnly = new Set([
  "blurEffect",
  "minimizeBehavior",
  "badgeBackgroundColor",
  "badgeTextColor",
  "indicatorColor",
  "rippleColor",
  "disableIndicator",
  "labelVisibilityMode",
  "disableTransparentOnScrollEdge",
  "disableAutomaticContentInsets",
  "shadowColor",
  "role",
  "disablePopToTop",
  "disableScrollToTop",
  "contentStyle",
  "unstable_nativeProps",
]);
const noteIgnored = (props: Record<string, unknown>) => {
  for (const key of Object.keys(props))
    if (platformOnly.has(key) && props[key] !== undefined)
      degraded(
        "C32_PLATFORM_API",
        `NativeTabs option ${key} changes the platform's native tab bar, which a Roku does not have; it is ignored`,
        "native-tabs-option",
      );
};

/** The triggers among the children, looking into fragments. */
function triggersOf(children: ReactNode): ReactElement<NativeTabTriggerProps>[] {
  const found: ReactElement<NativeTabTriggerProps>[] = [];
  for (const child of Children.toArray(children)) {
    if (!isValidElement(child)) continue;
    if (child.type === Fragment)
      found.push(...triggersOf((child.props as { children?: ReactNode }).children));
    else if (typeof (child.props as NativeTabTriggerProps).name === "string")
      found.push(child as ReactElement<NativeTabTriggerProps>);
  }
  return found;
}

const pickState = (value: unknown, focused: boolean): unknown =>
  value !== null &&
  typeof value === "object" &&
  !isValidElement(value) &&
  ("default" in value || "selected" in value)
    ? focused
      ? ((value as { selected?: unknown }).selected ?? (value as { default?: unknown }).default)
      : ((value as { default?: unknown }).default ?? (value as { selected?: unknown }).selected)
    : value;

function iconRenderer(props: NativeTabsTriggerIconProps) {
  if (props.src === undefined) {
    if (
      props.sf !== undefined ||
      props.xcasset !== undefined ||
      props.drawable !== undefined ||
      props.md !== undefined
    )
      degraded(
        "C32_PLATFORM_API",
        "NativeTabs icons given as sf, xcasset, drawable or md are platform symbols; pass src (an image or a VectorIcon) to draw one on a Roku",
        "native-tabs-symbol",
      );
    return undefined;
  }
  return ({ focused, color, size }: { focused: boolean; color: string; size: number }) => {
    const source = pickState(props.src, focused);
    const tint = focused && props.selectedColor ? props.selectedColor : color;
    if (isValidElement(source))
      return cloneElement(source as ReactElement<Record<string, unknown>>, {
        color: tint,
        size: (source.props as { size?: number }).size ?? size,
      });
    if (source === undefined || source === null) return null;
    return createElement(Image, {
      source: source as never,
      style: { width: size, height: size, tintColor: tint } as never,
    });
  };
}

/** The options of one tab, from its trigger's props and its Label, Icon and Badge children. */
function triggerOptions(element: ReactElement<NativeTabTriggerProps>): Record<string, unknown> {
  const props = element.props;
  noteIgnored(props);
  const options: Record<string, unknown> = {
    ...(props.options as Record<string, unknown> | undefined),
  };
  if (props.hidden) options.href = null;
  if (typeof props.testID === "string") options.tabBarTestID = props.testID;
  if (typeof props.accessibilityLabel === "string")
    options.tabBarAccessibilityLabel = props.accessibilityLabel;
  for (const child of Children.toArray(props.children)) {
    if (!isValidElement(child)) continue;
    const childProps = child.props as Record<string, unknown>;
    if (child.type === Label) {
      if (childProps.hidden) options.tabBarShowLabel = false;
      else if (typeof childProps.children === "string") {
        options.title = childProps.children;
        options.tabBarLabel = childProps.children;
      }
    } else if (child.type === Icon) {
      const icon = iconRenderer(childProps as NativeTabsTriggerIconProps);
      if (icon) options.tabBarIcon = icon;
    } else if (child.type === Badge) {
      if (!childProps.hidden && typeof childProps.children === "string")
        options.tabBarBadge = childProps.children;
    }
  }
  return options;
}

const colorOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

function NativeTabsComponent(props: NativeTabsProps) {
  const { children, tintColor, iconColor, labelStyle, backgroundColor, backBehavior } = props;
  noteIgnored(props);
  const screenOptions: Record<string, unknown> = {};
  const selected = (labelStyle as { selected?: Style } | undefined)?.selected;
  const label =
    labelStyle && ("default" in labelStyle || "selected" in labelStyle)
      ? (labelStyle as { default?: Style }).default
      : labelStyle;
  const active = colorOf(tintColor) ?? colorOf(selected?.color);
  if (active) screenOptions.tabBarActiveTintColor = active;
  const inactive = colorOf(
    typeof iconColor === "object" && iconColor !== null ? iconColor.default : iconColor,
  );
  if (inactive) screenOptions.tabBarInactiveTintColor = inactive;
  if (label) {
    const { color: _color, ...rest } = label as Style;
    if (Object.keys(rest).length) screenOptions.tabBarLabelStyle = rest;
  }
  const background = colorOf(backgroundColor);
  if (background) screenOptions.tabBarStyle = { backgroundColor: background };
  return createElement(
    Tabs,
    { screenOptions, backBehavior, screenListeners: props.screenListeners, nativeTabEvents: true },
    triggersOf(children).map((element) =>
      createElement(Tabs.Screen, {
        key: element.props.name,
        name: element.props.name,
        options: triggerOptions(element),
      }),
    ),
  );
}
NativeTabsComponent.displayName = "NativeTabs";

export const NativeTabs = Object.assign(NativeTabsComponent, {
  Trigger: NativeTabTrigger,
  BottomAccessory,
});

export * from "../compatibility/expoRouterNativeTabs";
