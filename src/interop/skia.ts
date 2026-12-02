import { useMemo, type ReactNode } from "react";
import { makeMutable, type MutableValue } from "../animation/sharedValue";
import { noRokuEquivalent, blankView, type BlankViewProps } from "./noRokuEquivalent";

export { Matrix4, multiply4, scale, translate } from "./skiaMatrix";

/**
 * `@shopify/react-native-skia` on Roku. Skia draws with a native GPU canvas
 * that a Roku channel does not have. `Canvas` draws an empty view with its
 * style, so the screen around it still lays out, and every drawing component
 * inside it (`Circle`, `Path`, `Group`, `Image`, the gradients and filters)
 * draws nothing. Loading hooks answer "not loaded": `useImage`, `useFont`,
 * `useSVG` and the others return `null`, as they do before a file loads. The
 * `Skia` factory answers with inert objects, so code that builds paths and
 * paints at import time runs without drawing anything. On Roku use `react-native-svg`
 * for shapes and paths, `expo-linear-gradient` for gradients, and `Image` for
 * pictures.
 */
const ADVICE =
  "Roku has no Skia canvas: draw shapes with react-native-svg, gradients with expo-linear-gradient and pictures with Image.";
const warn = () => noRokuEquivalent("@shopify/react-native-skia", ADVICE);

export interface CanvasProps extends BlankViewProps {
  readonly opaque?: boolean;
  readonly onSize?: unknown;
  readonly [prop: string]: unknown;
}
/** What a Canvas ref exposes; nothing is drawn, so there is no snapshot. */
export interface CanvasHandle {
  makeImageSnapshot(rect?: unknown): null;
  makeImageSnapshotAsync(rect?: unknown): Promise<null>;
  getNativeId(): number;
  redraw(): void;
  measure(callback?: (...values: number[]) => void): void;
}
const canvasHandle = (): CanvasHandle => ({
  makeImageSnapshot: () => null,
  makeImageSnapshotAsync: async () => null,
  getNativeId: () => 0,
  redraw: () => undefined,
  measure: () => undefined,
});
export const Canvas = blankView<CanvasProps>("@shopify/react-native-skia", ADVICE, {
  withChildren: true,
  methods: canvasHandle,
});
export function useCanvasRef(): { current: CanvasHandle | null } {
  return useMemo(() => ({ current: null }), []);
}
/** The canvas size as a shared value, which stays 0 by 0 because nothing is laid out for Skia. */
export function useCanvasSize(): {
  ref: { current: CanvasHandle | null };
  size: MutableValue<{ width: number; height: number }>;
} {
  return useMemo(
    () => ({ ref: { current: null }, size: makeMutable({ width: 0, height: 0 }) }),
    [],
  );
}

/** A drawing component: with no canvas it draws nothing. */
function node(name: string) {
  const component = (_props: { readonly children?: ReactNode; readonly [prop: string]: unknown }) =>
    null;
  Object.defineProperty(component, "name", { value: name });
  return component;
}

export const Circle = node("Circle");
export const Rect = node("Rect");
export const RoundedRect = node("RoundedRect");
export const DiffRect = node("DiffRect");
export const Line = node("Line");
export const Path = node("Path");
export const Oval = node("Oval");
export const Points = node("Points");
export const Patch = node("Patch");
export const Vertices = node("Vertices");
export const Fill = node("Fill");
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
export const Group = node("Group");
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
