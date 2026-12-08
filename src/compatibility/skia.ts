// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import {
  unavailableClass,
  unavailableComponent,
  unavailableFunction,
  unavailableHook,
} from "../host/adapterFallbacks";

export const AlphaType = /* @__PURE__ */ Object.freeze({
  Unknown: 0,
  Opaque: 1,
  Premul: 2,
  Unpremul: 3,
});
export const CanvasKitWebGLBuffer = /* @__PURE__ */ unavailableClass(
  "@shopify/react-native-skia.CanvasKitWebGLBuffer",
  () => ({}),
);
export const CatmullRomCubicSampling = { B: 0, C: 0 };
export const ColorChannel = /* @__PURE__ */ Object.freeze({ R: 0, G: 1, B: 2, A: 3 });
export const ColorSpace = { SRGB: "", DisplayP3: "" };
export const ColorType = /* @__PURE__ */ Object.freeze({
  Unknown: 0,
  Alpha_8: 1,
  RGB_565: 2,
  ARGB_4444: 3,
  RGBA_8888: 4,
  RGB_888x: 5,
  BGRA_8888: 6,
  RGBA_1010102: 7,
  BGRA_1010102: 8,
  RGB_101010x: 9,
  BGR_101010x: 10,
  BGR_101010x_XR: 11,
  BGRA_10101010_XR: 12,
  RGBA_10x6: 13,
  Gray_8: 14,
  RGBA_F16Norm: 15,
  RGBA_F16: 16,
  RGB_F16F16F16x: 17,
  RGBA_F32: 18,
});
export const CubicSampling = { B: 0, C: 0 };
export const Extrapolate = /* @__PURE__ */ Object.freeze({
  IDENTITY: "identity",
  CLAMP: "clamp",
  EXTEND: "extend",
});
export const FontEdging = /* @__PURE__ */ Object.freeze({
  Alias: 0,
  AntiAlias: 1,
  SubpixelAntiAlias: 2,
});
export const FontHinting = /* @__PURE__ */ Object.freeze({
  None: 0,
  Slight: 1,
  Normal: 2,
  Full: 3,
});
export const FontStyle = { Normal: {}, Bold: {}, Italic: {}, BoldItalic: {} };
export const FontWeight = /* @__PURE__ */ Object.freeze({
  Invisible: 0,
  Thin: 100,
  ExtraLight: 200,
  Light: 300,
  Normal: 400,
  Medium: 500,
  SemiBold: 600,
  Bold: 700,
  ExtraBold: 800,
  Black: 900,
  ExtraBlack: 1000,
});
export const FontWidth = /* @__PURE__ */ Object.freeze({
  UltraCondensed: 1,
  ExtraCondensed: 2,
  Condensed: 3,
  SemiCondensed: 4,
  Normal: 5,
  SemiExpanded: 6,
  Expanded: 7,
  ExtraExpanded: 8,
  UltraExpanded: 9,
});
export const InputState = /* @__PURE__ */ Object.freeze({
  Down: 0,
  Up: 1,
  Move: 2,
  Right: 3,
  Left: 4,
});
export const JsiSkImage = /* @__PURE__ */ unavailableClass(
  "@shopify/react-native-skia.JsiSkImage",
  () => ({}),
);
export const LineBreakType = /* @__PURE__ */ Object.freeze({ SoftLineBreak: 0, HardtLineBreak: 1 });
export const MakeCubic = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.MakeCubic",
  () => ({ B: 0, C: 0 }),
);
export const MitchellCubicSampling = { B: 0, C: 0 };
export const ModifierKey = /* @__PURE__ */ Object.freeze({
  None: 0,
  Shift: 1,
  Control: 2,
  Option: 3,
  Command: 4,
  FirstPress: 5,
});
export const NodeType = /* @__PURE__ */ Object.freeze({
  Layer: "skLayer",
  Shader: "skShader",
  ImageShader: "skImageShader",
  ColorShader: "skColorShader",
  Turbulence: "skTurbulence",
  FractalNoise: "skFractalNoise",
  LinearGradient: "skLinearGradient",
  RadialGradient: "skRadialGradient",
  SweepGradient: "skSweepGradient",
  TwoPointConicalGradient: "skTwoPointConicalGradient",
  BlurMaskFilter: "skBlurMaskFilter",
  DiscretePathEffect: "skDiscretePathEffect",
  DashPathEffect: "skDashPathEffect",
  Path1DPathEffect: "skPath1DPathEffect",
  Path2DPathEffect: "skPath2DPathEffect",
  CornerPathEffect: "skCornerPathEffect",
  SumPathEffect: "skSumPathEffect",
  Line2DPathEffect: "skLine2DPathEffect",
  MatrixColorFilter: "skMatrixColorFilter",
  BlendColorFilter: "skBlendColorFilter",
  LinearToSRGBGammaColorFilter: "skLinearToSRGBGammaColorFilter",
  SRGBToLinearGammaColorFilter: "skSRGBToLinearGammaColorFilter",
  LumaColorFilter: "skLumaColorFilter",
  LerpColorFilter: "skLerpColorFilter",
  OffsetImageFilter: "skOffsetImageFilter",
  DisplacementMapImageFilter: "skDisplacementMapImageFilter",
  BlurImageFilter: "skBlurImageFilter",
  DropShadowImageFilter: "skDropShadowImageFilter",
  MorphologyImageFilter: "skMorphologyImageFilter",
  BlendImageFilter: "skBlendImageFilter",
  RuntimeShaderImageFilter: "skRuntimeShaderImageFilter",
  Blend: "skBlend",
  BackdropFilter: "skBackdropFilter",
  Box: "skBox",
  BoxShadow: "skBoxShadow",
  Group: "skGroup",
  Paint: "skPaint",
  Circle: "skCircle",
  Fill: "skFill",
  Image: "skImage",
  Points: "skPoints",
  Path: "skPath",
  Rect: "skRect",
  RRect: "skRRect",
  Oval: "skOval",
  Line: "skLine",
  Patch: "skPatch",
  Vertices: "skVertices",
  DiffRect: "skDiffRect",
  Text: "skText",
  TextPath: "skTextPath",
  TextBlob: "skTextBlob",
  Glyphs: "skGlyphs",
  Picture: "skPicture",
  ImageSVG: "skImageSVG",
  Atlas: "skAtlas",
  Paragraph: "skParagraph",
  Skottie: "skSkottie",
  ImageFilter: "skImageFilter",
});
export const Path1DEffectStyle = /* @__PURE__ */ Object.freeze({
  Translate: 0,
  Rotate: 1,
  Morph: 2,
});
export const PathVerb = /* @__PURE__ */ Object.freeze({
  Move: 0,
  Line: 1,
  Quad: 2,
  Conic: 3,
  Cubic: 4,
  Close: 5,
});
export const PlaceholderAlignment = /* @__PURE__ */ Object.freeze({
  Baseline: 0,
  AboveBaseline: 1,
  BelowBaseline: 2,
  Top: 3,
  Bottom: 4,
  Middle: 5,
});
export const ResizePolicy = /* @__PURE__ */ Object.freeze({
  None: 0,
  ScaleToFit: 1,
  DownscaleToFit: 2,
});
export const SaveLayerFlag = /* @__PURE__ */ Object.freeze({
  SaveLayerInitWithPrevious: 4,
  SaveLayerF16ColorType: 16,
});
export const SkiaPictureView = /* @__PURE__ */ unavailableComponent(
  "@shopify/react-native-skia.SkiaPictureView",
);
export const TextBaseline = /* @__PURE__ */ Object.freeze({ Alphabetic: 0, Ideographic: 1 });
export const TextDecoration = /* @__PURE__ */ Object.freeze({
  NoDecoration: 0,
  Underline: 1,
  Overline: 2,
  LineThrough: 4,
});
export const TextDecorationStyle = /* @__PURE__ */ Object.freeze({
  Solid: 0,
  Double: 1,
  Dotted: 2,
  Dashed: 3,
  Wavy: 4,
});
export const TextHeightBehavior = /* @__PURE__ */ Object.freeze({
  All: 0,
  DisableFirstAscent: 1,
  DisableLastDescent: 2,
  DisableAll: 3,
});
export const VerticalTextAlign = /* @__PURE__ */ Object.freeze({
  Top: 0,
  TopBaseline: 1,
  VisualTop: 2,
  VisualCenter: 3,
  VisualBottom: 4,
});
export const bounds = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.bounds",
  () => ({ setXYWH: () => undefined, x: 0, y: 0, width: 0, height: 0, dispose: () => undefined }),
);
export const canvas2Cartesian = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.canvas2Cartesian",
  () => ({ x: 0, y: 0 }),
);
export const canvas2Polar = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.canvas2Polar",
  () => ({ theta: 0, radius: 0 }),
);
export const cartesian2Canvas = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.cartesian2Canvas",
  () => ({ x: 0, y: 0 }),
);
export const cartesian2Polar = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.cartesian2Polar",
  () => ({ theta: 0, radius: 0 }),
);
export const convertToAffineMatrix = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.convertToAffineMatrix",
  () => [],
);
export const convertToColumnMajor = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.convertToColumnMajor",
  () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);
export const convertToColumnMajor3 = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.convertToColumnMajor3",
  () => [0, 0, 0, 0, 0, 0, 0, 0, 0],
);
export const createPicture = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.createPicture",
  () => ({
    makeShader: () => ({ dispose: null }),
    serialize: () => null,
    dispose: () => undefined,
  }),
);
export const deflate = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.deflate",
  () => ({ rect: { x: 0, y: 0, width: 0, height: 0 }, rx: 0, ry: 0 }),
);
export const drawAsImage = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.drawAsImage",
  () => Promise.resolve(null),
);
export const drawAsImageFromPicture = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.drawAsImageFromPicture",
  () => null,
);
export const drawAsPicture = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.drawAsPicture",
  () =>
    Promise.resolve({ makeShader: () => null, serialize: () => null, dispose: () => undefined }),
);
export const enumKey = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.enumKey",
  () => "",
);
export const fitRects = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.fitRects",
  () => ({ src: { x: 0, y: 0, width: 0, height: 0 }, dst: { x: 0, y: 0, width: 0, height: 0 } }),
);
export const fitbox = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.fitbox",
  () => [],
);
export const getPreferredHighBitDepthCanvasFormat = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.getPreferredHighBitDepthCanvasFormat",
  () => "",
);
export const getRect = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.getRect",
  () => ({ x: 0, y: 0, width: 0, height: 0 }),
);
export const inflate = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.inflate",
  () => ({ rect: { x: 0, y: 0, width: 0, height: 0 }, rx: 0, ry: 0 }),
);
export const interpolate = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.interpolate",
  () => 0,
);
export const interpolateColors = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.interpolateColors",
  () => [],
);
export const interpolatePaths = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.interpolatePaths",
  () => ({
    countPoints: () => 0,
    computeTightBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    contains: () => false,
    copy: () => ({
      countPoints: null,
      computeTightBounds: null,
      contains: null,
      copy: null,
      equals: null,
      getBounds: null,
      getFillType: null,
      getPoint: null,
      isEmpty: null,
    }),
    equals: () => false,
    getBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    getFillType: () => 0,
    getPoint: () => ({ x: 0, y: 0 }),
    isEmpty: () => false,
    isVolatile: () => false,
    getLastPt: () => ({ x: 0, y: 0 }),
    toSVGString: () => "",
    interpolate: () => null,
    isInterpolatable: () => false,
    toCmds: () => [],
    dispose: () => undefined,
  }),
);
export const interpolateVector = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.interpolateVector",
  () => ({ x: 0, y: 0 }),
);
export const invert4 = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.invert4",
  () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);
export const isCircleScalarDef = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isCircleScalarDef",
  () => false,
);
export const isColorFilter = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isColorFilter",
  () => false,
);
export const isCubicSampling = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isCubicSampling",
  () => false,
);
export const isEdge = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isEdge",
  () => false,
);
export const isImageFilter = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isImageFilter",
  () => false,
);
export const isMaskFilter = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isMaskFilter",
  () => false,
);
export const isMatrix = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isMatrix",
  () => false,
);
export const isNativeBufferAddr = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isNativeBufferAddr",
  () => false,
);
export const isNativeBufferNode = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isNativeBufferNode",
  () => false,
);
export const isNativeBufferWeb = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isNativeBufferWeb",
  () => false,
);
export const isPaint = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isPaint",
  () => false,
);
export const isPath = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isPath",
  () => false,
);
export const isPathDef = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isPathDef",
  () => false,
);
export const isPathEffect = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isPathEffect",
  () => false,
);
export const isRNModule = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isRNModule",
  () => false,
);
export const isRRect = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isRRect",
  () => false,
);
export const isRect = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isRect",
  () => false,
);
export const isShader = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.isShader",
  () => false,
);
export const loadData = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.loadData",
  () => Promise.resolve(null),
);
export const mapPoint3d = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.mapPoint3d",
  () => [0, 0, 0],
);
export const matrixVecMul4 = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.matrixVecMul4",
  () => [0, 0, 0, 0],
);
export const mixColors = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.mixColors",
  () => ({
    BYTES_PER_ELEMENT: 0,
    buffer: { byteLength: 0, slice: () => null },
    byteLength: 0,
    byteOffset: 0,
    copyWithin: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    every: () => false,
    fill: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    filter: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    find: () => 0,
    findIndex: () => 0,
    forEach: () => undefined,
    indexOf: () => 0,
    join: () => "",
    lastIndexOf: () => 0,
    length: 0,
    map: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    reduce: () => 0,
    reduceRight: () => 0,
    reverse: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    set: () => undefined,
    slice: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    some: () => false,
    sort: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    subarray: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    toLocaleString: () => "",
    toString: () => "",
    valueOf: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    entries: () => ({ next: null }),
  }),
);
export const mixVector = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.mixVector",
  () => ({ x: 0, y: 0 }),
);
export const notifyChange = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.notifyChange",
  () => undefined,
);
export const perspective = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.perspective",
  () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);
export const pivot = /* @__PURE__ */ unavailableFunction("@shopify/react-native-skia.pivot", () => [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
]);
export const polar2Cartesian = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.polar2Cartesian",
  () => ({ x: 0, y: 0 }),
);
export const processCircle = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processCircle",
  () => ({ c: { x: 0, y: 0 }, r: 0 }),
);
export const processColor = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processColor",
  () => ({
    BYTES_PER_ELEMENT: 0,
    buffer: { byteLength: 0, slice: () => null },
    byteLength: 0,
    byteOffset: 0,
    copyWithin: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    every: () => false,
    fill: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    filter: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    find: () => 0,
    findIndex: () => 0,
    forEach: () => undefined,
    indexOf: () => 0,
    join: () => "",
    lastIndexOf: () => 0,
    length: 0,
    map: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    reduce: () => 0,
    reduceRight: () => 0,
    reverse: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    set: () => undefined,
    slice: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    some: () => false,
    sort: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    subarray: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    toLocaleString: () => "",
    toString: () => "",
    valueOf: () => ({
      BYTES_PER_ELEMENT: 0,
      buffer: null,
      byteLength: 0,
      byteOffset: 0,
      copyWithin: null,
      every: null,
      fill: null,
      filter: null,
      find: null,
    }),
    entries: () => ({ next: null }),
  }),
);
export const processGradientProps = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processGradientProps",
  () => ({
    colors: [],
    positions: null,
    mode: 0,
    flags: 0,
    localMatrix: {
      concat: () => null,
      translate: () => null,
      scale: () => null,
      skew: () => null,
      rotate: () => null,
      postTranslate: () => null,
      postScale: () => null,
      postSkew: () => null,
      postRotate: () => null,
    },
  }),
);
export const processPath = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processPath",
  () => ({
    countPoints: () => 0,
    computeTightBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    contains: () => false,
    copy: () => ({
      countPoints: null,
      computeTightBounds: null,
      contains: null,
      copy: null,
      equals: null,
      getBounds: null,
      getFillType: null,
      getPoint: null,
      isEmpty: null,
    }),
    equals: () => false,
    getBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    getFillType: () => 0,
    getPoint: () => ({ x: 0, y: 0 }),
    isEmpty: () => false,
    isVolatile: () => false,
    getLastPt: () => ({ x: 0, y: 0 }),
    toSVGString: () => "",
    interpolate: () => null,
    isInterpolatable: () => false,
    toCmds: () => [],
    dispose: () => undefined,
  }),
);
export const processRRect = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processRRect",
  () => ({ rect: { x: 0, y: 0, width: 0, height: 0 }, rx: 0, ry: 0 }),
);
export const processRadius = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processRadius",
  () => ({ x: 0, y: 0 }),
);
export const processRect = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processRect",
  () => ({ x: 0, y: 0, width: 0, height: 0 }),
);
export const processTransform = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processTransform",
  () => ({
    rotate: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    scale: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    skew: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    translate: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    concat: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
  }),
);
export const processTransform2d = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processTransform2d",
  () => ({
    concat: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    translate: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    scale: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    skew: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    rotate: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    postTranslate: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    postScale: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    postSkew: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    postRotate: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    identity: () => ({
      concat: null,
      translate: null,
      scale: null,
      skew: null,
      rotate: null,
      postTranslate: null,
      postScale: null,
      postSkew: null,
      postRotate: null,
    }),
    get: () => [],
    dispose: () => undefined,
  }),
);
export const processTransform3d = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processTransform3d",
  () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);
export const processTransformProps = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processTransformProps",
  () => undefined,
);
export const processTransformProps2 = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processTransformProps2",
  () => null,
);
export const processUniforms = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.processUniforms",
  () => [],
);
export const rect2rect = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.rect2rect",
  () => [{ translateX: 0 }, { translateY: 0 }, { scaleX: 0 }, { scaleY: 0 }],
);
export const rotate = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.rotate",
  () => ({ x: 0, y: 0 }),
);
export const rotateX = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.rotateX",
  () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);
export const rotateY = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.rotateY",
  () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);
export const rotateZ = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.rotateZ",
  () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);
export const select = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.select",
  () => ({}),
);
export const setupCamera = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.setupCamera",
  () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);
export const toMatrix3 = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.toMatrix3",
  () => [],
);
export const transformOrigin = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.transformOrigin",
  () => [],
);
export const unwrapModule = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.unwrapModule",
  () => "",
);
export const useCollectionLoading = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.useCollectionLoading",
  () => null,
);
export const useColorBuffer = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.useColorBuffer",
  () => ({ value: [] }),
);
export const useImageAsTexture = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.useImageAsTexture",
  () => ({ value: null }),
);
export const usePathInterpolation = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.usePathInterpolation",
  () => ({ value: null }),
);
export const usePathValue = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.usePathValue",
  () => ({ value: null }),
);
export const usePictureAsTexture = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.usePictureAsTexture",
  () => ({ value: null }),
);
export const usePointBuffer = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.usePointBuffer",
  () => ({ value: [] }),
);
export const useRSXformBuffer = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.useRSXformBuffer",
  () => ({ value: [] }),
);
export const useRectBuffer = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.useRectBuffer",
  () => ({ value: [] }),
);
export const useTexture = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.useTexture",
  () => ({ value: null }),
);
export const useVectorInterpolation = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.useVectorInterpolation",
  () => ({ value: { x: 0, y: 0 } }),
);
export const useVideo = /* @__PURE__ */ unavailableHook(
  "@shopify/react-native-skia.useVideo",
  () => ({
    currentFrame: { value: null },
    currentTime: { value: 0 },
    duration: 0,
    framerate: 0,
    rotation: 0,
    size: { width: 0, height: 0 },
  }),
);
export const validateInterpolationOptions = /* @__PURE__ */ unavailableFunction(
  "@shopify/react-native-skia.validateInterpolationOptions",
  () => ({ extrapolateLeft: "", extrapolateRight: "" }),
);
