import {
  acquireForCommit,
  decodedTextKey,
  acquireMaskForCommit,
  type MaskAcquisition,
  type CachedText,
  type CommittingRasterProvider,
  acquireRaster,
  warnRasterFallback,
} from "../graphics/acquireRaster";
import { roundedMaskFromRadii } from "../graphics/surfaces";
import type { RasterPriority, TextRasterLease } from "../graphics/textRaster.types";
import type { LayoutStyle } from "../layout/flexLayout";
import { fitSystemLabels, type SystemLabelPaint } from "../react-native/root/systemLabel";
import type { SceneValue } from "../scene/sceneGraph.types";
import { performanceTrace, traceRasterRequest } from "../scene/performanceTrace";
import { type Element, rasterContent } from "./node";

declare const __RNR_PERF_TRACE__: boolean;

function traceVisibility(node: Element) {
  for (let at: Element | undefined = node; at; at = at.parent) {
    if (
      at.hidden ||
      at.covered ||
      at.style.display === "none" ||
      at.props.fields?.visible === false
    )
      return "covered";
    if (at.applied.visible === false && at.props.layout?.maskReadiness !== false) return "covered";
  }
  return "visible";
}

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
export function prepareSystemFit(node: Element, fields: Fields, density = 1) {
  const font = fields.font;
  const text = fields.text;
  const logicalLine = node.measured?.lineHeight;
  const lineHeight = logicalLine && logicalLine * density;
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
  const result = fitSystemLabels([fit.paint], node.scene.options.text.measureSystemLabels!)
    .then(() => {
      if (!node.attached || node.ref !== ref || node.systemFit !== fit) return;
      const corrections: Fields = {};
      for (const key of fitKeys) {
        const next = fit.paint.fields[key];
        if (!equal(next, fit.input[key])) corrections[key] = next;
      }
      const keys = Object.keys(corrections);
      if (!keys.length) return;
      if (node.scene.holdReply(node)) {
        fit.corrections = corrections;
        return;
      }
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
  RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__) {
    const trace = performanceTrace(node.scene.port);
    trace.watch(fit, () =>
      node.attached && node.systemFit === fit ? traceVisibility(node) : undefined,
    );
    const complete = () => trace.complete(fit);
    void result.then(complete, complete);
  }
}

interface Slot {
  readonly kind: "text" | "mask";
  readonly width: number;
  readonly height: number;
  readonly input: unknown;
  run?: (priority?: RasterPriority) => TextRasterLease | Promise<TextRasterLease>;
  recheck?: () => void;
  started?: boolean;
  lease?: TextRasterLease;
  field?: SceneValue;
  deferMaskFields?: boolean;
  maskSize?: SceneValue;
  maskOffset?: SceneValue;
  held?: boolean;
  failed?: boolean;
  uncertainField?: string;
}

// The SDK host and frontend evaluate separate modules. Look up the
// queue's index on the callback passed across that boundary.
const pendingSlots = Symbol.for("react-native-roku.pendingBitmapSlots");
type ResumeQueue = (() => void) & {
  [pendingSlots]?: WeakMap<RasterPriority, Slot>;
  [acquireMaskForCommit]?: MaskAcquisition;
};

function paintStyle(node: Element, style: LayoutStyle) {
  const family = node.scene.options.text.fontFamily?.(style) ?? style.fontFamily ?? "RokuDefault";
  return style.fontFamily === family ? style : Object.assign({}, style, { fontFamily: family });
}

function invalidateBitmapAddress(node: Element, key: string) {
  // A previous empty address could otherwise suppress another clear when
  // a write mutates the native Poster and then throws.
  delete node.applied[key];
  (node.uncertainFields ??= new Set()).add(key);
}

function retire(node: Element) {
  const slot = node.bitmap;
  const lease = slot?.lease;
  if (lease) node.scene.releaseAfterIssue(lease);
  // Reveal clears the scene's uncertainty set at the end of its commit.
  // Carry a failed address into the commit that actually replaces it.
  const field = slot?.uncertainField;
  if (field) invalidateBitmapAddress(node, field);
  node.bitmap = undefined;
  slot?.recheck?.();
}

export function retireBitmap(node: Element) {
  if (!node.bitmap) return;
  const outer =
    node.bitmap.kind === "mask" && !node.maskActivated ? initialMaskOwner(node) : undefined;
  retire(node);
  if (!outer) return;
  // The remaining leases can be waiting for this clip's first reply.
  // Idle layout can retire either side of the pair behind a cover.
  if (outer === node) {
    if (node.props.layout?.composedMask) return;
    const content = node.children[0];
    if (content?.kind !== "element" || !content.relativeMasks?.size) return;
  } else if (!outer.bitmap?.lease || outer.bitmap.field) return;
  queueMicrotask(() => {
    if (!outer.attached || (outer === node && (node.bitmap || node.props.layout?.composedMask)))
      return;
    const screen = outer.scene.coveredScreens && outer.scene.boundary(outer);
    if (!screen) publishMaskFamily(outer);
    else if (!node.bitmap) holdInitialMasks(outer, screen);
  });
}

export function prepareBitmap(node: Element, fields: Record<string, SceneValue>) {
  const layout = node.props.layout!;
  const provider = node.scene.options.textRaster;
  const { width, height } = node.rect!;
  const mask = !!layout.composedMask;
  const kind = mask ? "mask" : "text";
  if (width <= 0 || height <= 0) {
    retireBitmap(node);
    return;
  }
  let slot = node.bitmap;
  // For a mask, readiness-only React updates preserve the shape. The key is
  // generated only on changed dimensions or changed resolved radii.
  const input = mask ? node.maskShape : node.rasterRevision;
  if (
    !slot ||
    slot.width !== width ||
    slot.height !== height ||
    slot.input !== input ||
    slot.kind !== kind
  ) {
    retireBitmap(node);
    let run: Slot["run"];
    if (mask && provider?.acquirePixels && node.maskShape) {
      // Keep retries tied to the dimensions and radii from this layout,
      // even if the caller edits the original style before the next commit.
      const radii = node.maskShape;
      run = (priority) => {
        const shape = roundedMaskFromRadii(radii, width, height, node.scene.options.uiResolution);
        const request = { ...shape, kind: "mask" as const, priority };
        RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
          traceRasterRequest(request, node);
        const acquireMask = (provider.resumeQueued as ResumeQueue | undefined)?.[
          acquireMaskForCommit
        ];
        // The first set of masks can join the commit on a complete cache
        // hit. Resizes and covered screens still wait for their usual turn.
        if (acquireMask && !node.maskActivated && !node.scene.underCover(node))
          return acquireMask(request);
        return provider.acquirePixels!(request);
      };
    } else if (
      !mask &&
      provider &&
      node.scene.port.createBitmapLabel &&
      !node.scene.options.text.usesSystemFont?.()
    )
      run = textRequest(node, width, height);
    slot = node.bitmap = { kind, width, height, input, run };
    if (mask && run) slot.deferMaskFields = true;
  }
  const key = mask ? "maskUri" : "rnrBitmap";
  if (mask && slot.held && !node.maskActivated && !node.scene.underCover(node))
    resumeNestedMask(node, slot);
  if (slot.deferMaskFields && !slot.field) {
    // Keep the native compositor's first frame and its bitmap in one batch.
    slot.maskSize = fields.maskSize;
    slot.maskOffset = fields.maskOffset;
    if (node.applied.maskSize === undefined) delete fields.maskSize;
    if (node.applied.maskOffset === undefined) delete fields.maskOffset;
  }
  if (slot.field) fields[key] = slot.field;
  else if (key in node.applied) fields[key] = mask ? "" : emptyBitmap;
}

const emptyBitmap = Object.freeze({});
function textRequest(node: Element, width: number, height: number): Slot["run"] {
  const provider: CommittingRasterProvider = node.scene.options.textRaster!;
  const fonts = node.scene.text;
  const display = node.scene.rasterDisplay;
  if (node.props.layout?.inlineRaster) {
    const runs = rasterContent(node).runs.map((run) => ({
      text: run.text,
      style: paintStyle(node, run.style),
      metrics: fonts.metrics(run.style),
    }));
    return (priority) => {
      if (!provider.acquireInline) throw Error("Inline text rasterization is unavailable");
      const request = { runs, width, height, display, priority };
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        traceRasterRequest(request, node);
      return provider[acquireForCommit]?.(request) ?? provider.acquireInline(request);
    };
  }
  const style = paintStyle(node, node.style);
  const metrics = fonts.metrics(node.style);
  const layout = node.measured!.layout;
  return (priority) => {
    const request = { style, metrics, layout, width, height, display, priority };
    RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      traceRasterRequest(request, node);
    return provider[acquireForCommit]?.(request) ?? provider.acquire(request);
  };
}

/** The first set of textures in a nested composed clip shares one native batch. */
function initialMaskOwner(node: Element, native = !node.parent) {
  let outer = node;
  for (
    let at = native ? node.nativeParent : node.parent;
    at;
    at = native ? at.nativeParent : at.parent
  ) {
    if (at.props.layout?.composedMask) outer = at;
  }
  return outer;
}

function resumeNestedMask(node: Element, slot: Slot) {
  const content = node.children[0];
  const nested = content?.kind === "element" && content.relativeMasks?.size;
  if (!nested && initialMaskOwner(node) === node) return;
  // A sibling may have replied before the cover and still be waiting for
  // this lease. Finish the first batch together after reveal updates layout.
  slot.held = false;
  slot.field = undefined;
  queueMicrotask(() => {
    if (node.bitmap !== slot || !node.attached || !slot.lease || slot.field) return;
    if (node.scene.holdReply(node)) {
      slot.held = true;
      slot.field = slot.lease.image.uri;
      return;
    }
    publishMaskFamily(node);
  });
}

function holdReadyMask(mask: Element, screen?: Element) {
  const slot = mask.bitmap;
  if (!mask.attached || mask.maskActivated || slot?.kind !== "mask") return;
  if (!slot.lease || slot.held || slot.field) return;
  if (screen && mask.scene.boundary(mask) !== screen) return;
  if (!mask.scene.holdReply(mask)) return;
  slot.held = true;
  slot.field = slot.lease.image.uri;
}

// An idle layout pass can consume held fields before reveal. Include the
// leases that were already waiting for this family when the cover arrived.
function holdInitialMasks(node: Element, screen: Element) {
  const outer = initialMaskOwner(node);
  const content = outer.children[0];
  // A final failure can unblock the other masks just like a ready lease.
  if (
    (outer === node || (outer.bitmap?.lease && !outer.bitmap.field)) &&
    outer.scene.boundary(outer) === screen &&
    content?.kind === "element" &&
    content.relativeMasks
  )
    for (const child of content.relativeMasks) holdReadyMask(child, screen);
  if (node !== outer) holdReadyMask(node, screen);
  holdReadyMask(outer, screen);
}

function pendingMask(node: Element): Slot | undefined {
  const slot = node.bitmap;
  if (
    node.attached &&
    node.ref &&
    slot?.kind === "mask" &&
    slot.deferMaskFields &&
    !slot.held &&
    !slot.failed &&
    !slot.field &&
    !node.scene.underCover(node)
  )
    return slot;
}

export function reorderPendingMask(node: Element) {
  if (node.maskActivated) return;
  const previous = initialMaskOwner(node, true);
  if (pendingMask(previous)?.lease) queueMicrotask(() => publishMaskFamily(previous));
  if (previous !== node && pendingMask(node)?.lease) queueMicrotask(() => publishMaskFamily(node));
}

function publishMaskFamily(node: Element, duringCommit = false) {
  const owner = node.maskActivated ? node : initialMaskOwner(node);
  const outer = owner.maskActivated ? node : owner;
  const inside = outer.children[0];
  // The content wrapper already indexes its nested masks for relative offsets.
  const nested =
    outer.maskActivated || inside?.kind !== "element" ? undefined : inside.relativeMasks;
  if (duringCommit && outer === node && !nested?.size && node.bitmap?.lease) {
    publishCachedMask(node, node.bitmap, node.bitmap.lease);
    return;
  }
  const group: Element[] = [];
  for (const child of nested ?? []) {
    if (child.maskActivated) continue;
    const slot = pendingMask(child);
    if (!slot) continue;
    if (!slot.lease) return;
    group.push(child);
  }
  const outerSlot = pendingMask(outer);
  if (outerSlot) {
    if (!outerSlot.lease) return;
    group.push(outer);
  }
  if (!group.length) return;
  // A child is deeper than each of its containing masks. The outer mask has
  // no position in its own mask space, so it sorts last.
  group.sort((a, b) => (b.maskPath?.length ?? 0) - (a.maskPath?.length ?? 0));
  const issue = () => {
    for (const mask of group) {
      const slot = pendingMask(mask);
      if (!slot?.lease) {
        // An earlier callback can hide the screen mid-batch. The remaining
        // bitmaps already arrived, so only reveal can resume their writes.
        holdReadyMask(mask);
        continue;
      }
      if (duringCommit) publishCachedMask(mask, slot, slot.lease);
      else publishMask(mask, slot, slot.lease);
      if (mask.bitmap !== slot) return;
    }
  };
  if (duringCommit) issue();
  else node.scene.port.batch(issue);
  RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
    performanceTrace(node.scene.port).checkpoint("slot");
}

function publishCachedMask(node: Element, slot: Slot, lease: TextRasterLease) {
  publishMask(node, slot, lease, true);
  // A ready family writes child first. Notify in that same order once
  // callbacks can safely resize or unmount the tree.
  queueMicrotask(() => {
    if (!node.attached || node.bitmap !== slot) return;
    try {
      if (slot.failed) node.props.layout?.onRasterFailure?.();
      else node.props.layout?.onMaskBitmap?.(lease.image.width, lease.image.height);
    } catch (error) {
      if (!node.attached || node.bitmap !== slot) return;
      warnRasterFallback("mask", error);
      node.scene.options.onError?.(
        error instanceof Error ? error : new Error(String(error)),
        "recoverable",
      );
    }
  });
}

function publishMask(node: Element, slot: Slot, lease: TextRasterLease, duringCommit = false) {
  const { maskSize, maskOffset } = slot;
  const { image } = lease;
  const { port } = node.scene;
  const ref = node.ref!;
  let field: string | undefined;
  try {
    if (!duringCommit) node.props.layout?.onMaskBitmap?.(image.width, image.height);
    // A synchronous resize owns the next batch and retired this lease.
    if (node.bitmap !== slot) return;
    if (maskSize !== undefined) {
      field = "maskSize";
      port.set(ref, field, maskSize);
      node.applied.maskSize = maskSize;
    }
    if (maskOffset !== undefined) {
      field = "maskOffset";
      port.set(ref, field, maskOffset);
      node.applied.maskOffset = maskOffset;
    }
    field = "maskUri";
    port.set(ref, field, image.uri);
  } catch (error) {
    if (node.bitmap !== slot) return;
    // A write can mutate the native mask before it throws. The fallback
    // must clear even fields absent from the last successful snapshot.
    // The commit clears node.uncertainFields after issue. Carry a failed
    // cached write on its slot until fallback or replacement retires it.
    if (duringCommit) slot.uncertainField = field;
    else if (field !== undefined) (node.uncertainFields ??= new Set()).add(field);
    slot.lease = undefined;
    slot.failed = true;
    node.scene.releaseLease(lease);
    warnRasterFallback("mask", error);
    if (!duringCommit && node.bitmap === slot) node.props.layout?.onRasterFailure?.();
    return;
  }
  node.maskActivated = true;
  slot.field = node.applied.maskUri = image.uri;
  slot.deferMaskFields = false;
}

function canPrimeCoveredMask(node: Element) {
  if (!node.scene.options.textRaster?.resumeQueued || initialMaskOwner(node) !== node) return false;
  const content = node.children[0];
  if (content?.kind === "element" && content.relativeMasks?.size) return false;
  // Warm only an independent mask on an already-hidden native subtree.
  // Leave masks with held geometry or ancestry changes for the reveal commit.
  for (let at: Element | undefined = node; at; at = at.nativeParent) {
    if (!at.attached || at.flags || at.heldFlags || at.nativeParent !== at.parent) return false;
    if (at.covered) return at.applied.visible === false;
  }
  return false;
}

export function canAcquireForCommit(provider?: CommittingRasterProvider) {
  return !!provider?.[acquireForCommit];
}

export function startBitmap(node: Element, slot: Slot, inBatch = false) {
  if (slot.started) return;
  slot.started = true;
  const ref = node.ref!;
  const current = () => node.attached && node.ref === ref && node.bitmap === slot;
  const run = slot.run;
  // The retry owns its draw inputs. A hidden or failed slot can outlive
  // the style and text metrics that started the request.
  slot.run = undefined;
  // Assigning the native drawing font can switch the provider to its system
  // fallback between field preparation and the end of this batch.
  if (
    !run ||
    (slot.kind === "text" &&
      typeof node.applied.font === "string" &&
      node.scene.options.text.usesSystemFont?.())
  ) {
    // Let the owning component reveal its ordinary fallback after the commit.
    queueMicrotask(() => {
      if (!current()) return;
      if (slot.kind === "mask") warnRasterFallback("mask");
      node.props.layout?.onRasterFailure?.();
    });
    return;
  }
  RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__) {
    performanceTrace(node.scene.port).watch(slot, () => {
      if (!current()) return;
      const content = node.children[0];
      const awaitingReveal =
        slot.kind === "mask" &&
        content?.kind === "element" &&
        content.props.layout?.maskReadiness === false;
      if (awaitingReveal || (!slot.failed && (!slot.field || slot.held)))
        return traceVisibility(node);
    });
  }
  const priority: RasterPriority = () =>
    !current() ? "obsolete" : node.scene.underCover(node) ? "covered" : "visible";
  const queued: ResumeQueue | undefined = node.scene.options.textRaster?.resumeQueued;
  queued?.[pendingSlots]?.set(priority, slot);
  // A ready cache entry can write its address before the SDK closes this
  // transaction. Keep component callbacks outside the scene's dirty walk.
  let acquiring = true;
  const notify = (callback: () => void) =>
    acquiring ? Promise.resolve().then(callback) : callback();
  void acquireRaster(
    slot.kind,
    queued ? () => run(priority) : run,
    current,
    (lease) => {
      if (!current()) {
        node.scene.releaseLease(lease);
        return;
      }
      const image = lease.image;
      const mask = slot.kind === "mask";
      const key = mask ? "maskUri" : "rnrBitmap";
      const density = node.scene.display?.density ?? 1;
      const field = mask
        ? image.uri
        : {
            uri: image.uri,
            width: image.width * density,
            height: image.height * density,
            x: ((image.offsetX ?? 0) - image.inset) * density,
            y: -image.inset * density,
          };
      const token = (image as CachedText)[decodedTextKey];
      if (!mask && token) Object.defineProperty(field, decodedTextKey, { value: token });
      if (mask && acquiring) {
        slot.lease = lease;
        publishMaskFamily(node, true);
        return;
      }
      if (mask && canPrimeCoveredMask(node)) {
        slot.lease = lease;
        node.scene.port.batch(() => publishMask(node, slot, lease));
        return;
      }
      if (mask && !node.maskActivated && node.scene.coveredScreens) {
        const screen = node.scene.boundary(node);
        if (screen) {
          slot.lease = lease;
          holdInitialMasks(node, screen);
          return;
        }
      }
      if (node.scene.holdReply(node)) {
        slot.lease = lease;
        slot.field = field;
        slot.held = true;
        return;
      }
      if (mask) {
        slot.lease = lease;
        publishMaskFamily(node);
        return;
      }
      try {
        const { port } = node.scene;
        if (inBatch && acquiring) port.set(ref, key, field);
        else port.batch(() => port.set(ref, key, field));
      } catch (error) {
        if (current()) invalidateBitmapAddress(node, key);
        node.scene.releaseLease(lease);
        warnRasterFallback(slot.kind, error);
        RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
          performanceTrace(node.scene.port).complete(slot);
        return notify(() => {
          if (current()) node.props.layout?.onRasterFailure?.();
        });
      }
      slot.lease = lease;
      slot.field = node.applied[key] = field;
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        performanceTrace(node.scene.port).checkpoint("slot");
      return notify(() => {
        if (current()) node.props.layout?.onRasterSource?.(image.uri);
      });
    },
    () => {
      slot.failed = true;
      if (slot.kind === "mask") {
        const screen = node.scene.coveredScreens && node.scene.boundary(node);
        if (screen && !node.maskActivated) holdInitialMasks(node, screen);
        publishMaskFamily(node);
      }
      node.props.layout?.onRasterFailure?.();
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        performanceTrace(node.scene.port).checkpoint("slot");
    },
  ).catch((error) => {
    if (!current()) return;
    warnRasterFallback(slot.kind, error);
    node.scene.options.onError?.(error, "recoverable");
  });
  acquiring = false;
}
/** A held reply is consumed in the reveal batch, after the new layout has
 * either kept its slot or retired it in favour of newer content. */
export function issueHeldBitmap(node: Element, slot: Slot, key: string, value: SceneValue) {
  const lease = slot.lease!;
  try {
    node.scene.port.set(node.ref!, key, value);
  } catch (error) {
    // Release in this batch, but keep the failed slot as the identity of
    // the reply. A synchronous replacement must not inherit its fallback.
    node.scene.releaseAfterIssue(lease);
    slot.lease = undefined;
    slot.field = undefined;
    slot.held = false;
    slot.failed = true;
    slot.uncertainField = key;
    queueMicrotask(() => {
      if (!node.attached || node.bitmap !== slot) return;
      retireBitmap(node);
      node.props.layout?.onRasterFailure?.();
    });
    warnRasterFallback(slot.kind, error);
    return false;
  }
  slot.held = false;
  if (slot.kind === "mask") {
    slot.deferMaskFields = false;
    node.maskActivated = true;
  }
  queueMicrotask(() => {
    if (!node.attached || node.bitmap !== slot) return;
    if (slot.kind === "mask")
      node.props.layout?.onMaskBitmap?.(lease.image.width, lease.image.height);
    else node.props.layout?.onRasterSource?.(lease.image.uri);
  });
  return true;
}
export type { Slot as BitmapSlot };
