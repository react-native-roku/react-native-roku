import normalizeColor from "@react-native/normalize-colors";
import { RokuHostError } from "../scene/sceneGraph.types";

type Extrapolate = "extend" | "identity" | "clamp";
export interface InterpolationConfig<T extends number | string = number | string> {
  inputRange: readonly number[];
  outputRange: readonly T[];
  easing?: (input: number) => number;
  extrapolate?: Extrapolate;
  extrapolateLeft?: Extrapolate;
  extrapolateRight?: Extrapolate;
}

const invalid = (message: string): never => {
  throw new RokuHostError("C06_INTERPOLATE", message);
};
const linear = (value: number) => value;

function checkRanges(inputRange: readonly number[], outputRange: readonly unknown[]): void {
  if (inputRange.length < 2) invalid("inputRange must have at least 2 elements");
  if (outputRange.length < 2) invalid("outputRange must have at least 2 elements");
  if (inputRange.length !== outputRange.length)
    invalid(
      `inputRange (${inputRange.length}) and outputRange (${outputRange.length}) must have the same length`,
    );
  for (let i = 0; i < inputRange.length; i++)
    if (Number.isNaN(inputRange[i]) || (i > 0 && inputRange[i] < inputRange[i - 1]))
      invalid(`inputRange must be monotonically non-decreasing ${String(inputRange)}`);
  const infinite = (range: readonly unknown[]) => range[0] === -Infinity && range[1] === Infinity;
  if (
    (inputRange.length === 2 && infinite(inputRange)) ||
    (outputRange.length === 2 && infinite(outputRange))
  )
    invalid("A range cannot be ]-infinity;+infinity[");
}

function mapSegment(
  input: number,
  inputMin: number,
  inputMax: number,
  outputMin: number,
  outputMax: number,
  easing: (input: number) => number,
  left: Extrapolate,
  right: Extrapolate,
): number {
  let result = input;
  if (result < inputMin) {
    if (left === "identity") return result;
    if (left === "clamp") result = inputMin;
  }
  if (result > inputMax) {
    if (right === "identity") return result;
    if (right === "clamp") result = inputMax;
  }
  if (outputMin === outputMax) return outputMin;
  if (inputMin === inputMax) return input <= inputMin ? outputMin : outputMax;
  if (inputMin === -Infinity) result = -result;
  else if (inputMax === Infinity) result = result - inputMin;
  else result = (result - inputMin) / (inputMax - inputMin);
  result = easing(result);
  if (outputMin === -Infinity) return -result;
  if (outputMax === Infinity) return result + outputMin;
  return result * (outputMax - outputMin) + outputMin;
}

function numeric(
  config: InterpolationConfig,
  outputRange: readonly number[],
): (input: number) => number {
  const inputRange = config.inputRange,
    easing = config.easing ?? linear,
    left = config.extrapolateLeft ?? config.extrapolate ?? "extend",
    right = config.extrapolateRight ?? config.extrapolate ?? "extend";
  return (input) => {
    if (typeof input !== "number")
      return invalid("Cannot interpolate an input which is not a number");
    let range = 1;
    while (range < inputRange.length - 1 && inputRange[range] < input) range++;
    range--;
    return mapSegment(
      input,
      inputRange[range],
      inputRange[range + 1],
      outputRange[range],
      outputRange[range + 1],
      easing,
      left,
      right,
    );
  };
}

type Parsed =
  { color: true; parts: readonly number[] } | { color: false; parts: readonly (number | string)[] };
function parse(text: string): Parsed {
  const normalized = normalizeColor(text);
  if (typeof normalized === "number") {
    const rgba = normalized >>> 0;
    return {
      color: true,
      parts: [(rgba >>> 24) & 255, (rgba >>> 16) & 255, (rgba >>> 8) & 255, (rgba & 255) / 255],
    };
  }
  const parts: Array<number | string> = [],
    pattern = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
  let last = 0,
    match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.substring(last, match.index));
    parts.push(parseFloat(match[0]));
    last = match.index + match[0].length;
  }
  if (!parts.length) invalid("outputRange must contain a color or a value with numeric parts");
  if (last < text.length) parts.push(text.substring(last));
  return { color: false, parts };
}

function text(config: InterpolationConfig<string>): (input: number) => string {
  const outputs = config.outputRange.map(parse),
    first = outputs[0],
    color = first.color;
  for (const output of outputs) {
    if (output.color !== color)
      invalid(
        "All elements of outputRange should either be a color or a string with numeric parts",
      );
    if (output.parts.length !== first.parts.length)
      invalid("All elements of outputRange should have the same number of parts");
    output.parts.forEach((part, i) => {
      if (typeof part !== "number" && part !== first.parts[i])
        invalid("All elements of outputRange should have the same non-numeric parts");
    });
  }
  const columns = first.parts
    .map((_, i) => i)
    .filter((i) => typeof first.parts[i] === "number")
    .map((i) =>
      numeric(
        config,
        outputs.map((output) => output.parts[i] as number),
      ),
    );
  const values = new Array<number>(columns.length);
  if (!color) {
    const parts = first.parts;
    return (input) => {
      for (let i = 0; i < columns.length; i++) values[i] = columns[i](input);
      let result = "",
        next = 0;
      for (const part of parts) {
        if (typeof part !== "number") result += part;
        else {
          // Keep tiny results out of exponent form, which transforms cannot parse.
          const value = values[next++];
          result += Math.abs(value) < 1e-6 ? 0 : value;
        }
      }
      return result;
    };
  }
  return (input) => {
    for (let i = 0; i < columns.length; i++) values[i] = columns[i](input);
    // Channels are whole numbers; opacity keeps three decimals.
    return `rgba(${Math.round(values[0])}, ${Math.round(values[1])}, ${Math.round(values[2])}, ${Math.round(values[3] * 1000) / 1000})`;
  };
}

/** Maps a number onto numeric, unit (`'0deg'`) or color output ranges the way
 * React Native's `Animated.Value.interpolate` does. */
export function createInterpolation(
  config: InterpolationConfig,
): (input: number) => number | string {
  checkRanges(config.inputRange, config.outputRange);
  if (typeof config.outputRange[0] === "string") return text(config as InterpolationConfig<string>);
  if (config.outputRange.some((item) => typeof item !== "number"))
    invalid("outputRange must be all numbers or all strings");
  return numeric(config, config.outputRange as readonly number[]);
}
