import { createElement, useMemo, useState, type ReactNode } from "react";
import { Text, type useElement } from "../react-native/primitives";
import { useNativeHost } from "../react-native/nativeHostContext";
import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import { BitmapLayer } from "../graphics/BitmapLayer";
import { shapes, type Shape, type SvgProps } from "./svgElements";
import { svgPath, type Point } from "./svgPath";
import { svgPixels, type VectorPaint } from "./svgPixels";

type Attributes = Record<string, unknown>;
type Draw =
  { kind: "paint"; paint: VectorPaint } | { kind: "text"; props: Attributes; text: string };
const number = (value: unknown, fallback = 0) => {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isFinite(parsed) || Math.abs(parsed) > 1e7) {
    degraded(
      "C09_SVG_NUMBER",
      `An SVG coordinate ${String(value)} is not a finite number below 1e7; ${fallback} is used instead.`,
    );
    return fallback;
  }
  return parsed;
};
/** react-native-svg draws what it can and leaves out the rest; so does this. */
const skipped = (tag: string, why: string, code: string): Draw[] => {
  degraded(code, `SVG ${tag} ${why}; it is left out of the drawing.`, `${code}:${tag}`);
  return [];
};
function drawings(nodes: readonly Shape[], inherited: Attributes = {}): Draw[] {
  return nodes.flatMap(([tag, attributes]): Draw[] => {
    // Definitions have no visible geometry unless a shape refers to them.
    if (tag === "defs") return [];
    if (attributes.transform || attributes.clipPath || attributes.mask)
      degraded(
        "C09_SVG_TRANSFORM",
        "Dynamic vector transforms, clip paths and masks need a graphics adapter; the shape is drawn without them.",
      );
    const props: Attributes = {
      ...inherited,
      ...attributes,
      opacity: number(inherited.opacity, 1) * number(attributes.opacity, 1),
    };
    if (props.color === "currentColor") props.color = inherited.color;
    const paintColor = (value: unknown) =>
      String(value === "currentColor" ? (props.color ?? "black") : value);
    if (tag === "g") {
      const parent = { ...props };
      delete parent.children;
      return drawings(shapes(attributes.children), parent);
    }
    if (tag === "text") {
      if (typeof attributes.children !== "string" && typeof attributes.children !== "number")
        return skipped(tag, "text with anything but a plain string is not drawn", "C09_SVG_TEXT");
      return [
        {
          kind: "text",
          props: { ...props, fill: paintColor(props.fill ?? "black") },
          text: String(attributes.children),
        },
      ];
    }
    let paths: Point[][];
    if (tag === "path") {
      try {
        paths = svgPath(String(props.d ?? ""));
      } catch (error) {
        if (!(error instanceof RokuHostError)) throw error;
        return skipped(tag, `has path data Roku cannot read (${error.message})`, "C09_SVG_PATH");
      }
    } else if (tag === "rect") {
      const x = number(props.x),
        y = number(props.y),
        w = number(props.width),
        h = number(props.height);
      if (props.rx || props.ry)
        degraded(
          "C09_SVG_RECT",
          "Rounded dynamic SVG rectangles need a path adapter; the rectangle is drawn with square corners.",
        );
      paths = [
        [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
          [x, y],
        ],
      ];
    } else if (tag === "line")
      paths = [
        [
          [number(props.x1), number(props.y1)],
          [number(props.x2), number(props.y2)],
        ],
      ];
    else if (tag === "circle" || tag === "ellipse") {
      const cx = number(props.cx),
        cy = number(props.cy),
        rx = number(props.rx ?? props.r),
        ry = number(props.ry ?? props.r);
      paths = [
        Array.from(
          { length: 129 },
          (_, i) =>
            [
              cx + rx * Math.cos((i * Math.PI) / 64),
              cy + ry * Math.sin((i * Math.PI) / 64),
            ] as Point,
        ),
      ];
    } else return skipped(tag, "is not a shape Roku draws", "C09_SVG_SHAPE");
    return [
      {
        kind: "paint",
        paint: {
          paths,
          fill: paintColor(props.fill ?? "black"),
          stroke: props.stroke === undefined ? undefined : paintColor(props.stroke),
          strokeWidth: number(props.strokeWidth, 1),
          strokeLinecap: props.strokeLinecap === "butt" ? "butt" : undefined,
          opacity: number(props.opacity, 1),
          fillOpacity: number(props.fillOpacity, 1),
          strokeOpacity: number(props.strokeOpacity, 1),
        },
      },
    ];
  });
}

function Bitmap({
  commands,
  box,
  scale,
}: {
  commands: readonly VectorPaint[];
  box: readonly number[];
  scale: number;
}) {
  const width = Math.ceil(box[2] * scale),
    height = Math.ceil(box[3] * scale);
  const shifted = commands.map((command) => ({
    ...command,
    strokeWidth: (command.strokeWidth ?? 1) * scale,
    paths: command.paths.map((path) =>
      path.map(([x, y]) => [(x - box[0]) * scale, (y - box[1]) * scale] as Point),
    ),
  }));
  return createElement(BitmapLayer, {
    identity: JSON.stringify(shifted),
    width,
    height,
    pixels: () => svgPixels(width, height, shifted),
  });
}

function SvgLabel({
  draw,
  scale,
  left,
  top,
}: {
  draw: Extract<Draw, { kind: "text" }>;
  scale: number;
  left: number;
  top: number;
}) {
  const [width, setWidth] = useState(0),
    fontSize = number(draw.props.fontSize, 16) * scale;
  const anchor = draw.props.textAnchor ?? "start";
  return createElement(
    Text,
    {
      style: {
        position: "absolute",
        left:
          left +
          number(draw.props.x) * scale -
          width * (anchor === "middle" ? 0.5 : anchor === "end" ? 1 : 0),
        top: top + number(draw.props.y) * scale - fontSize,
        fontSize,
        color: String(draw.props.fill ?? "black"),
        opacity: number(draw.props.opacity, 1),
        fontFamily: typeof draw.props.fontFamily === "string" ? draw.props.fontFamily : undefined,
      },
      onLayout(event: unknown) {
        const next = (event as { nativeEvent: { layout: { width: number } } }).nativeEvent.layout
          .width;
        setWidth((old) => (old === next ? old : next));
      },
    },
    draw.text,
  );
}

/** Bitmap paths and native font labels retain SVG source order and measured placement. */
export function DynamicSvg({
  props,
  element,
  children,
  box,
}: {
  props: SvgProps;
  element: ReturnType<typeof useElement>;
  children: readonly Shape[];
  box: readonly number[];
}) {
  const [size, setSize] = useState<{ width: number; height: number }>();
  const density = useNativeHost().uiResolution?.pixelScale;
  const color = props.color ?? element.style.color;
  const commands = useMemo(
    () =>
      drawings(children, {
        color,
        fill: props.fill ?? "black",
        stroke: props.stroke,
        strokeWidth: props.strokeWidth,
      }),
    [children, color, props.fill, props.stroke, props.strokeWidth],
  );
  const layers: Array<readonly VectorPaint[] | Extract<Draw, { kind: "text" }>> = [];
  for (const command of commands) {
    if (command.kind === "text") layers.push(command);
    else {
      const last = layers.at(-1);
      if (Array.isArray(last)) (last as VectorPaint[]).push(command.paint);
      else layers.push([command.paint]);
    }
  }
  const scale = size ? Math.min(size.width / box[2], size.height / box[3]) : 0;
  // The viewBox defines coordinates. Rasterize at the size the laid-out SVG
  // occupies on the physical screen, up to the original bitmap resolution.
  const bitmapScale = Math.min(1, scale * (density ? Math.max(...density) : 1));
  const left = size ? (size.width - box[2] * scale) / 2 - box[0] * scale : 0,
    top = size ? (size.height - box[3] * scale) / 2 - box[1] * scale : 0;
  const items: ReactNode[] = layers.map((layer, index) =>
    Array.isArray(layer)
      ? bitmapScale > 0
        ? createElement(Bitmap, { key: index, commands: layer, box, scale: bitmapScale })
        : null
      : size
        ? createElement(SvgLabel, {
            key: index,
            draw: layer as Extract<Draw, { kind: "text" }>,
            scale,
            left,
            top,
          })
        : null,
  );
  return createElement(
    "group",
    {
      fields: element.fields,
      layout: {
        ...element.layout,
        onLayout(event: unknown) {
          const value = (
            event as {
              nativeEvent: { layout: { width: number; height: number } };
            }
          ).nativeEvent.layout;
          if (value.width > 0 && value.height > 0)
            setSize((previous) =>
              previous?.width === value.width && previous.height === value.height
                ? previous
                : { width: value.width, height: value.height },
            );
          props.onLayout?.(event);
        },
      },
    },
    ...items,
  );
}
