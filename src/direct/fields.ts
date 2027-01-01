import { snapDisplayTextOrigin } from "../react-native/root/displayGeometry";
import { InlineLines } from "./inlineLines";
import { layoutInlineParagraph } from "../layout/inlineParagraph";
import { scaleTextPaint, type DisplayText } from "../react-native/root/displayText";
import { textureDecodeSize, warnTextureReduction } from "../graphics/textureBounds";
import { prepareBitmap, retireBitmap, prepareSystemFit } from "./slots";
import type { DirectFonts, SharedFont } from "./fonts";
import { warnOnce } from "../host/degrade";
import { inlineTextRuns, measureInlineText } from "../layout/inlineText";
import {
  isMaterialSymbol,
  labelText,
  nativeNodeFields,
  sharesCenteredSymbolRow,
} from "../layout/nativeNodeFields";
import { layoutText, type TextMetricProvider } from "../layout/textLayout";
import type { SceneValue } from "../scene/sceneGraph.types";
import { PaintResources } from "./compactPaint";
import { surfaceFields } from "./surfaces";
import { paintedTextParent, setScaledLabelClip, snapScaledLabelClip } from "./displayTextDensity";
import { resolveReferences, sceneReferences } from "../renderer/sceneElements";
import { type Element, type FieldChange, emptyStyle, nodeForHandle, rasterContent } from "./node";

export function measureLabel(
  node: Element,
  fonts: TextMetricProvider,
  width?: number,
  intrinsic = true,
) {
  const props = node.props.layout;
  if (node.richText) {
    const runs = rasterContent(node).runs;
    const maxLines = props?.numberOfLines ?? 0;
    return node.type === "inlineText"
      ? layoutInlineParagraph(runs, fonts, width, maxLines)
      : measureInlineText(runs, fonts, width, maxLines);
  }
  const metrics = fonts.metrics(node.style);
  const inline = props?.inlineRaster ? rasterContent(node) : undefined;
  const value = layoutText(
    inline?.text ?? textOf(node),
    inline ? (node.fallbackStyle ?? node.style) : node.style,
    metrics,
    width,
    props?.numberOfLines,
    props?.ellipsizeMode,
  );
  node.measured = { width, lineHeight: metrics.lineHeight, layout: value };
  if (intrinsic) node.layoutTextWidth = width;
  if (inline) return measureInlineText(inline.runs, fonts, width, props?.numberOfLines ?? 0, true);
  const source = node.scene.options.text;
  const display = "density" in fonts ? (fonts as DisplayText) : undefined;
  const density = display?.density ?? node.scene.options.uiResolution?.scale ?? source.displayScale;
  if (
    intrinsic &&
    density &&
    density <= 1 &&
    node.type === "label" &&
    source.fontAsset &&
    value.width &&
    !source.usesSystemFont?.()
  ) {
    // Allow for the native Label edge after rounding and honor Yoga's limit.
    const limit = width ?? Infinity;
    let naturalWidth = value.width + 1 / density;
    if (naturalWidth < limit) {
      const physicalMetrics = display
        ? node.scene.fonts.metrics(
            Object.assign({}, node.style, { fontSize: display.fontSize(node.style) }),
          )
        : metrics;
      if (physicalMetrics.labelWidth)
        for (const line of value.lines)
          naturalWidth = Math.max(naturalWidth, physicalMetrics.labelWidth(line, true) / density);
    }
    return { width: Math.min(limit, naturalWidth), height: value.height };
  }
  return value;
}

function textOf(node: Element): string {
  if (node.nativeType !== node.type && node.children.some((child) => child.kind === "element"))
    return inlineTextRuns(node)
      .map((run) => run.text)
      .join("");
  return labelText(node);
}

export function setStyle(node: Element) {
  const layout = node.props.layout;
  let style = layout?.style ?? emptyStyle;
  const overrides = node.overrides;
  if (overrides) {
    style = overrides.values.layoutStyle(overrides.id, style);
    const presentation = overrides.values.presentation(overrides.id, layout ?? {});
    overrides.layout = presentation && layout ? Object.assign({}, layout, presentation) : layout;
  }
  if (!node.richText && node.labelView && node.type !== node.nativeType) {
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

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const length = a.length;
    for (let index = 0; index < length; index++) {
      if (!(index in a)) continue;
      const previous: unknown = a[index];
      const next: unknown = b[index];
      if (!Object.is(previous, next) && !sameValue(previous, next)) return false;
    }
    return true;
  }
  if (("id" in a && "type" in a) || ("id" in b && "type" in b)) return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(right, key)) return false;
    const previous = left[key];
    const next = right[key];
    if (!Object.is(previous, next) && !sameValue(previous, next)) return false;
  }
  return true;
}

function fitScaledLabel(
  node: Element,
  fonts: DirectFonts,
  geometry: Record<string, SceneValue>,
  density: number,
  wrapWidth: number,
  measured: Element["measured"],
): { fallback: SharedFont; fallbackText: string } | undefined {
  const fallback = node.wantedFont;
  const value = node.props.layout?.scalarText;
  if (
    fallback &&
    typeof value === "string" &&
    typeof geometry.text === "string" &&
    (geometry.text.endsWith("…") ||
      (geometry.text === value &&
        measured &&
        // The intrinsic rounding can add at most a pixel per glyph.
        (wrapWidth - measured.layout.width) * density < value.length)) &&
    (!node.style.textTransform || node.style.textTransform === "none") &&
    !value.includes("\n") &&
    !value.includes("\r")
  ) {
    const physicalWidth = wrapWidth * density;
    const choice = fonts.fitDrawingLabel(node, value, wrapWidth, physicalWidth);
    if (choice) {
      // Roku can otherwise wrap a whole trailing word out of a single
      // native line. Have a fitting line ready before either Font write.
      const fallbackText = layoutText(
        value,
        node.style,
        choice.fallbackMetrics,
        physicalWidth,
        1,
      ).text;
      if (choice.font) {
        geometry.text = value;
        geometry.font = choice.font.ref ?? null;
        return { fallback, fallbackText };
      }
      geometry.text = fallbackText;
    }
  }
  return undefined;
}

export function fieldsFor(node: Element, fonts: DirectFonts): FieldChange[] {
  const rect = node.rect!;
  const display = node.displayTextPath ? node.scene.displayForText(node) : node.scene.display;
  const text = display ?? node.scene.text;
  const scaledLabel =
    display &&
    node.type === "label" &&
    !!node.displayTextPath &&
    display.density !== (node.scene.display?.density ?? 1);
  let wrapWidth = rect.width;
  let measured = node.measured;
  if (node.nativeType === "label") {
    if (scaledLabel && node.style.overflow === "hidden") {
      wrapWidth = node.layout?.logicalRect?.width ?? rect.width;
    } else if (display && node.type === "label" && node.props.layout?.numberOfLines !== 1) {
      const authored = node.style.width;
      const preferred =
        node.layout?.fixedSize &&
        typeof authored === "number" &&
        node.style.minWidth == null &&
        node.style.maxWidth == null
          ? authored
          : node.layoutTextWidth;
      // The same Yoga edge can round outward for paint. The line still
      // belongs to the logical width Yoga offered the text measure.
      const pixel = 1 / (node.scene.display?.density ?? 1);
      if (
        preferred !== undefined &&
        preferred > 0 &&
        preferred > rect.width - pixel &&
        preferred < rect.width + pixel
      )
        wrapWidth = preferred;
    }
    if (measured?.width !== wrapWidth) {
      measureLabel(node, text, wrapWidth, false);
      measured = node.measured;
    }
    if (measured && wrapWidth !== rect.width)
      measured = { width: rect.width, lineHeight: measured.lineHeight, layout: measured.layout };
  }
  const mixedDisplay = node.richText ? display : undefined;
  let geometry = nativeNodeFields(
    node.labelView ?? node,
    node.fallbackStyle ?? node.style,
    rect,
    node.richText ? node.scene.inlineMetrics(mixedDisplay) : text,
    measured,
  ) as Record<string, SceneValue>;
  let fitted: { fallback: SharedFont; fallbackText: string } | undefined;
  if (node.nativeType === "label") {
    const font = fonts.labelFont(
      node,
      display
        ? Object.assign({}, node.style, { fontSize: display.fontSize(node.style) })
        : node.style,
    );
    if (font || node.wantedFont) geometry.font = font ?? null;
    if (
      scaledLabel &&
      display.density > 1 &&
      node.props.layout?.numberOfLines === 1 &&
      !node.props.layout.ellipsizeMode &&
      !node.earlyFields?.has("text") &&
      !node.earlyFields?.has("font")
    ) {
      fitted = fitScaledLabel(node, fonts, geometry, display.density, wrapWidth, measured);
    }
  }
  if (node.hidden || node.props.fields?.visible === false) geometry.visible = false;
  let wrapperX = 0;
  let wrapperY = 0;
  let wraps = false;
  for (let wrapper = node.parent; wrapper?.layoutOnly; wrapper = wrapper.parent) {
    if (wrapper.rect) {
      wraps = true;
      wrapperX += wrapper.rect.x;
      wrapperY += wrapper.rect.y;
      if (wrapper.props.layout?.layoutOnlyRoundedClip && !geometry.clippingRect) {
        // The mask and its paint carry the omitted Group's clip in local space.
        geometry.clippingRect = [0 - rect.x, 0 - rect.y, wrapper.rect.width, wrapper.rect.height];
      }
    }
    // Keep the physical MaskGroup active while its bitmap decodes.
    const maskReady = wrapper.props.layout?.maskReadiness;
    if (maskReady !== undefined) geometry.visible = maskReady && geometry.visible !== false;
    if (wrapper.hidden) geometry.visible = false;
  }
  const props = node.props.layout;
  let surfaceInset = 0;
  if (props?.roundedSurfaceRect) {
    const border = props.border ?? 0;
    const density = node.scene.display?.density;
    surfaceInset = density ? Math.round(border * density) / density : border;
    const width = Math.max(0, rect.width - 2 * surfaceInset);
    const height = Math.max(0, rect.height - 2 * surfaceInset);
    geometry.width = width;
    geometry.height = height;
    if (width <= 0 || height <= 0) geometry.visible = false;
  }
  if (node.placementID && node.placementID !== props?.id) geometry.id = node.placementID;
  const focusable = node.props.fields?.focusable ?? props?.focusable;
  if (typeof focusable === "boolean")
    geometry.focusable = focusable && !node.modalBlocked && !node.covered && !node.hidden;
  const resolution = node.scene.options.uiResolution;
  const mode = node.props.fields?.loadDisplayMode;
  const sizedImage =
    resolution && (mode === "scaleToFill" || mode === "scaleToFit" || mode === "scaleToZoom");
  if (node.nativeType === "poster" && (props?.limitImageDecode || sizedImage)) {
    if (rect.width <= 0 || rect.height <= 0) geometry.uri = "";
    else {
      const { viewport, graphics } = node.scene.options;
      const bounds = graphics?.textureBounds ?? resolution ?? viewport;
      if (resolution) {
        geometry.loadWidth = Math.max(
          1,
          Math.min(2048, bounds.width, resolution.width, Math.round(rect.width * resolution.scale)),
        );
        geometry.loadHeight = Math.max(
          1,
          Math.min(
            2048,
            bounds.height,
            resolution.height,
            Math.round(rect.height * resolution.scale),
          ),
        );
      } else {
        const target = textureDecodeSize(rect, viewport, bounds);
        if (graphics?.textureBounds && (target.width < rect.width || target.height < rect.height))
          warnTextureReduction(bounds);
        geometry.loadWidth = target.width;
        geometry.loadHeight = target.height;
      }
    }
  }
  node.baseTranslation = geometry.translation as readonly number[] | undefined;
  const scroll = props?.scrollTranslation;
  if (!node.scrollByYoga && scroll && (scroll[0] || scroll[1])) {
    const offset = geometry.translation as number[];
    geometry.translation = [
      offset[0] + (Math.fround(rect.x + Math.fround(scroll[0])) - rect.x),
      offset[1] + (Math.fround(rect.y + Math.fround(scroll[1])) - rect.y),
    ];
  }
  const textDisplay = node.nativeType === "multiStyleLabel" ? mixedDisplay : display;
  if ((node.nativeType === "label" || node.nativeType === "multiStyleLabel") && textDisplay) {
    // Focus, accessibility and window measurements use the authored transform.
    // The native Label alone paints its physical font in reciprocal units.
    node.logicalTextFields = geometry;
    geometry = Object.assign({}, geometry);
    const scaledClip = !!scaledLabel && Array.isArray(geometry.clippingRect);
    if (scaledClip || node.hasScaledLabelClip) setScaledLabelClip(node, scaledClip);
    const paintRect = scaledClip ? (snapScaledLabelClip(node, geometry) ?? rect) : rect;
    scaleTextPaint(geometry, textDisplay.density);
    if (wrapWidth > paintRect.width && typeof geometry.font !== "string") {
      geometry.clippingRect ??= [0, 0, Number(geometry.width), Number(geometry.height)];
      geometry.width = Math.ceil(wrapWidth * textDisplay.density);
    }
  }
  if (
    node.scene.displayResolution &&
    node.type === "label" &&
    (isMaterialSymbol(node) ||
      (Number(geometry.lineSpacing) > 0 &&
        geometry.numLines === 1 &&
        sharesCenteredSymbolRow(node.labelView ?? node)))
  )
    snapDisplayTextOrigin(paintedTextParent(node), node.scene.displayResolution, geometry);
  if (node.richText && node.type === "inlineText")
    node.scene.writes += (node.lines ??= new InlineLines()).prepare(node, sameValue, mixedDisplay);
  if (node.nativeType === "label" && (node.systemFit || typeof geometry.font === "string"))
    prepareSystemFit(node, geometry, textDisplay?.density);
  if (node.type === "effect" || node.type === "maskGroup" || props?.maskReadiness != null)
    surfaceFields(node, geometry);
  if (props?.textRaster || props?.composedMask) prepareBitmap(node, geometry);
  else if (node.bitmap) retireBitmap(node);
  if (props?.compactPaint)
    node.scene.writes += (node.compact ??= new PaintResources()).prepare(
      node,
      props.compactPaint,
      geometry,
    );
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
      }
      const value = source[key],
        before = node.applied[key];
      // Placement uses the logical box. The native field includes an omitted
      // wrapper offset and any rounded surface inset.
      const nativeTranslation: readonly [number, number] | undefined =
        key === "translation" && (wraps || surfaceInset !== 0) && Array.isArray(value)
          ? [value[0] + wrapperX + surfaceInset, value[1] + wrapperY + surfaceInset]
          : undefined;
      const nativeChanged =
        key === "translation" &&
        (!!node.nativeTranslation || !!nativeTranslation) &&
        (!sameValue(node.nativeTranslation, nativeTranslation) || node.uncertainFields?.has(key));
      if (!nativeChanged && Object.is(before, value) && !node.uncertainFields?.has(key)) continue;
      let snapshot = value;
      if (value && typeof value === "object") {
        if (pass === 1 || key === "effect" || key === "content") {
          const handle = sceneReferences.get(value);
          const target = handle && !handle.nativeRef && nodeForHandle.get(handle);
          if (target && target.attached && target.scene === node.scene) {
            changes.push({ key, value: null, remove: false, reference: target });
            continue;
          }
        }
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
        if (!nativeChanged && before && typeof before === "object" && sameValue(before, snapshot))
          continue;
      }
      const change: FieldChange = { key, value: snapshot, remove: false };
      if (nativeTranslation) change.nativeTranslation = nativeTranslation;
      changes.push(change);
    }
  }
  for (const key in node.applied)
    if (!(key in geometry) && !(authored && key in authored))
      changes.push({ key, value: null, remove: true });
  if (node.uncertainFields)
    for (const key of node.uncertainFields) {
      if (!(key in geometry) && !(authored && key in authored) && !(key in node.applied))
        changes.push({ key, value: null, remove: true });
    }
  if (node.earlyFields) {
    let keep = 0;
    for (const change of changes) if (!node.earlyFields.has(change.key)) changes[keep++] = change;
    changes.length = keep;
  }
  if (fitted) {
    const font = changes.find((change) => change.key === "font");
    if (font) {
      // The chosen face determines which precomputed text fits. Resolve it
      // before writing the line, within this same native batch.
      const index = changes.findIndex((change) => change.key === "text");
      const text =
        index >= 0
          ? changes.splice(index, 1)[0]
          : { key: "text", value: geometry.text, remove: false };
      changes.push(text);
      font.fittedLabel = { fallback: fitted.fallback, fallbackText: fitted.fallbackText, text };
    }
  }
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
          if (!node.attached || node.ref !== ref) return;

          if (
            node.type === "maskGroup" &&
            node.props.layout?.composedMask &&
            (key === "maskBitmapWidth" || key === "maskBitmapHeight") &&
            node.scene.maskReply
          ) {
            const notify = node.props.events?.[key];
            if (notify) node.scene.maskReply(node, notify, value);
          } else node.props.events?.[key]?.(value);
        }),
      );
    }
  }
  node.lastEvents = events;
}
