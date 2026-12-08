import { createElement, type ReactElement } from "react";
import { degraded } from "../host/degrade";
import { View } from "../react-native/primitives";

/**
 * `react-native-svg/css` and the components in `react-native-svg` that draw an SVG
 * document given as text or by address (`SvgXml`, `SvgUri`, `SvgCss`, `SvgCssUri`,
 * `LocalSvg`, `WithLocalSvg`). Roku draws vector shapes from rasters made at build
 * time (see `Svg`), so a document that arrives as text or from a file at run time
 * cannot be drawn: each of these draws an empty view of the size it was given, never
 * reports a load or an error, and warns once in development. For a logo or an icon,
 * use an image, or the `Svg` elements in JSX.
 */
interface DocumentProps {
  readonly width?: number | string;
  readonly height?: number | string;
  readonly style?: unknown;
  readonly [prop: string]: unknown;
}

function blank(name: string, props: DocumentProps): ReactElement {
  degraded(
    "C09_SVG_CHILD",
    `${name} draws an SVG document that arrives as text or as a file at run time, which Roku cannot rasterize; it draws an empty view. Use an image, or Svg shapes in JSX.`,
    `C09_SVG_CHILD:${name}`,
  );
  const size = {
    ...(props.width != null ? { width: props.width } : {}),
    ...(props.height != null ? { height: props.height } : {}),
  };
  return createElement(View, { style: [size, props.style] } as never);
}
export const SvgXml = (props: DocumentProps): ReactElement => blank("SvgXml", props);
export const SvgUri = (props: DocumentProps): ReactElement => blank("SvgUri", props);
export const SvgCss = (props: DocumentProps): ReactElement => blank("SvgCss", props);
export const SvgCssUri = (props: DocumentProps): ReactElement => blank("SvgCssUri", props);
export const LocalSvg = (props: DocumentProps): ReactElement => blank("LocalSvg", props);
export const WithLocalSvg = (props: DocumentProps): ReactElement => blank("WithLocalSvg", props);

export { SvgCss as SvgWithCss };
export { SvgCssUri as SvgWithCssUri };
export * from "../compatibility/svgCss";
