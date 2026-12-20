import { Children, isValidElement, Fragment, type ReactNode } from "react";
import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { NativeElementProps } from "../react-native/primitives";

export interface ShapeProps {
  readonly children?: ReactNode;
  readonly [key: string]: unknown;
}
export type Shape = readonly [string, ShapeProps];
function shape(tag: string) {
  const component = (_props: ShapeProps) => {
    throw new RokuHostError("C09_SVG_CONTEXT", `${tag} must be inside Svg`);
  };
  return Object.assign(component, { svgTag: tag });
}
export const Path = shape("path"),
  Rect = shape("rect"),
  Circle = shape("circle"),
  Ellipse = shape("ellipse"),
  Line = shape("line"),
  Polyline = shape("polyline"),
  Polygon = shape("polygon"),
  G = shape("g");
export const Defs = shape("defs"),
  ClipPath = shape("clipPath"),
  Mask = shape("mask"),
  LinearGradient = shape("linearGradient"),
  RadialGradient = shape("radialGradient"),
  Stop = shape("stop"),
  Pattern = shape("pattern"),
  Text = shape("text"),
  TSpan = shape("tspan"),
  Use = shape("use"),
  Symbol = shape("symbol"),
  Image = shape("image");
export function warnSvgFilter(): void {
  degraded(
    "C09_SVG_FILTER",
    "SVG filters are unsupported on Roku; artwork is drawn without the filter.",
  );
}

function ignoreFilter(_props: ShapeProps): null {
  warnSvgFilter();
  return null;
}

export {
  ignoreFilter as FeBlend,
  ignoreFilter as FeColorMatrix,
  ignoreFilter as FeComponentTransfer,
  ignoreFilter as FeComposite,
  ignoreFilter as FeConvolveMatrix,
  ignoreFilter as FeDiffuseLighting,
  ignoreFilter as FeDisplacementMap,
  ignoreFilter as FeDistantLight,
  ignoreFilter as FeDropShadow,
  ignoreFilter as FeFlood,
  ignoreFilter as FeFuncA,
  ignoreFilter as FeFuncB,
  ignoreFilter as FeFuncG,
  ignoreFilter as FeFuncR,
  ignoreFilter as FeGaussianBlur,
  ignoreFilter as FeImage,
  ignoreFilter as FeMerge,
  ignoreFilter as FeMergeNode,
  ignoreFilter as FeMorphology,
  ignoreFilter as FeOffset,
  ignoreFilter as FePointLight,
  ignoreFilter as FeSpecularLighting,
  ignoreFilter as FeSpotLight,
  ignoreFilter as FeTile,
  ignoreFilter as FeTurbulence,
  ignoreFilter as Filter,
};

export function shapes(children: ReactNode): Shape[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<ShapeProps>(child)) {
      degraded(
        "C09_SVG_CHILD",
        "Svg draws only vector shapes; a child that is not one is left out.",
        "C09_SVG_CHILD:text",
      );
      return [];
    }
    if (child.type === Fragment) return shapes(child.props.children);
    if (child.type === ignoreFilter) {
      warnSvgFilter();
      return [];
    }
    const tag = (child.type as { svgTag?: string }).svgTag;
    if (!tag) {
      degraded(
        "C09_SVG_CHILD",
        "A custom component inside Svg needs a vector adapter, which Roku lacks; it is left out.",
        "C09_SVG_CHILD:custom",
      );
      return [];
    }
    if (tag === "defs") {
      const definitions = Children.toArray(child.props.children);
      const retained = definitions.filter(
        (definition) => !isValidElement(definition) || definition.type !== ignoreFilter,
      );
      if (retained.length !== definitions.length) {
        warnSvgFilter();
        return retained.length ? [[tag, { ...child.props, children: retained }] as const] : [];
      }
    }
    if (!child.props.filter) return [[tag, child.props] as const];
    const { filter: _filter, ...unfiltered } = child.props;
    warnSvgFilter();
    return [[tag, unfiltered] as const];
  });
}
export interface SvgProps extends NativeElementProps {
  readonly width?: number | string;
  readonly height?: number | string;
  readonly viewBox?: string;
  readonly stroke?: string;
  readonly fill?: string;
  readonly color?: string;
  readonly strokeWidth?: number | string;
  readonly opacity?: number;
  readonly filter?: string;
  readonly strokeLinecap?: string;
  readonly strokeLinejoin?: string;
}
