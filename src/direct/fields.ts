import { textureDecodeSize, warnTextureReduction } from "../graphics/textureBounds";
import { prepareBitmap, retireBitmap, prepareSystemFit } from "./slots";
import type { DirectFonts } from "./fonts";
import { warnOnce } from "../host/degrade";
import { inlineTextRuns, measureInlineText } from "../layout/inlineText";
import { labelText, nativeNodeFields } from "../layout/nativeNodeFields";
import { layoutText, type TextMetricProvider } from "../layout/textLayout";
import type { SceneValue } from "../scene/sceneGraph.types";
import type { LayoutRect } from "../layout/flexLayout";
import { resolveReferences } from "../renderer/sceneElements";
import { type Element, type FieldChange, emptyStyle } from "./node";

export function measureLabel(node: Element, fonts: TextMetricProvider, width?: number) {
  const props = node.props.layout;
  const metrics = fonts.metrics(node.style);
  const inline = props?.inlineRaster ? node.rasterContent() : undefined;
  const value = layoutText(
    inline?.text ?? textOf(node),
    inline ? (node.fallbackStyle ?? node.style) : node.style,
    metrics,
    width,
    props?.numberOfLines,
    props?.ellipsizeMode,
  );
  node.measured = { width, lineHeight: metrics.lineHeight, layout: value };
  return inline
    ? measureInlineText(inline.runs, fonts, width, props?.numberOfLines ?? 0, true)
    : value;
}

function textOf(node: Element): string {
  if (node.nativeType !== node.type && node.children.some((child) => child.kind === "element"))
    return inlineTextRuns(node)
      .map((run) => run.text)
      .join("");
  return labelText(node);
}

export function setStyle(node: Element) {
  const style = node.props.layout?.style ?? emptyStyle;
  if (node.labelView && node.type !== node.nativeType) {
    if (
      !node.props.layout?.textRaster ||
      !node.scene.options.textRaster ||
      !node.scene.port.createBitmapLabel
    )
      warnOnce(
        "direct-plain-label",
        "C04_TEXT_FALLBACK",
        "Showing bitmap or styled text in a plain Label.",
      );
    node.fallbackStyle = Object.assign({}, style, { letterSpacing: 0 });
    node.style = node.props.layout?.textRaster ? style : node.fallbackStyle;
  } else node.style = style;
}

export function paintRect(node: Element, owner: LayoutRect): LayoutRect {
  const props = node.props.layout;
  if (props?.vectorRect) return props.vectorRect;
  const edge = props?.decoration;
  const horizontal = edge === "Top" || edge === "Bottom";
  const vertical = edge === "Left" || edge === "Right";
  const thickness = Math.min(props?.thickness ?? 0, horizontal ? owner.height : owner.width);
  const border = edge === "surface" ? (props?.border ?? 0) : 0;
  return {
    x: edge === "Right" ? owner.width - thickness : border,
    y: edge === "Bottom" ? owner.height - thickness : border,
    width: vertical ? thickness : Math.max(0, owner.width - 2 * border),
    height: horizontal ? thickness : Math.max(0, owner.height - 2 * border),
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => sameValue(v, b[i]))
    );
  if (("id" in a && "type" in a) || ("id" in b && "type" in b)) return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((k) => Object.hasOwn(right, k) && sameValue(left[k], right[k]))
  );
}

export function fieldsFor(node: Element, fonts: DirectFonts): FieldChange[] {
  const rect = node.rect!;
  if (node.labelView && node.measured?.width !== rect.width) measureLabel(node, fonts, rect.width);
  const geometry = nativeNodeFields(
    node.labelView ?? node,
    node.fallbackStyle ?? node.style,
    rect,
    fonts,
    node.measured,
  ) as Record<string, SceneValue>;
  if (node.labelView) {
    const font = fonts.labelFont(node);
    if (font || node.wantedFont) geometry.font = font ?? null;
  }
  if (node.hidden || node.props.fields?.visible === false) geometry.visible = false;
  const props = node.props.layout;
  if (node.placementID && node.placementID !== props?.id) geometry.id = node.placementID;
  const focusable = node.props.fields?.focusable ?? props?.focusable;
  if (typeof focusable === "boolean") geometry.focusable = focusable;
  if (node.nativeType === "poster" && props?.limitImageDecode) {
    if (rect.width <= 0 || rect.height <= 0) geometry.uri = "";
    else {
      const { viewport, graphics } = node.scene.options;
      const bounds = graphics?.textureBounds ?? viewport;
      const target = textureDecodeSize(rect, viewport, bounds);
      if (graphics?.textureBounds && (target.width < rect.width || target.height < rect.height))
        warnTextureReduction(bounds);
      geometry.loadWidth = target.width;
      geometry.loadHeight = target.height;
    }
  }
  node.baseTranslation = geometry.translation;
  const scroll = props?.scrollTranslation;
  if (scroll && (scroll[0] || scroll[1])) {
    const offset = geometry.translation as number[];
    geometry.translation = [
      offset[0] + (Math.fround(rect.x + Math.fround(scroll[0])) - rect.x),
      offset[1] + (Math.fround(rect.y + Math.fround(scroll[1])) - rect.y),
    ];
  }
  if (node.labelView && (node.systemFit || typeof geometry.font === "string"))
    prepareSystemFit(node, geometry);
  if (props?.textRaster) prepareBitmap(node, geometry);
  else if (node.bitmap) retireBitmap(node);
  const changes: FieldChange[] = [];
  const authored = node.props.fields;
  for (let pass = 0; pass < 2; pass++) {
    const source = pass === 0 ? geometry : authored;
    for (const key in source) {
      if (pass === 1) {
        if (key in geometry) continue;
        if (
          node.nativeType === "label" &&
          node.type !== "label" &&
          ["uri", "loadDisplayMode", "loadWidth", "loadHeight"].includes(key)
        )
          continue;
        if (node.type === "maskGroup" && key.startsWith("mask")) continue;
      }
      const value = source[key],
        before = node.applied[key];
      if (Object.is(before, value)) continue;
      let snapshot = value;
      if (value && typeof value === "object") {
        // Layout owns its numeric geometry vectors, while authored values
        // and resource references need a detached snapshot for mutable props.
        if (
          pass !== 0 ||
          !(
            key === "translation" ||
            key === "scale" ||
            key === "scaleRotateCenter" ||
            key === "clippingRect"
          )
        )
          snapshot = resolveReferences(value) as SceneValue;
        if (before && typeof before === "object" && sameValue(before, snapshot)) continue;
      }
      changes.push({ key, value: snapshot, remove: false });
    }
  }
  for (const key in node.applied)
    if (!(key in geometry) && !(authored && key in authored))
      changes.push({ key, value: null, remove: true });
  // The shadow port retains the foreground fields as they are issued. Establish
  // the sibling before writing the foreground font, transform or label geometry.
  if (authored?.rnrTextShadow) {
    const shadow = changes.findIndex((change) => change.key === "rnrTextShadow");
    if (shadow > 0) changes.unshift(changes.splice(shadow, 1)[0]);
  }
  return changes;
}

export function syncEvents(node: Element) {
  const events = node.props.events;
  if (node.subscriptions)
    for (const [key, unsubscribe] of node.subscriptions) {
      if (!events?.[key]) {
        unsubscribe();
        node.subscriptions.delete(key);
      }
    }
  for (const key in events) {
    if (
      node.nativeType === "label" &&
      node.type !== "label" &&
      key === "loadStatus" &&
      !node.scene.port.createBitmapLabel
    )
      continue;
    const subscriptions = (node.subscriptions ??= new Map());
    if (!subscriptions.has(key)) {
      const ref = node.ref!;
      subscriptions.set(
        key,
        node.scene.port.subscribe(ref, key, (value) => {
          if (node.ref === ref) node.props.events?.[key]?.(value);
        }),
      );
    }
  }
  node.lastEvents = events;
}
