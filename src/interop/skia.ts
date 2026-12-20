import {
  createContext,
  createElement,
  useContext,
  useImperativeHandle,
  useMemo,
  useRef,
  type ReactNode,
  type Ref,
} from "react";
import { useAnimatedStyle } from "../animation/reanimated";
import { makeMutable, type MutableValue, type SharedValue } from "../animation/sharedValue";
import { degraded } from "../host/degrade";
import { findNodeHandle, type NativeViewHandle } from "../react-native/nativeViewHandle";
import { View } from "../react-native/primitives";
import { StyleSheet, type NativeStyle } from "../react-native/styleSheet";
import { NO_ROKU_EQUIVALENT, type BlankViewProps } from "./noRokuEquivalent";

export { Matrix4, multiply4, scale, translate } from "./skiaMatrix";

/**
 * The basic declarative shapes use Roku views and their normal transform and
 * clipping support. The Skia factory, image loaders and effects still have no
 * native implementation. They keep their import surface so the rest of the
 * screen can render.
 */
const warn = () =>
  degraded(
    NO_ROKU_EQUIVALENT,
    "@shopify/react-native-skia draws basic filled shapes on Roku. Other drawing effects and snapshots are unavailable. Use react-native-svg for paths, expo-linear-gradient for gradients, and Image for pictures.",
    `${NO_ROKU_EQUIVALENT}:@shopify/react-native-skia`,
  );

interface CanvasSize {
  width: number;
  height: number;
}

export interface CanvasProps extends BlankViewProps {
  readonly opaque?: boolean;
  readonly onSize?: SharedValue<CanvasSize>;
  readonly ref?: Ref<CanvasHandle>;
  readonly [prop: string]: unknown;
}
/** Mounted Canvas bounds are measurable. There is no Skia image snapshot. */
export interface CanvasHandle {
  makeImageSnapshot(rect?: unknown): null;
  makeImageSnapshotAsync(rect?: unknown): Promise<null>;
  getNativeId(): number;
  redraw(): void;
  measure: NativeViewHandle["measure"];
}
export function Canvas(props: CanvasProps) {
  const view = useRef<NativeViewHandle>(null);
  useImperativeHandle(
    props.ref,
    () => ({
      makeImageSnapshot: () => {
        warn();
        return null;
      },
      makeImageSnapshotAsync: async () => {
        warn();
        return null;
      },
      getNativeId: () => findNodeHandle(view.current) ?? 0,
      redraw: () => undefined,
      measure: (callback) => view.current?.measure(callback),
    }),
    [],
  );
  return createElement(
    View,
    {
      ref: view,
      style: [props.style as NativeStyle, { overflow: "hidden" }],
      testID: props.testID,
      nativeID: props.nativeID,
      pointerEvents: props.pointerEvents ?? "none",
      onLayout: (event) => {
        const { width, height } = (event as { nativeEvent: { layout: CanvasSize } }).nativeEvent
          .layout;
        const size = props.onSize;
        if (size && (size.value.width !== width || size.value.height !== height))
          size.value = { width, height };
        props.onLayout?.(event as never);
      },
    },
    props.children,
  );
}
export function useCanvasRef(): { current: CanvasHandle | null } {
  return useMemo(() => ({ current: null }), []);
}
/** Pass the returned ref and shared size to Canvas to observe its dimensions. */
export function useCanvasSize(): {
  ref: { current: CanvasHandle | null };
  size: MutableValue<{ width: number; height: number }>;
} {
  return useMemo(
    () => ({ ref: { current: null }, size: makeMutable({ width: 0, height: 0 }) }),
    [],
  );
}

type Input<T> = T | { readonly value: T };
function current<T>(input: Input<T>): T {
  if (input !== null && typeof input === "object" && "value" in input) return input.value as T;
  return input as T;
}
type Transform = readonly Readonly<Record<string, string | number>>[];
type Color = string | number;
interface DrawProps {
  readonly children?: ReactNode;
  readonly color?: Input<Color>;
  readonly opacity?: Input<number>;
  readonly transform?: Input<Transform>;
  readonly origin?: Input<Vector>;
  readonly [prop: string]: unknown;
}
const paintContext = createContext<Input<Color>>("black");
const originAt = (origin: Vector | undefined, x: number, y: number) => [
  (origin?.x ?? 0) - x,
  (origin?.y ?? 0) - y,
];
function viewTransform(transform: Transform | undefined) {
  return transform?.map((step) => {
    const [key, value] = Object.entries(step)[0] ?? [];
    return (key === "rotate" || key === "rotateZ") && typeof value === "number"
      ? { [key]: `${value}rad` }
      : step;
  });
}
function warnUnsupportedDrawProps(props: DrawProps) {
  if (
    (props.blendMode != null && props.blendMode !== "srcOver") ||
    (props.style != null && props.style !== "fill") ||
    props.clip != null ||
    props.invertClip ||
    props.matrix != null ||
    props.layer ||
    props.paint != null
  )
    warn();
}
function useShape(props: DrawProps, bounds: () => Rect & { radius?: number }) {
  const inheritedColor = useContext(paintContext);
  warnUnsupportedDrawProps(props);
  return useAnimatedStyle(() => {
    const { x, y, width, height, radius } = bounds();
    return {
      position: "absolute",
      left: x,
      top: y,
      width,
      height,
      borderRadius: radius,
      opacity: current(props.opacity),
      backgroundColor: current(props.color ?? inheritedColor),
      transform: viewTransform(current(props.transform)),
      transformOrigin: originAt(current(props.origin), x, y),
    };
  });
}
interface CircleProps extends DrawProps {
  readonly c?: Input<Vector>;
  readonly cx?: Input<number>;
  readonly cy?: Input<number>;
  readonly r?: Input<number>;
}
export function Circle(props: CircleProps) {
  const style = useShape(props, () => {
    const center = current(props.c);
    const radius = current(props.r) ?? 0;
    return {
      x: (center?.x ?? current(props.cx) ?? 0) - radius,
      y: (center?.y ?? current(props.cy) ?? 0) - radius,
      width: radius * 2,
      height: radius * 2,
      radius,
    };
  });
  return props.style !== "stroke" && style.width > 0
    ? createElement(View, { style, pointerEvents: "none" }, props.children)
    : null;
}
interface RectProps extends DrawProps {
  readonly rect?: Input<Rect>;
  readonly x?: Input<number>;
  readonly y?: Input<number>;
  readonly width?: Input<number>;
  readonly height?: Input<number>;
}
export function Rect(props: RectProps) {
  const style = useShape(
    props,
    () =>
      current(props.rect) ?? {
        x: current(props.x) ?? 0,
        y: current(props.y) ?? 0,
        width: current(props.width) ?? 0,
        height: current(props.height) ?? 0,
      },
  );
  return props.style !== "stroke" && style.width > 0 && style.height > 0
    ? createElement(View, { style, pointerEvents: "none" }, props.children)
    : null;
}
export function Fill(props: DrawProps) {
  const inheritedColor = useContext(paintContext);
  warnUnsupportedDrawProps(props);
  const style = useAnimatedStyle(() => ({
    ...StyleSheet.absoluteFill,
    opacity: current(props.opacity),
    backgroundColor: current(props.color ?? inheritedColor),
  }));
  return createElement(View, { style, pointerEvents: "none" }, props.children);
}
export function Group(props: DrawProps) {
  const inheritedColor = useContext(paintContext);
  warnUnsupportedDrawProps(props);
  const style = useAnimatedStyle(() => ({
    ...StyleSheet.absoluteFill,
    opacity: current(props.opacity),
    transform: viewTransform(current(props.transform)),
    transformOrigin: originAt(current(props.origin), 0, 0),
  }));
  return createElement(
    View,
    { style, pointerEvents: "none" },
    createElement(paintContext.Provider, { value: props.color ?? inheritedColor }, props.children),
  );
}

/** Unsupported drawing components keep their public export and warn once. */
function node(name: string) {
  const component = (_props: {
    readonly children?: ReactNode;
    readonly [prop: string]: unknown;
  }) => {
    warn();
    return null;
  };
  Object.defineProperty(component, "name", { value: name });
  return component;
}

export const RoundedRect = node("RoundedRect");
export const DiffRect = node("DiffRect");
export const Line = node("Line");
export const Path = node("Path");
export const Oval = node("Oval");
export const Points = node("Points");
export const Patch = node("Patch");
export const Vertices = node("Vertices");
export const FitBox = node("FitBox");
export const BoxShadow = node("BoxShadow");
export const Box = node("Box");
export const Atlas = node("Atlas");
export const BackdropFilter = node("BackdropFilter");
export const BackdropBlur = node("BackdropBlur");
export const Image = node("Image");
export const ImageShader = node("ImageShader");
export const ImageSVG = node("ImageSVG");
export const RadialGradient = node("RadialGradient");
export const LinearGradient = node("LinearGradient");
export const TwoPointConicalGradient = node("TwoPointConicalGradient");
export const SweepGradient = node("SweepGradient");
export const ColorShader = node("ColorShader");
export const Turbulence = node("Turbulence");
export const FractalNoise = node("FractalNoise");
export const Shader = node("Shader");
export const Text = node("Text");
export const Glyphs = node("Glyphs");
export const TextBlob = node("TextBlob");
export const TextPath = node("TextPath");
export const ColorMatrix = node("ColorMatrix");
export const OpacityMatrix = node("OpacityMatrix");
export const BlendColor = node("BlendColor");
export const Lerp = node("Lerp");
export const LinearToSRGBGamma = node("LinearToSRGBGamma");
export const SRGBToLinearGamma = node("SRGBToLinearGamma");
export const LumaColorFilter = node("LumaColorFilter");
export const BlurMask = node("BlurMask");
export const Blur = node("Blur");
export const Offset = node("Offset");
export const DisplacementMap = node("DisplacementMap");
export const Shadow = node("Shadow");
export const Morphology = node("Morphology");
export const RuntimeShader = node("RuntimeShader");
export const DiscretePathEffect = node("DiscretePathEffect");
export const DashPathEffect = node("DashPathEffect");
export const CornerPathEffect = node("CornerPathEffect");
export const SumPathEffect = node("SumPathEffect");
export const Line2DPathEffect = node("Line2DPathEffect");
export const Path1DPathEffect = node("Path1DPathEffect");
export const Path2DPathEffect = node("Path2DPathEffect");
export const Picture = node("Picture");
export const Mask = node("Mask");
export const Paint = node("Paint");
export const Blend = node("Blend");
export const Skottie = node("Skottie");
export const ImageFilter = node("ImageFilter");
export const Paragraph = node("Paragraph");
export const ShaderLib = Object.freeze({});

/** Loading hooks answer "not loaded yet", which is what they answer before a file arrives. */
export const useImage = (_source?: unknown, _onError?: (error: Error) => void): null => null;
export const useFont = (
  _source?: unknown,
  _size?: number,
  _onError?: (error: Error) => void,
): null => null;
export const useFonts = (_sources?: unknown): null => null;
export const useTypeface = (_source?: unknown, _onError?: (error: Error) => void): null => null;
export const useSVG = (_source?: unknown, _onError?: (error: Error) => void): null => null;
export const useAnimatedImage = (_source?: unknown, _onError?: (error: Error) => void): null =>
  null;
export const useData = (_source?: unknown, _onError?: (error: Error) => void): null => null;
export const useRawData = (_source?: unknown, _factory?: unknown): null => null;
export function useAnimatedImageValue(_source?: unknown): MutableValue<null> {
  return useMemo(() => makeMutable(null), []);
}
/** The Skia clock in milliseconds; it stays 0 because nothing draws. */
export function useClock(): MutableValue<number> {
  return useMemo(() => makeMutable(0), []);
}
export const makeImageFromView = async (_ref?: unknown): Promise<null> => null;
export const matchFont = (_style?: unknown, _fontMgr?: unknown): null => null;
export const listFontFamilies = (): string[] => [];

type Inert = ((...args: unknown[]) => Inert) & { readonly [key: string]: Inert };
/** An object any property of which is a function that returns another such object: Skia's factory with no native library behind it. */
function inert(): Inert {
  const target = function () {} as unknown as Inert;
  return new Proxy(target, {
    get: (_target, property) => {
      if (property === "then" || property === Symbol.toPrimitive) return undefined;
      if (property === "toString") return () => "[Skia unavailable on Roku]";
      return inert();
    },
    apply: () => {
      warn();
      return inert();
    },
  });
}
/** Skia's native factory (`Skia.Paint()`, `Skia.Path.Make()`, ...). Every call answers with an inert object. */
export const Skia = inert();

export interface Vector {
  x: number;
  y: number;
}
export interface Rect extends Vector {
  width: number;
  height: number;
}
export interface RRect {
  rect: Rect;
  rx: number;
  ry: number;
}
export const vec = (x: number = 0, y: number = x): Vector => ({ x, y });
export const point = (x: number, y: number): Vector => ({ x, y });
export function polar2Canvas(
  { radius, theta }: { radius: number; theta: number },
  center: Vector,
): Vector {
  return { x: center.x + radius * Math.cos(theta), y: center.y - radius * Math.sin(theta) };
}
export const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
export const rrect = (r: Rect, rx: number, ry: number): RRect => ({ rect: r, rx, ry });
export const size = (width: number, height: number) => ({ width, height });
export const add = (a: Vector, b: Vector): Vector => vec(a.x + b.x, a.y + b.y);
export const sub = (a: Vector, b: Vector): Vector => vec(a.x - b.x, a.y - b.y);
export const neg = (a: Vector): Vector => vec(-a.x, -a.y);
export const dist = (a: Vector, b: Vector): number => Math.hypot(a.x - b.x, a.y - b.y);
export const topLeft = (r: Rect): Vector => vec(r.x, r.y);
export const topRight = (r: Rect): Vector => vec(r.x + r.width, r.y);
export const bottomLeft = (r: Rect): Vector => vec(r.x, r.y + r.height);
export const bottomRight = (r: Rect): Vector => vec(r.x + r.width, r.y + r.height);
export const center = (r: Rect): Vector => vec(r.x + r.width / 2, r.y + r.height / 2);
export const mix = (value: number, x: number, y: number): number => x * (1 - value) + y * value;
export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);
export const saturate = (value: number): number => clamp(value, 0, 1);
export const toDegrees = (radians: number): number => (radians * 180) / Math.PI;

/** The numbering of Skia's enums is not kept: values only need to be distinct for code that compares them. */
function enumOf<const T extends readonly string[]>(
  names: T,
): { readonly [K in T[number]]: number } {
  return Object.freeze(Object.fromEntries(names.map((name, index) => [name, index]))) as never;
}
export const TileMode = enumOf(["Clamp", "Repeat", "Mirror", "Decal"]);
export const BlendMode = enumOf([
  "Clear",
  "Src",
  "Dst",
  "SrcOver",
  "DstOver",
  "SrcIn",
  "DstIn",
  "SrcOut",
  "DstOut",
  "SrcATop",
  "DstATop",
  "Xor",
  "Plus",
  "Modulate",
  "Screen",
  "Overlay",
  "Darken",
  "Lighten",
  "ColorDodge",
  "ColorBurn",
  "HardLight",
  "SoftLight",
  "Difference",
  "Exclusion",
  "Multiply",
  "Hue",
  "Saturation",
  "Color",
  "Luminosity",
]);
export const PaintStyle = enumOf(["Fill", "Stroke"]);
export const StrokeCap = enumOf(["Butt", "Round", "Square"]);
export const StrokeJoin = enumOf(["Miter", "Round", "Bevel"]);
export const FilterMode = enumOf(["Nearest", "Linear"]);
export const MipmapMode = enumOf(["None", "Nearest", "Linear"]);
export const ClipOp = enumOf(["Difference", "Intersect"]);
export const FillType = enumOf(["Winding", "EvenOdd", "InverseWinding", "InverseEvenOdd"]);
export const BlurStyle = enumOf(["Normal", "Solid", "Outer", "Inner"]);
export const PointMode = enumOf(["Points", "Lines", "Polygon"]);
export const VertexMode = enumOf(["Triangles", "TriangleStrip", "TriangleFan"]);
export const FontSlant = enumOf(["Upright", "Italic", "Oblique"]);
export const TextAlign = enumOf(["Left", "Right", "Center", "Justify", "Start", "End"]);
export const TextDirection = enumOf(["RTL", "LTR"]);
export const ImageFormat = enumOf(["JPEG", "PNG", "WEBP"]);
export const PathOp = enumOf(["Difference", "Intersect", "Union", "XOR", "ReverseDifference"]);

export const HAS_REANIMATED_3 = true;
export const HAS_REANIMATED_4 = true;
export const REANIMATED_VERSION_MAJOR = 4;
export const isOnMainThread = (): boolean => true;

export * from "../compatibility/skia";
