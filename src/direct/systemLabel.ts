import { fitSystemLabels, type SystemLabelPaint } from "../react-native/root/systemLabel";
import type { SceneValue } from "../scene/sceneGraph.types";
import type { Element } from "./node";

type Fields = Record<string, SceneValue>;
const fitKeys = [
  "width",
  "height",
  "lineSpacing",
  "scale",
  "clippingRect",
  "scaleRotateCenter",
  "translation",
] as const;
export interface SystemFit {
  input: Fields;
  paint: SystemLabelPaint;
  started: boolean;
  corrections?: Fields;
}

function equal(a: SceneValue | undefined, b: SceneValue | undefined) {
  return (
    a === b ||
    (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]))
  );
}

/** A late fit changes only paint. Placement and Yoga retain the design box. */
export function prepareSystemFit(node: Element, fields: Fields) {
  const font = fields.font;
  const text = fields.text;
  const lineHeight = node.measured?.lineHeight;
  if (
    typeof font !== "string" ||
    !node.scene.options.text.measureSystemLabels ||
    typeof text !== "string" ||
    !text ||
    !lineHeight ||
    fields.visible === false
  ) {
    node.systemFit = undefined;
    return;
  }
  if (fields.numLines === 1) fields.wrap = false;
  const previous = node.systemFit;
  if (
    previous &&
    previous.paint.font === font &&
    previous.paint.text === text &&
    previous.paint.lineHeight === lineHeight &&
    fitKeys.every((k) => equal(fields[k], previous.input[k]))
  ) {
    if (previous.corrections) Object.assign(fields, previous.corrections);
    return;
  }
  const input: Fields = {};
  for (const key of fitKeys) if (key in fields) input[key] = fields[key];
  node.systemFit = {
    input,
    paint: { fields: Object.assign({}, input), font, text, lineHeight },
    started: false,
  };
}

export function startSystemFit(node: Element, fit: SystemFit) {
  if (fit.started) return;
  fit.started = true;
  const ref = node.ref!;
  void fitSystemLabels([fit.paint], node.scene.options.text.measureSystemLabels!)
    .then(() => {
      if (!node.attached || node.ref !== ref || node.systemFit !== fit) return;
      const corrections: Fields = {};
      for (const key of fitKeys) {
        const next = fit.paint.fields[key];
        if (!equal(next, fit.input[key])) corrections[key] = next;
      }
      const keys = Object.keys(corrections);
      if (!keys.length) return;
      node.scene.port.batch(() => {
        for (const key of keys) {
          node.scene.port.set(ref, key, corrections[key]);
          node.applied[key] = corrections[key];
        }
      });
      fit.corrections = corrections;
    })
    .catch((error) => {
      if (node.attached && node.systemFit === fit)
        node.scene.options.onError?.(error, "recoverable");
    });
}
