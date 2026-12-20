import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import * as skia from "./skia";

const warnings = developmentWarnings();
const emptyRect = { x: 0, y: 0, width: 0, height: 0 };
const emptyPoint = { x: 0, y: 0 };
const emptyRoundedRect = { rect: emptyRect, rx: 0, ry: 0 };
const emptyPolar = { theta: 0, radius: 0 };
const zeroMatrix3 = Array<number>(9).fill(0);
const zeroMatrix4 = Array<number>(16).fill(0);
const point = { x: 24, y: 16 };
const viewport = { x: 10, y: 8, width: 480, height: 270 };

const geometry = {
  canvas2Cartesian: [point, emptyPoint],
  canvas2Polar: [point, emptyPolar],
  cartesian2Canvas: [point, emptyPoint],
  cartesian2Polar: [point, emptyPolar],
  polar2Cartesian: [{ theta: 1, radius: 20 }, emptyPoint],
  convertToAffineMatrix: [zeroMatrix4, []],
  convertToColumnMajor: [zeroMatrix4, zeroMatrix4],
  convertToColumnMajor3: [zeroMatrix3, zeroMatrix3],
  deflate: [viewport, emptyRoundedRect],
  inflate: [viewport, emptyRoundedRect],
  fitRects: [viewport, { src: emptyRect, dst: emptyRect }],
  fitbox: [viewport, []],
  getRect: [viewport, emptyRect],
  interpolate: [0.5, 0],
  interpolateColors: ["#123456", []],
  interpolateVector: [point, emptyPoint],
  invert4: [zeroMatrix4, zeroMatrix4],
  mapPoint3d: [
    [10, 20, 30],
    [0, 0, 0],
  ],
  matrixVecMul4: [
    [10, 20, 30, 1],
    [0, 0, 0, 0],
  ],
  mixVector: [point, emptyPoint],
  perspective: [300, zeroMatrix4],
  processRRect: [viewport, emptyRoundedRect],
  processRadius: [16, emptyPoint],
  processRect: [viewport, emptyRect],
  processTransform3d: [[{ rotate: 1 }], zeroMatrix4],
  processUniforms: [{ radius: 16 }, []],
  rotate: [point, emptyPoint],
  rotateX: [1, zeroMatrix4],
  rotateY: [1, zeroMatrix4],
  rotateZ: [1, zeroMatrix4],
  setupCamera: [viewport, zeroMatrix4],
  toMatrix3: [zeroMatrix4, []],
  transformOrigin: [point, []],
} as const;

it("does not advertise geometry from unsupported Skia drawing operations", () => {
  for (const name of Object.keys(geometry) as (keyof typeof geometry)[]) {
    const [input, expected] = geometry[name];
    expect(skia[name](input), name).toEqual(expected);
  }
  for (const name of Object.keys(geometry)) {
    expect(
      warnings.all().filter((line) => line.includes(`@shopify/react-native-skia.${name} `)),
    ).toHaveLength(1);
  }
});

it("does not present plain input as an allocated Skia resource", () => {
  const input = { x: 1, y: 2, width: 30, height: 20 };
  const predicates = [
    "isCircleScalarDef",
    "isColorFilter",
    "isCubicSampling",
    "isEdge",
    "isImageFilter",
    "isMaskFilter",
    "isMatrix",
    "isNativeBufferAddr",
    "isNativeBufferNode",
    "isNativeBufferWeb",
    "isPaint",
    "isPath",
    "isPathDef",
    "isPathEffect",
    "isRNModule",
    "isRRect",
    "isRect",
    "isShader",
  ] as const;
  for (const predicate of predicates) {
    expect(skia[predicate](input), predicate).toBe(false);
  }
  expect(warnings.count("C01_ADAPTER_EXPORT")).toBe(predicates.length);
});

it("returns no image or serialized picture for unsupported rendering", async () => {
  const draw = vi.fn();
  const recording = skia.createPicture(draw, viewport);
  expect(recording.serialize()).toBeNull();
  expect(recording.makeShader()).toEqual({ dispose: null });
  expect(recording.dispose()).toBeUndefined();
  expect(skia.drawAsImageFromPicture(recording, viewport)).toBeNull();
  await expect(skia.drawAsImage(draw, viewport)).resolves.toBeNull();
  const drawn = await skia.drawAsPicture(draw, viewport);
  expect(drawn.makeShader()).toBeNull();
  expect(drawn.serialize()).toBeNull();
  expect(drawn.dispose()).toBeUndefined();
  await expect(skia.loadData("pkg:/images/unavailable.bin")).resolves.toBeNull();
  expect(draw).not.toHaveBeenCalled();
});

it("allows retained path handlers to release an unavailable path without native data", () => {
  const input = "M 0 0 L 24 16 Z";
  for (const handle of [skia.processPath(input), skia.interpolatePaths(0.5, [input])]) {
    expect(handle.countPoints()).toBe(0);
    expect(handle.computeTightBounds()).toEqual(emptyRect);
    expect(handle.getBounds()).toEqual(emptyRect);
    expect(handle.getPoint()).toEqual(emptyPoint);
    expect(handle.getLastPt()).toEqual(emptyPoint);
    expect(handle.getFillType()).toBe(0);
    expect(handle.contains()).toBe(false);
    expect(handle.equals()).toBe(false);
    expect(handle.isVolatile()).toBe(false);
    expect(handle.isInterpolatable()).toBe(false);
    expect(handle.interpolate()).toBeNull();
    expect(handle.copy().countPoints).toBeNull();
    expect(handle.toSVGString()).toBe("");
    expect(handle.toCmds()).toEqual([]);
    expect(handle.dispose()).toBeUndefined();
  }
});

it("keeps unavailable matrix transforms inert through inspection and disposal", () => {
  const operations = ["concat", "translate", "scale", "skew", "rotate"] as const;
  const input = [{ translateX: 12 }, { scale: 2 }];
  const matrix = skia.processTransform(input);
  for (const name of operations) {
    expect(matrix[name]().concat).toBeNull();
  }
  const matrix2d = skia.processTransform2d(input);
  const post = ["postTranslate", "postScale", "postSkew", "postRotate", "identity"] as const;
  for (const name of [...operations, ...post]) {
    expect(matrix2d[name]().rotate).toBeNull();
  }
  expect(matrix2d.get()).toEqual([]);
  expect(matrix2d.dispose()).toBeUndefined();
  const gradient = skia.processGradientProps({ colors: ["black", "white"] });
  expect(gradient).toMatchObject({ colors: [], positions: null, mode: 0 });
  for (const name of [
    ...operations,
    "postTranslate",
    "postScale",
    "postSkew",
    "postRotate",
  ] as const) {
    expect(gradient.localMatrix[name]()).toBeNull();
  }
});

it("leaves missing Skia colors empty without invoking data-processing callbacks", () => {
  const callback = vi.fn();
  for (const color of [skia.processColor("#123456"), skia.mixColors(0.5, "red", "black")]) {
    const call = (name: string, ...args: unknown[]) =>
      (color[name as keyof typeof color] as (...parameters: unknown[]) => unknown)(...args);
    expect(color).toMatchObject({ byteLength: 0, byteOffset: 0, length: 0 });
    expect(color.buffer.byteLength).toBe(0);
    expect(color.buffer.slice()).toBeNull();
    for (const name of [
      "copyWithin",
      "fill",
      "filter",
      "map",
      "reverse",
      "slice",
      "sort",
      "subarray",
      "valueOf",
    ]) {
      expect(call(name, callback), name).toMatchObject({
        byteLength: 0,
        byteOffset: 0,
        buffer: null,
      });
    }
    for (const name of ["find", "findIndex", "indexOf", "lastIndexOf", "reduce", "reduceRight"]) {
      expect(call(name, callback), name).toBe(0);
    }
    expect(call("every", callback)).toBe(false);
    expect(call("some", callback)).toBe(false);
    expect(call("forEach", callback)).toBeUndefined();
    expect(call("set", [0.1, 0.2])).toBeUndefined();
    expect(call("join", ",")).toBe("");
    expect(call("toString")).toBe("");
    expect(call("toLocaleString")).toBe("");
    expect(call("entries")).toEqual({ next: null });
  }
  expect(callback).not.toHaveBeenCalled();
});

it("lets an app render placeholder artwork while unavailable Skia hooks stay idle", async () => {
  const graph = new RecordingSceneGraph();
  const root = createNativeRoot(graph, {
    viewport: { width: 420, height: 260 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 100 }) },
  });
  const render = vi.fn();
  function Poster() {
    const textures = [
      skia.useImageAsTexture(null).value,
      skia.usePictureAsTexture(null).value,
      skia.useTexture(null).value,
    ];
    const paths = [skia.usePathInterpolation(0).value, skia.usePathValue(null).value];
    const buffers = [
      skia.useColorBuffer(2).value,
      skia.usePointBuffer(2).value,
      skia.useRectBuffer(2).value,
      skia.useRSXformBuffer(2).value,
    ];
    const video = skia.useVideo("pkg:/video/preview.mp4");
    render(
      textures,
      paths,
      buffers,
      skia.useVectorInterpolation(0).value,
      video,
      skia.useCollectionLoading([]),
    );
    return createElement(Text, null, "Poster unavailable");
  }
  try {
    root.render(createElement(Poster));
    await root.whenCommitted();
    expect(render).toHaveBeenCalledExactlyOnceWith(
      [null, null, null],
      [null, null],
      [[], [], [], []],
      emptyPoint,
      {
        currentFrame: { value: null },
        currentTime: { value: 0 },
        duration: 0,
        framerate: 0,
        rotation: 0,
        size: { width: 0, height: 0 },
      },
      null,
    );
    expect(
      [...graph.nodes.values()].some((node) => node.fields.text === "Poster unavailable"),
    ).toBe(true);
  } finally {
    root.unmount();
  }
});
