import type { NativeRootOptions } from "../react-native/nativeRoot.types";
import type { SceneElementProps } from "../renderer/SceneRoot";
import { captureStyleOf, sameHostProps } from "../renderer/hostPropsEquality";
import { generatedFields, plainBackgroundLayout } from "../renderer/sceneElements";
import { RokuHostError, type SceneGraphPort } from "../scene/sceneGraph.types";
import { sameCapturedValue } from "../layout/layoutReuse";
import { DirectLayout } from "./layout";
import { Element, FIELDS, STYLE, TEXT, ORDER, type OwnedLayout, type Child } from "./node";
import { fieldsFor, measureLabel, setStyle, syncEvents } from "./fields";
import {
  paintRect,
  invalidateMasks,
  registerMask,
  unregisterMask,
  reparentMasks,
} from "./surfaces";
import { startBitmap, retireBitmap, startSystemFit } from "./slots";
import type { TextRasterLease } from "../graphics/textRaster.types";
import { warnOnce } from "../host/degrade";
import { DirectFonts } from "./fonts";

declare const __RNR_PERF_TRACE__: boolean;
declare const __RNR_HOST_COMMIT_COUNTERS__: boolean;

const metricKeys = [
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "textTransform",
];
const rasterPaintKeys = [
  "color",
  "textAlign",
  "textShadowColor",
  "textShadowOffset",
  "textShadowRadius",
];
export class DirectScene {
  readonly layout: DirectLayout;
  readonly root: Element;
  readonly fonts;
  private releasing?: Set<TextRasterLease>;
  releaseAfterIssue(lease: TextRasterLease) {
    (this.releasing ??= new Set()).add(lease);
  }
  releaseLease(lease: TextRasterLease) {
    try {
      lease.release();
      this.releasing?.delete(lease);
    } catch {
      this.releaseAfterIssue(lease);
      warnOnce(
        "direct-raster-release",
        "C04_RASTER_RELEASE",
        "A bitmap lease could not be released. Its owner will retry.",
      );
    }
  }
  releaseRetiredLeases() {
    if (this.releasing) for (const lease of this.releasing) this.releaseLease(lease);
  }
  private readonly dirty: Element[] = [];
  private readonly fieldNodes: Element[] = [];
  private readonly removed: Element[] = [];
  private readonly layoutOrders: Element[] = [];
  private readonly orders: { parent: Element; node: Element; before?: Element }[] = [];
  private readonly creating: Element[] = [];
  private readonly retiring: Element[] = [];
  visits = 0;
  writes = 0;
  lastSolves = 0;
  lastStructural = false;
  commitPending = false;
  issuing = false;
  waiters?: { resolve: () => void; reject: (error: Error) => void }[];
  syncEntryDepth = 0;
  error?: Error;
  beforeRemoval?: () => void;
  beforeFields?: (dirty: readonly Element[], removed: readonly Element[]) => void;
  published?: (dirty: readonly Element[], removed: readonly Element[]) => void;
  constructor(
    readonly port: SceneGraphPort,
    readonly options: NativeRootOptions,
  ) {
    this.layout = new DirectLayout(options.viewport);
    this.root = new Element(this, "group", {});
    this.root.layout = this.layout.root;
    this.root.ref = port.root;
    this.root.attached = true;
    this.fonts = new DirectFonts(options.text, port, options.packagedFontMetrics);
  }

  private invalidatedFonts?: Set<Element>;
  invalidateDrawingFont(node: Element) {
    if (this.invalidatedFonts) {
      this.invalidatedFonts.add(node);
      return;
    }
    this.invalidatedFonts = new Set([node]);
    // A synchronous render may have already replaced every invalidated handle.
    queueMicrotask(() => {
      if (!this.invalidatedFonts || this.commitPending || this.issuing) return;
      try {
        this.flush();
      } catch (cause) {
        const error = cause instanceof Error ? cause : new Error(String(cause));
        this.error = error;
        if (this.options.onError?.(error, "recoverable") === true) this.error = undefined;
      }
    });
  }
  mark(node: Element, flags: number) {
    if (!node.attached) return;
    if (!node.flags) this.dirty.push(node);
    if (flags & FIELDS && !(node.flags & FIELDS)) this.fieldNodes.push(node);
    node.flags |= flags;
  }
  create(type: string, props: SceneElementProps) {
    const node = new Element(this, type, props);
    if (props.backgroundFields) this.background(node);
    return node;
  }
  private background(node: Element) {
    const fields = node.props.backgroundFields;
    const bg = node.background;
    if (fields && bg) this.update(bg, { fields, layout: plainBackgroundLayout });
    else if (fields) {
      const child = new Element(this, "rectangle", { fields, layout: plainBackgroundLayout });
      node.background = child;
      this.insert(node, child, node.children[0]);
    } else if (bg) {
      node.background = undefined;
      this.remove(node, bg);
    }
  }
  private ownerOfText(node: Element) {
    let at = node;
    while (!at.attached && at.parent) at = at.parent;
    if (at.labelView) this.mark(at, TEXT | FIELDS);
  }
  insert(parent: Element, child: Child, before?: Child) {
    if (child === before) return;
    if (child.parent) this.remove(child.parent, child);
    const at = before ? parent.children.indexOf(before) : -1;
    if (at < 0) parent.children.push(child);
    else parent.children.splice(at, 0, child);
    child.parent = parent;
    if (parent.labelView || !parent.attached) this.ownerOfText(parent);
    else
      this.mark(
        parent,
        ORDER |
          (child.kind === "element" && (child.type === "effect" || child.type === "contentNode")
            ? FIELDS
            : 0),
      );
  }
  remove(parent: Element, child: Child) {
    const index = parent.children.indexOf(child);
    if (index < 0) return;
    parent.children.splice(index, 1);
    child.parent = undefined;
    if (child.kind === "element" && child.attached) this.removed.push(child);
    if (parent.labelView || !parent.attached) this.ownerOfText(parent);
    else
      this.mark(
        parent,
        ORDER |
          (child.kind === "element" && (child.type === "effect" || child.type === "contentNode")
            ? FIELDS
            : 0),
      );
  }
  textChanged(parent?: Element) {
    if (parent) this.ownerOfText(parent);
  }
  update(node: Element, props: SceneElementProps) {
    const old = node.props;
    const equal = sameHostProps(old, props, node.styleCapture, node.radiusCapture, (fields) =>
      generatedFields.has(fields),
    );
    node.props = props;
    if (equal) return;
    const textChanged =
      node.labelView &&
      (old.layout?.scalarText !== props.layout?.scalarText ||
        old.layout?.ellipsizeMode !== props.layout?.ellipsizeMode ||
        old.layout?.numberOfLines !== props.layout?.numberOfLines ||
        old.fields?.text !== props.fields?.text ||
        metricKeys.some(
          (key) => !sameCapturedValue(props.layout?.style?.[key], node.styleCapture?.values[key]),
        ));
    if (
      node.relativeMasks &&
      (!sameCapturedValue(props.layout?.style?.transform, node.styleCapture?.values.transform) ||
        !sameCapturedValue(
          props.layout?.style?.transformOrigin,
          node.styleCapture?.values.transformOrigin,
        ) ||
        !sameCapturedValue(old.layout?.scrollTranslation, props.layout?.scrollTranslation))
    )
      invalidateMasks(node);
    if (
      props.layout?.textRaster &&
      !textChanged &&
      (old.layout?.inlineRaster !== props.layout.inlineRaster ||
        rasterPaintKeys.some(
          (key) => !sameCapturedValue(props.layout?.style?.[key], node.styleCapture?.values[key]),
        ))
    )
      node.rasterRevision++;
    const oldZ = node.styleCapture?.values.zIndex;
    node.styleCapture = captureStyleOf(props.layout?.style);
    node.radiusCapture = captureStyleOf(props.layout?.radiusStyle);
    if (oldZ !== props.layout?.style?.zIndex && node.parent) this.mark(node.parent, ORDER);
    if (node.background || props.backgroundFields) this.background(node);
    if (!node.attached) {
      this.ownerOfText(node);
      return;
    }
    this.mark(node, FIELDS | STYLE | (textChanged ? TEXT : 0));
  }
  private attach(parent: Element, node: Element) {
    const owner = parent.layout ? parent : parent.layoutOwner!;
    if (node.layoutOwner !== owner) {
      node.layoutOwner?.paintChildren?.delete(node);
      node.layoutOwner = owner;
    }
    if (node.attached) {
      if (node.nativeParent !== parent) {
        if (node.nativeParent) reparentMasks(node);
        if (!node.layout) (owner.paintChildren ??= new Set()).add(node);
        this.mark(node, FIELDS);
      }
      return;
    }
    node.attached = true;
    if (node.type === "maskGroup") registerMask(node);
    const props = node.props.layout;
    if (props?.decoration || props?.resource || props?.paintWrapper)
      (owner.paintChildren ??= new Set()).add(node);
    else {
      node.layout = this.layout.create() as OwnedLayout;
      node.layout.element = node;
    }
    this.mark(node, FIELDS | STYLE | TEXT | (node.children.length && !node.labelView ? ORDER : 0));
  }
  private structure(parent: Element) {
    for (const child of parent.children) {
      if (child.kind === "text") {
        if (child.text.trim())
          throw new RokuHostError("RAW_TEXT", "Scene text must be inside a Label");
      } else this.attach(parent, child);
    }
    const owner = parent.layout ? parent : parent.layoutOwner!;
    if (!owner.orderLayout) {
      owner.orderLayout = true;
      this.layoutOrders.push(owner);
    }
  }
  private prepareNativeOrder(parent: Element) {
    const wanted: Element[] = [];
    let stacked = false;
    for (const child of parent.children) {
      if (child.kind !== "element" || !child.rect) continue;
      wanted.push(child);
      if (child.props.layout?.style?.zIndex) stacked = true;
    }
    if (stacked)
      wanted.sort(
        (a, b) =>
          Number(a.props.layout?.style?.zIndex ?? 0) - Number(b.props.layout?.style?.zIndex ?? 0),
      );
    let maxIndex = Infinity;
    for (let i = wanted.length - 1; i >= 0; i--) {
      const node = wanted[i];
      if (node.nativeParent !== parent || node.nativeIndex >= maxIndex)
        this.orders.push({ parent, node, before: wanted[i + 1] });
      else maxIndex = node.nativeIndex;
    }
    parent.pendingOrder = wanted;
  }
  private orderLayout(owner: Element) {
    let index = 0;
    const collect = (parent: Element) => {
      for (const child of parent.children) {
        if (child.kind !== "element") continue;
        if (child.layout) {
          if (owner.layout!.children[index] !== child.layout)
            this.layout.insert(owner.layout!, child.layout, index);
          index++;
        } else if (child.props.layout?.paintWrapper) collect(child);
      }
    };
    collect(owner);
  }
  private detach(node: Element) {
    retireBitmap(node);
    if (node.maskPath) unregisterMask(node);
    node.attached = false;
    for (const child of node.children)
      if (child.kind === "element" && child.attached) this.detach(child);
    if (node.layout) {
      this.layout.destroy(node.layout);
      node.layout = undefined;
    }
    node.layoutOwner?.paintChildren?.delete(node);
    node.orderLayout = false;
    this.retiring.push(node);
  }
  private trace(phase: string) {
    if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      console.log(
        "RNR_T direct-" +
          phase +
          " visits=" +
          this.visits +
          " writes=" +
          this.writes +
          " " +
          Date.now(),
      );
  }

  flush() {
    if (this.invalidatedFonts) {
      const flags = this.options.text.usesSystemFont?.() ? FIELDS | TEXT : FIELDS;
      for (const node of this.invalidatedFonts) this.mark(node, flags);
      this.invalidatedFonts = undefined;
    }
    this.visits = this.writes = this.lastSolves = 0;
    RNR_PERF: this.trace("commit-start");
    const solves = this.layout.calculations,
      measures = this.layout.measures;
    this.orders.length = this.creating.length = 0;
    for (const node of this.removed) if (!node.parent && node.attached) this.detach(node);
    for (const node of this.dirty) {
      if (!node.attached) continue;
      if (node.props.layout?.textRaster && node.flags & TEXT) node.rasterRevision++;
      if (node.flags & STYLE) {
        setStyle(node);
        if (node.layout) this.layout.updateStyle(node.layout, node.style);
      }
      if (node.flags & TEXT && node.layout && node.labelView) {
        node.measured = undefined;
        if (!node.layout.measure)
          this.layout.setMeasure(node.layout, (width) => measureLabel(node, this.fonts, width));
        else this.layout.markTextDirty(node.layout);
      }
      if (node.flags & ORDER) this.structure(node);
    }
    for (const owner of this.layoutOrders) {
      if (owner.attached && owner.orderLayout) this.orderLayout(owner);
      owner.orderLayout = false;
    }
    this.layoutOrders.length = 0;
    const tracing = typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__;
    const started = tracing ? Date.now() : 0;
    const movedNodes = this.layout.calculate() as readonly OwnedLayout[];
    if (tracing && this.layout.calculations !== solves)
      console.log("RNR_COST yoga " + started + " " + Date.now());
    for (const moved of movedNodes) {
      const node = moved.element ?? this.root;
      const rect = moved.rect!;
      if (rect.width !== node.rect?.width || rect.height !== node.rect?.height) {
        if (node.paintChildren) for (const child of node.paintChildren) this.mark(child, FIELDS);
      }
      if (node.relativeMasks) invalidateMasks(node);
      node.rect = rect;
      if (node !== this.root) this.mark(node, FIELDS);
    }
    this.lastSolves = this.layout.calculations - solves;
    RNR_PERF: this.trace("yoga-done");
    this.beforeFields?.(this.fieldNodes, this.retiring);
    for (const node of this.fieldNodes) {
      this.visits++;
      if (!node.attached || node === this.root) continue;
      if (!node.layout && node.layoutOwner?.rect)
        node.rect = paintRect(node, node.layoutOwner.rect);
      if (!node.rect) continue;
      if (!node.ref && node.parent) {
        this.mark(node.parent, ORDER);
        this.creating.push(node);
      }
      node.pendingFields = fieldsFor(node, this.fonts);
      this.writes += node.pendingFields.length;
    }
    for (const parent of this.dirty)
      if (parent.attached && parent.flags & ORDER) this.prepareNativeOrder(parent);
    this.lastStructural = !!(this.orders.length || this.retiring.length);
    RNR_PERF: this.trace("fields-done");
    const issued = this.dirty.length > 0 || this.retiring.length > 0;
    if (issued) this.port.batch(() => this.issue());
    RNR_PERF: this.trace("batch-issued");
    if (
      issued &&
      typeof __RNR_HOST_COMMIT_COUNTERS__ !== "undefined" &&
      __RNR_HOST_COMMIT_COUNTERS__
    )
      (
        globalThis as {
          __RNR_HOST_COUNTERS__?: { recordCommit(n: number, y: number, t: number): void };
        }
      ).__RNR_HOST_COUNTERS__?.recordCommit(
        this.visits,
        this.lastSolves,
        this.layout.measures - measures,
      );
    this.published?.(this.dirty, this.retiring);
    for (const node of this.dirty) {
      if (node.attached && node.ref && node.systemFit && !node.systemFit.started)
        startSystemFit(node, node.systemFit);
      if (node.attached && node.ref && node.bitmap && !node.bitmap.started)
        startBitmap(node, node.bitmap);
      node.flags = 0;
      node.pendingFields = undefined;
      node.pendingOrder = undefined;
    }
    this.fieldNodes.length =
      this.dirty.length =
      this.removed.length =
      this.retiring.length =
      this.orders.length =
        0;
  }

  private issue() {
    for (const node of this.creating) {
      node.ref =
        node.props.layout?.textRaster && this.port.createBitmapLabel
          ? this.port.createBitmapLabel()
          : this.port.create(node.nativeType);
      // Allocate each physical corner chain together before a descendant claims
      // its first MaskGroup. Native creation order preserves nested clip ownership.
      if (node.compact && node.props.layout?.compactPaint)
        node.compact.allocate(node, node.props.layout.compactPaint);
    }
    for (const node of this.dirty) {
      if (!node.attached || node === this.root || !node.ref) continue;
      if (node.props.events !== node.lastEvents) syncEvents(node);
      if (node.compact && node.props.layout?.compactPaint)
        node.compact.issue(node, node.props.layout.compactPaint);
      else if (node.compact) {
        node.compact.removeLeafPaint(node);
        node.compact = undefined;
      }
      for (const change of node.pendingFields ?? []) {
        let value = change.reference?.ref ?? change.value;
        if (change.key === "font" && node.wantedFont)
          value = this.fonts.writeDrawingFont(node, node.wantedFont);
        else this.port.set(node.ref, change.key, value);
        if (change.key === "font") this.fonts.own(node, node.wantedFont);
        if (change.remove) delete node.applied[change.key];
        else node.applied[change.key] = value;
      }
    }
    for (const { parent, node, before } of this.orders) {
      if (!node.ref || !parent.ref) continue;
      this.port.insert(parent.compact?.content ?? parent.ref, node.ref, before?.ref ?? undefined);
      node.nativeParent = parent;
    }
    for (const parent of this.dirty)
      parent.pendingOrder?.forEach((node, i) => {
        node.nativeIndex = i;
      });
    this.beforeRemoval?.();
    for (const node of this.retiring) {
      node.compact?.retire();
      for (const unsub of node.subscriptions?.values() ?? []) unsub();
      node.subscriptions?.clear();
    }
    for (const node of this.removed)
      if (!node.attached && node.nativeParent?.ref && node.ref) {
        this.port.remove(node.nativeParent.compact?.content ?? node.nativeParent.ref, node.ref);
        node.nativeParent = undefined;
      }
    for (const node of this.retiring) {
      if (node.ownedFont) this.fonts.own(node);
      node.ref = null;
    }
    this.fonts.releaseUnused();
    this.releaseRetiredLeases();
  }
}
