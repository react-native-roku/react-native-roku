import {
  onlyTrailingCells,
  scheduleCoveredWork,
  cancelCoveredWork,
  prepareRemoval,
  type CoveredBatch,
  type CoveredWork,
  type CoveredScreenQueue,
} from "./coveredScreens";
import type { UiResolution } from "../scene/uiResolution";
import type { LayoutRect } from "../layout/flexLayout";
import bundledFontMetrics from "./bundledFontMetrics";
import type { NativeRootOptions } from "../react-native/nativeRoot.types";
import type { SceneElementProps } from "../renderer/sceneElements";
import { siblingMoves } from "../renderer/siblingMoves";
import { captureStyleOf, sameHostProps, sameLayout } from "../renderer/hostPropsEquality";
import {
  authoredStyles,
  generatedFields,
  plainBackgroundLayout,
  type PaintElementProps,
} from "../renderer/sceneElements";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { RendererPort } from "../renderer/labelShadows";
import { sameCapturedValue, sameStyle } from "../layout/layoutReuse";
import { displayText, type DisplayText } from "../react-native/root/displayText";
import type { TextMetricProvider } from "../layout/textLayout";
import {
  indexScroll,
  forgetScroll,
  alignScrolls,
  reparentScrolls,
  baselineScrollStyle,
} from "./scrollLayout";
import { collectionSpace } from "../react-native/nativeLayout";
import { DirectLayout } from "./layout";
import {
  createSceneElement,
  type Element,
  FIELDS,
  STYLE,
  TEXT,
  ORDER,
  INITIAL_FIELDS,
  type OwnedLayout,
  type Child,
} from "./node";
import { fieldsFor, measureLabel, setStyle, syncEvents } from "./fields";
import {
  paintRect,
  invalidateMasks,
  registerMask,
  unregisterMask,
  reparentMasks,
} from "./surfaces";
import {
  canAcquireForCommit,
  startBitmap,
  retireBitmap,
  startSystemFit,
  issueHeldBitmap,
} from "./slots";
import type { TextRasterLease } from "../graphics/textRaster.types";
import { checkRoundedBudget } from "../graphics/roundedBudget";
import { warnOnce } from "../host/degrade";
import { DirectFonts } from "./fonts";
import type { PaintEffects } from "./compactPaint";
import { MaskRepaint } from "./maskRepaint";
import type { RawSceneFields } from "./rawRoot";
import { performanceTrace } from "../scene/performanceTrace";
import {
  indexDisplayText,
  forgetDisplayText,
  displayTextDensity,
  reparentDisplayText,
  updateDisplayTextTransform,
} from "./displayTextDensity";

declare const __RNR_PERF_TRACE__: boolean;
declare const __RNR_HOST_COMMIT_COUNTERS__: boolean;
declare const __DEV__: boolean;

type ComparableLayout = Parameters<typeof sameLayout>[0];
const isGenerated = generatedFields.has.bind(generatedFields);
const exceptOpacity = new Set(["opacity"]);
const rawBox = { x: 0, y: 0, width: 0, height: 0 };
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
// Yoga retains the measure callback across commits. Give it only its own label.
function labelMeasure(scene: DirectScene, node: Element) {
  return (width?: number) =>
    measureLabel(node, (node.displayTextPath && scene.displayForText(node)) || scene.text, width);
}

export class DirectScene {
  readonly layout: DirectLayout;
  readonly root: Element;
  readonly fonts;
  paintEffects?: PaintEffects;
  private readonly labelsWithExternalMetrics?: Set<Element>;
  readonly display?: ReturnType<typeof displayText>;
  readonly displayResolution?: UiResolution;
  readonly text: TextMetricProvider;
  readonly rasterDisplay?: { width: number; height: number; scale: number };
  private releasing?: Set<TextRasterLease>;
  leaseCleanup?: import("../react-native/root/disposal").RetryableCleanup;
  leaseFailure?: { error: unknown };
  private readonly retryLeases = () => {
    let failure: { error: unknown } | undefined;
    for (const lease of this.releasing ?? []) {
      try {
        lease.release();
        this.releasing!.delete(lease);
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  };
  releaseAfterIssue(lease: TextRasterLease) {
    (this.releasing ??= new Set()).add(lease);
  }
  releaseLease(lease: TextRasterLease) {
    try {
      lease.release();
      this.releasing?.delete(lease);
    } catch (error) {
      this.releaseAfterIssue(lease);
      if (this.leaseCleanup) {
        this.leaseFailure ??= { error };
        this.leaseCleanup.add(this.retryLeases);
      }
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
  /** Attached owners that can still reach an application-owned style object. */
  private styleOwners?: Set<Element>;
  private readonly fieldNodes: Element[] = [];
  readonly removed: Element[] = [];
  commitTimers?: import("../services/nativeTimers").ForegroundTimers;
  private readonly layoutOrders: Element[] = [];
  private readonly orders: { parent: Element; node: Element; before?: Element }[] = [];
  private readonly creating: Element[] = [];
  private readonly retiring: Element[] = [];
  private stopping?: Element[];
  private readonly maskRepaint?: MaskRepaint;
  visits = 0;
  writes = 0;
  lastSolves = 0;
  lastStructural = false;
  foregroundDefaultPending = false;
  commitPending = false;
  issuing = false;
  overridden?: Set<Element>;
  pendingOverrides?: WeakMap<
    import("../react-native/nativeViewHandle").NativeViewHandle,
    import("./node").OwnedOverrides
  >;
  pendingLayouts = 0;
  layoutWaiters?: { resolve: () => void; reject: (error: Error) => void }[];
  waiters?: { resolve: () => void; reject: (error: Error) => void }[];
  syncEntryDepth = 0;
  error?: Error;
  confirmingEarly = false;
  beforeFlush?: () => void;
  beforeIssue?: (nodes: readonly Element[]) => void;
  beforeRemoval?: () => void;
  beforeFields?: (
    dirty: readonly Element[],
    removed: readonly Element[],
    moved?: ReadonlySet<Element>,
  ) => void;
  published?: (dirty: readonly Element[], removed: readonly Element[]) => void | (() => void);
  constructor(
    readonly port: RendererPort,
    readonly options: NativeRootOptions,
    readonly raw?: RawSceneFields,
  ) {
    const density = options.uiResolution?.scale ?? options.text.displayScale;
    // On a 1× SDK surface there is no root transform, so the host only
    // supplies the font provider's scale. Descendants can still magnify text.
    this.displayResolution = options.uiResolution;
    if (!this.displayResolution && density === 1)
      this.displayResolution = {
        width: options.viewport.width,
        height: options.viewport.height,
        scale: 1,
        pixelScale: [1, 1],
        offset: [0, 0],
      };
    this.layout = new DirectLayout(options.viewport, density ?? 0);
    this.root = createSceneElement(this, "group", {});
    this.root.layout = this.layout.root;
    this.root.ref = port.root;
    this.root.attached = true;
    if (port.requestMaskRepaint) this.maskRepaint = new MaskRepaint();
    if (!options.text.fontAsset) this.labelsWithExternalMetrics = new Set();
    this.fonts = new DirectFonts(
      options.text,
      port,
      options.packagedFontMetrics ?? bundledFontMetrics,
    );
    if (density && density !== 1) {
      this.display = displayText(this.fonts, density);
      this.rasterDisplay = options.uiResolution ?? {
        scale: density,
        width: Math.max(1, Math.round(options.viewport.width * density)),
        height: Math.max(1, Math.round(options.viewport.height * density)),
      };
    }
    this.text = this.display ?? this.fonts;
  }

  displayForText(node: Element): DisplayText | undefined {
    const display = this.display;
    if (!node.displayTextPath) return display;
    const density = displayTextDensity(node);
    if (
      density === (display?.density ?? 1) ||
      (!this.options.uiResolution && this.options.text.usesSystemFont?.())
    )
      return display;
    return node.displayTextMetrics?.density === density
      ? node.displayTextMetrics
      : (node.displayTextMetrics = Object.assign(displayText(this.fonts, density), {
          fontAsset: this.inlineMetrics().fontAsset,
          hasFont: this.inlineMetrics().hasFont,
        }));
  }

  private runMetrics?: TextMetricProvider;
  inlineMetrics(display?: DisplayText): TextMetricProvider {
    if (display && display !== this.display) return display;
    const source = this.options.text;
    return (this.runMetrics ??= {
      prepare: this.fonts.prepare,
      metrics: this.text.metrics.bind(this.text),
      displayScale: this.display?.density ?? source.displayScale,
      fontSize: this.display?.fontSize ?? source.fontSize?.bind(source),
      hasFont: source.hasFont?.bind(source),
      fontAsset(style) {
        try {
          const uri = source.fontAsset?.(style);
          if (uri) return uri;
        } catch (error) {
          if (
            !error ||
            typeof error !== "object" ||
            !("code" in error) ||
            error.code !== "C04_FONT_PENDING"
          )
            throw error;
        }
        warnOnce(
          "direct-inline-font",
          "C04_INLINE_FONT",
          "A styled text run is using the system font until its packaged face is available.",
        );
        return "font:SystemFontFile";
      },
    });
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
  maskReply?: (mask: Element, notify: (value: unknown) => void, value: unknown) => void;
  coveredScreens = 0;
  private coverEpoch = 0;
  private coverChanged = false;
  private crossing?: Set<Element>;
  private coveredWork?: CoveredScreenQueue;
  revealedLayouts?: Element[];
  private preparingCover?: CoveredBatch;
  /** A routed move can paint a card, a named presence, a title or a scroll
   * layer. An unrelated update such as a mask reveal cannot undo that paint. */
  needsFocusRepair(referenced?: Pick<WeakSet<Element>, "has">) {
    const screen = this.preparingCover?.screen;
    if (
      screen?.covered &&
      !this.retiring.length &&
      this.dirty.every((node) => node === screen || this.boundary(node) === screen)
    )
      return false;
    // IDs can move on a structural change or a rename.
    if (!referenced || this.lastStructural) return true;
    for (const node of this.dirty) if (referenced.has(node)) return true;
    return false;
  }

  boundary(node?: Element): Element | undefined {
    for (let at = node; at; at = at.parent ?? at.nativeParent) if (at.covered) return at;
  }
  underCover(node: Element) {
    return this.coveredScreens > 0 && !!this.boundary(node);
  }
  private hold(node: Element, screen: Element, flags: number) {
    if (node.heldBy !== screen) {
      node.heldBy?.heldNodes?.delete(node);
      (screen.heldNodes ??= new Set()).add(node);
      node.heldBy = screen;
    }
    node.heldFlags |= flags;
    const work = flags & ORDER && this.coveredWork?.screens.get(screen);
    if (work) {
      work.pending = true;
      scheduleCoveredWork(this.coveredWork!);
    }
  }
  prepareCollectionUnderCover(screen: Element) {
    const work = this.coveredWork?.screens.get(screen);
    if (!work) return false;
    work.collection = true;
    if (!work.ready) return false;
    const style = screen.props.layout?.style;
    return (
      style?.width === screen.layout?.style.width &&
      style?.height === screen.layout?.style.height &&
      !this.boundary(screen.parent)
    );
  }
  deferCoveredLayout(node: Element, rect: LayoutRect) {
    const screen = this.boundary(node);
    const work = screen && this.coveredWork?.screens.get(screen);
    if (!work?.ready) return false;
    const previous = work.layouts?.get(node);
    if (
      previous?.x === rect.x &&
      previous.y === rect.y &&
      previous.width === rect.width &&
      previous.height === rect.height
    )
      return false;
    (work.layouts ??= new Map()).set(node, rect);
    return true;
  }
  private prepareCoveredWork(screen: Element, work: CoveredWork) {
    work.pending = false;
    work.running = true;
    try {
      const layout = screen.layout;
      // A resized or nested cover needs its parent's ordinary constraints.
      const style = screen.props.layout?.style;
      if (
        !layout?.fixedSize ||
        (!work.revealing && (!screen.covered || !layout.hidden)) ||
        this.boundary(screen.parent) ||
        style?.width !== layout.style.width ||
        style?.height !== layout.style.height
      ) {
        if (work.revealing) {
          this.coveredWork?.screens.delete(screen);
          this.resume(screen);
          this.flush();
        }
        return;
      }
      RNR_PERF: this.trace(work.revealing ? "reveal-prepare-start" : "cover-prepare-start");
      const batch = (this.preparingCover = {
        screen,
        x: work.x,
        y: work.y,
        budget: 24,
        attachments: 24,
        revealing: work.revealing,
      });
      for (const node of screen.heldRemovals ?? []) {
        if (node.parent || !node.attached) {
          screen.heldRemovals!.delete(node);
          continue;
        }
        if (!prepareRemoval(node, batch, this.removed)) break;
        screen.heldRemovals!.delete(node);
        this.removed.push(node);
        if (!batch.budget) break;
      }

      for (const node of screen.heldNodes ?? []) {
        if (this.preparingCover.budget <= 0) {
          work.pending = true;
          break;
        }
        const flags = node === screen && !work.revealing ? node.heldFlags & ORDER : node.heldFlags;
        if (!flags) continue;
        node.heldFlags &= ~flags;
        if (!node.heldFlags) {
          screen.heldNodes!.delete(node);
          node.heldBy = undefined;
        }
        this.mark(node, flags);
      }
      if (this.dirty.length || this.removed.length) {
        this.flush();
        if (screen.covered && !work.ready) {
          work.ready = true;
          const wakeups = screen.collectionWakeups;
          screen.collectionWakeups = undefined;
          if (wakeups) for (const wake of wakeups) wake();
        }
      }
      if (screen.covered || work.revealing) {
        for (const node of screen.heldNodes ?? []) {
          if (work.revealing || node !== screen || node.heldFlags & ORDER) {
            work.pending = true;
            break;
          }
        }
        if (screen.heldRemovals?.size) work.pending = true;
      }
      RNR_PERF: this.trace(work.pending ? "cover-prepare-pending" : "cover-prepare-done");
      if (work.revealing && !work.pending) this.coveredWork?.screens.delete(screen);
    } catch (cause) {
      work.pending = false;
      work.ready = false;
      if (work.revealing) {
        this.preparingCover = undefined;
        this.coveredWork?.screens.delete(screen);
        this.resume(screen);
      }
      const error = cause instanceof Error ? cause : new Error(String(cause));
      if (this.options.onError?.(error, "recoverable") !== true)
        warnOnce("cover-preparation", "C03_COVER_PREPARATION", error.message);
    } finally {
      work.running = false;
      this.preparingCover = undefined;
    }
  }
  holdReply(node: Element) {
    const screen = this.coveredScreens && this.boundary(node);
    if (!screen) return false;
    this.hold(node, screen, FIELDS);
    return true;
  }
  private resume(screen: Element) {
    if (screen.collectionWakeups) {
      const wakeups = screen.collectionWakeups;
      screen.collectionWakeups = undefined;
      for (const wake of wakeups) wake();
    }
    const held = screen.heldNodes;
    screen.heldNodes = undefined;
    if (held)
      for (const node of held) {
        const flags = node.heldFlags;
        node.heldFlags = 0;
        node.heldBy = undefined;
        if (node.parent && node.attached) this.mark(node, flags);
      }
    if (screen.heldRemovals) {
      const older: Element[] = [];
      for (const node of screen.heldRemovals) if (!node.parent && node.attached) older.push(node);
      screen.heldRemovals = undefined;
      // This commit may also remove the parent they left while it was hidden.
      this.removed.unshift(...older);
    }
  }
  private resumeMoved(node: Element, screen: Element) {
    if (node.heldBy === screen) {
      screen.heldNodes?.delete(node);
      const flags = node.heldFlags;
      node.heldBy = undefined;
      node.heldFlags = 0;
      this.mark(node, flags);
    }
    for (const child of node.children)
      if (child.kind === "element" && child.attached) this.resumeMoved(child, screen);
  }
  private unlinkLayout(node: Element) {
    if (node.layout) {
      if (node.layout.parent) this.layout.remove(node.layout.parent, node.layout);
    } else if (node.props.layout?.paintWrapper) {
      for (const child of node.children) if (child.kind === "element") this.unlinkLayout(child);
    }
  }
  private parkMoves() {
    for (const node of this.crossing!) {
      const screen = this.boundary(node.parent);
      if (!screen || !node.nativeParent || this.boundary(node.nativeParent) === screen) continue;
      // Its former visible parent must lose it in this turn. The destination
      // can still be virtual under a never-shown screen. Keep the native handle
      // under the screen until its real parent is materialized on reveal.
      this.unlinkLayout(node);
      node.layoutOwner?.paintChildren?.delete(node);
      this.hold(node, screen, FIELDS);
      this.orders.push({ parent: screen, node });
      node.nativeIndex = -1;
    }
    this.crossing = undefined;
  }
  private setCovered(node: Element, covered: boolean) {
    node.covered = covered;
    this.coveredScreens += covered ? 1 : -1;
    this.coverEpoch++;
    if (covered && node.ref) this.coverChanged = true;
    node.covering = covered;
    const work = this.coveredWork?.screens.get(node);
    if (covered) {
      node.lastVisibleRect = node.rect;
      if (!this.raw && node.ref && node.layout?.fixedSize) {
        const { absoluteX: x, absoluteY: y } = node.layout;
        if (work?.revealing) {
          Object.assign(work, { x, y, revealing: false });
        } else {
          this.coveredWork ??= {
            scene: this,
            screens: new Map(),
            prepare: this.prepareCoveredWork.bind(this),
          };
          this.coveredWork.screens.set(node, { x, y, pending: false });
        }
      }
    } else {
      // Reveal can happen before the first preparation turn. Release the
      // waiting lists now so partial preparation cannot strand their work.
      if (node.collectionWakeups) {
        const wakeups = node.collectionWakeups;
        node.collectionWakeups = undefined;
        for (const wake of wakeups) wake();
      }
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        console.log(
          "RNR_T direct-reveal" +
            " held=" +
            (node.heldNodes?.size ?? 0) +
            " removals=" +
            (node.heldRemovals?.size ?? 0) +
            " pending=" +
            !!work?.pending +
            " collection=" +
            !!work?.collection +
            " ready=" +
            !!work?.ready +
            " " +
            Date.now(),
        );
      const layouts = work?.layouts;
      if (layouts) {
        const reveal = (this.revealedLayouts ??= []);
        for (const layout of layouts.keys()) reveal.push(layout);
      }
      const style = node.props.layout?.style;
      if (
        work &&
        (work.pending || work.running) &&
        node.ref &&
        node.layout?.fixedSize &&
        style?.width === node.layout.style.width &&
        style?.height === node.layout.style.height &&
        !this.boundary(node.parent) &&
        !node.heldRemovals?.size &&
        (work.collection || work.ready)
      ) {
        // The focus target and the already prepared children keep their native
        // handles. The unfinished structural work retains its timer budget.
        work.revealing = true;
        work.layouts = undefined;
        const flags = node.heldFlags & ~ORDER;
        node.heldFlags &= ORDER;
        if (!node.heldFlags) {
          node.heldBy = undefined;
          node.heldNodes?.delete(node);
        }
        this.mark(node, flags);
        scheduleCoveredWork(this.coveredWork!);
        return;
      }
      const queue = this.coveredWork;
      if (
        queue?.screens.delete(node) &&
        !queue.screens.size &&
        (queue.timer !== undefined || queue.resumeOnInput)
      )
        cancelCoveredWork(queue);
      this.resume(node);
    }
  }
  private visibleFlags(node: Element, flags: number) {
    if (node.coverEpoch !== this.coverEpoch) {
      const parent = node.parent;
      node.coveredAncestor = parent?.covered
        ? parent
        : parent?.coverEpoch === this.coverEpoch
          ? parent.coveredAncestor
          : this.boundary(parent);
      node.coverEpoch = this.coverEpoch;
    }
    const screen = node.coveredAncestor;
    const preparation = this.preparingCover;
    if (
      preparation &&
      preparation.screen === (screen ?? node) &&
      (preparation.budget > 0 || node.flags)
    ) {
      if (!node.flags) preparation.budget--;
      if (screen) return flags;
      if (flags & ~ORDER) this.hold(node, node, flags & ~ORDER);
      return flags & ORDER;
    }
    if (screen || (node.covered && !node.covering)) {
      this.hold(node, screen || node, flags);
      return 0;
    }
    if (node.covered && flags & ORDER) {
      this.hold(node, node, ORDER);
      return flags & ~ORDER;
    }
    return flags;
  }
  private partitionMarks() {
    // Child mutations can arrive before the React mutation covering their parent.
    let write = 0;
    for (const node of this.dirty) {
      if (
        node !== this.root &&
        (node.coverEpoch !== this.coverEpoch || node.coveredAncestor || node.covered)
      )
        node.flags = this.visibleFlags(node, node.flags);
      if (node.flags) this.dirty[write++] = node;
    }
    this.dirty.length = write;
    write = 0;
    for (const node of this.fieldNodes) if (node.flags & FIELDS) this.fieldNodes[write++] = node;
    this.fieldNodes.length = write;
  }
  mark(node: Element, flags: number) {
    // A second reason to visit this node may change its geometry too.
    if (node.opacityOnly !== undefined) node.opacityOnly = undefined;
    if (!node.attached || (node.flags & flags) === flags) return;
    const preparation = this.preparingCover;
    if (preparation?.revealing) {
      let owner: Element | undefined = node;
      while (owner && owner !== preparation.screen) owner = owner.parent;
      if (owner && !node.flags) {
        if (!preparation.budget) {
          this.hold(node, owner, flags);
          return;
        }
        preparation.budget--;
      }
    } else if (node.heldBy && this.coveredWork?.screens.get(node.heldBy)?.revealing) {
      // Ordinary visible commits can update prepared handles. An unfinished
      // node or order still belongs to the bounded continuation.
      const held = node.ref || node.layoutOnly ? flags & node.heldFlags & ORDER : flags;
      if (held) {
        this.hold(node, node.heldBy, held);
        flags &= ~held;
        if (!flags) return;
      }
    }
    if (
      this.coveredScreens &&
      node !== this.root &&
      (node.coverEpoch !== this.coverEpoch || node.coveredAncestor || node.covered) &&
      !(flags = this.visibleFlags(node, flags))
    )
      return;
    if (!node.flags) this.dirty.push(node);
    const newFields = flags & FIELDS && !(node.flags & FIELDS);
    node.flags |= flags;
    if (node.layoutOnly && node.parent && flags & ORDER) this.mark(node.parent, ORDER);
    if (newFields) {
      this.fieldNodes.push(node);
      if (node.layoutOnly)
        for (const child of node.children) if (child.kind === "element") this.mark(child, FIELDS);
      if (node.scaledLabelClips)
        for (const label of node.scaledLabelClips)
          if (!(label.flags & FIELDS)) this.mark(label, FIELDS);
    }
  }
  create(type: string, props: SceneElementProps) {
    const node = createSceneElement(this, type, props);
    if (props.backgroundFields) this.background(node);
    return node;
  }
  private background(node: Element) {
    const fields = node.props.backgroundFields;
    const bg = node.background;
    if (fields && bg) this.update(bg, { fields, layout: plainBackgroundLayout });
    else if (fields) {
      const child = createSceneElement(this, "rectangle", {
        fields,
        layout: plainBackgroundLayout,
      });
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
  private repaintSymbolLabels(parent: Element, symbol: Element) {
    // SymbolView can fill a fixed-size box after the adjacent label commits.
    for (const row of [parent, parent.parent]) {
      const style = row?.props.layout?.style;
      if (
        !row ||
        style?.flexDirection !== "row" ||
        style.alignItems !== "center" ||
        style.justifyContent !== "center"
      )
        continue;
      for (const label of row.children)
        if (
          label.kind === "element" &&
          label.type === "label" &&
          label !== symbol &&
          typeof label.style.lineHeight === "number"
        )
          this.mark(label, FIELDS);
    }
  }
  insert(parent: Element, child: Child, before?: Child) {
    if (child === before) return;
    const heldBy = child.kind === "element" ? child.heldBy : undefined;
    const revealOwner =
      heldBy && this.coveredWork?.screens.get(heldBy)?.revealing ? heldBy : undefined;
    const oldScreen =
      child.kind === "element" &&
      child.attached &&
      (revealOwner || (this.coveredScreens && this.boundary(child.nativeParent)));
    const movedScroll = child.kind === "element" && child.scrollLayers && child.parent !== parent;
    if (child.parent) this.remove(child.parent, child);
    const at = before ? parent.children.indexOf(before) : -1;
    if (at < 0) parent.children.push(child);
    else parent.children.splice(at, 0, child);
    child.parent = parent;
    if (
      child.kind === "element" &&
      child.type === "label" &&
      typeof child.props.layout?.style?.fontFamily === "string" &&
      child.props.layout.style.fontFamily.startsWith("MaterialSymbols_")
    )
      this.repaintSymbolLabels(parent, child);
    if (movedScroll && child.kind === "element") reparentScrolls(child);
    if (child.kind === "element" && child.attached) {
      (this.crossing ??= new Set()).add(child);
      if (this.coveredScreens) this.coverEpoch++;
      if (oldScreen) {
        let owner: Element | undefined = revealOwner ? parent : this.boundary(parent);
        if (revealOwner) while (owner && owner !== revealOwner) owner = owner.parent;
        if (oldScreen !== owner) {
          this.resumeMoved(child, oldScreen);
          if (oldScreen.heldRemovals) {
            const older: Element[] = [];
            for (const removed of oldScreen.heldRemovals) {
              for (let at = removed.nativeParent; at; at = at.nativeParent)
                if (at === child) {
                  older.push(removed);
                  oldScreen.heldRemovals.delete(removed);
                  break;
                }
            }
            this.removed.unshift(...older);
          }
        }
      }
    }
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
    if (
      child.kind === "element" &&
      child.type === "label" &&
      typeof child.props.layout?.style?.fontFamily === "string" &&
      child.props.layout.style.fontFamily.startsWith("MaterialSymbols_")
    )
      this.repaintSymbolLabels(parent, child);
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
    if (!parent) return;
    if (!parent.labelView && (this.raw || parent.attached)) this.mark(parent, ORDER);
    else this.ownerOfText(parent);
  }
  update(node: Element, props: SceneElementProps) {
    const old = node.props;
    if (
      node.earlyFields?.has("color") &&
      !node.flags &&
      !node.uncertainFields &&
      !props.events &&
      !old.events &&
      !props.backgroundFields &&
      !old.backgroundFields &&
      props.fields &&
      old.fields &&
      Object.keys(props.fields).length === 1 &&
      Object.keys(old.fields).length === 1 &&
      typeof props.fields.color === "string" &&
      props.fields.color === node.applied.color &&
      ((old.layout === plainBackgroundLayout && props.layout === plainBackgroundLayout) ||
        // A fixed border has four generated rectangles. Acknowledging an
        // early color must still leave a changed thickness to the field walk.
        (node.type === "rectangle" &&
          !node.overrides &&
          isGenerated(old.fields) &&
          isGenerated(props.fields) &&
          old.layout?.thickness !== undefined &&
          sameLayout(
            old.layout as ComparableLayout,
            props.layout as ComparableLayout,
            node.styleCapture,
            node.radiusCapture,
          )))
    ) {
      node.earlyFields.delete("color");
      node.props = props;
      return;
    }
    // A host component often changes just its style. Stable generated fields
    // and event identities need no property-by-property comparison.
    const stableBags =
      old.events === props.events &&
      old.fields === props.fields &&
      (!old.fields || generatedFields.has(old.fields) || Object.isFrozen(old.fields)) &&
      old.backgroundFields === props.backgroundFields &&
      (!old.backgroundFields ||
        generatedFields.has(old.backgroundFields) ||
        Object.isFrozen(old.backgroundFields));
    const equal = stableBags
      ? sameLayout(
          old.layout as ComparableLayout,
          props.layout as ComparableLayout,
          node.styleCapture,
          node.radiusCapture,
        )
      : // A focus fill can swap two generated rectangles. Different scalar
        // colors already prove the fields differ, regardless of the layout.
        !(
          typeof old.fields?.color === "string" &&
          typeof props.fields?.color === "string" &&
          old.fields.color !== props.fields.color
        ) && sameHostProps(old, props, node.styleCapture, node.radiusCapture, isGenerated);
    node.props = props;
    const style = props.layout?.style;
    const radiusStyle = props.layout?.radiusStyle;
    if (
      node.attached &&
      old.layout !== props.layout &&
      ((style && authoredStyles.has(style)) || (radiusStyle && authoredStyles.has(radiusStyle)))
    )
      (this.styleOwners ??= new Set()).add(node);
    if (equal) return;
    if (this.raw) return this.updateRaw(node, props);
    if (
      node.layoutOnly &&
      ((old.layout?.layoutOnlyPadding && !props.layout?.layoutOnlyPadding) ||
        (old.layout?.layoutOnlyRoundedClip && !props.layout?.layoutOnlyRoundedClip))
    ) {
      // A View that gains observable native fields must own its existing children.
      node.layoutOnly = undefined;
      node.nativeParent = undefined;
      this.mark(node, FIELDS | ORDER);
      if (node.parent) this.mark(node.parent, ORDER);
      for (const child of node.children) if (child.kind === "element") this.mark(child, FIELDS);
    }
    // A plain Group fading in place has no derived paint to rebuild. Keep
    // transaction ordering, publication, accessibility and repaint handling.
    const fade =
      node.type === "group" &&
      node.ref &&
      node.attached &&
      !node.layoutOnly &&
      !node.hidden &&
      !node.covered &&
      !node.heldBy &&
      !node.earlyFields &&
      !node.background &&
      !props.backgroundFields &&
      (!props.fields ||
        (old.fields === props.fields &&
          isGenerated(props.fields) &&
          !("opacity" in props.fields))) &&
      !props.layout?.resource &&
      typeof style?.opacity === "number" &&
      style.opacity !== node.applied.opacity;
    // A native focus batch may have already issued exactly this opacity.
    // Verify everything outside it against the accepted prop snapshot before
    // acknowledging the write. Layout, references and other field changes still
    // use the ordinary commit, including a simultaneous resize or reparent.
    if (
      !node.overrides &&
      (fade || node.earlyFields?.has("opacity")) &&
      !node.flags &&
      !node.uncertainFields &&
      (node.type === "group" || props.layout?.roundedSurfaceRect) &&
      node.styleCapture &&
      style &&
      typeof style.opacity === "number" &&
      (fade || Object.is(style.opacity, node.applied.opacity)) &&
      sameStyle(style, node.styleCapture, exceptOpacity)
    ) {
      const captured = captureStyleOf(style);
      const previous = Object.assign({}, old, { layout: Object.assign({}, old.layout, { style }) });
      if (sameHostProps(previous, props, captured, node.radiusCapture, isGenerated)) {
        if (fade) {
          this.mark(node, FIELDS);
          if (node.flags === FIELDS) node.opacityOnly = style.opacity;
        } else node.earlyFields!.delete("opacity");
        node.style = style;
        node.styleCapture = captured;
        return;
      }
    }
    if (node.attached && !!old.layout?.scrollTranslation !== !!props.layout?.scrollTranslation) {
      if (node.scrollPath) forgetScroll(node);
      if (props.layout?.scrollTranslation) indexScroll(node);
    }
    if (
      node.scrollLayers &&
      ((node.styleCapture?.values.alignItems === "baseline") !==
        (style?.alignItems === "baseline") ||
        (node.styleCapture?.values.alignSelf === "baseline") !== (style?.alignSelf === "baseline"))
    )
      alignScrolls(node);
    const covered = props.layout?.style?.display === "none";
    if (node.attached && node.covered !== covered) this.setCovered(node, covered);
    const textChanged =
      node.labelView &&
      (old.layout?.scalarText !== props.layout?.scalarText ||
        old.layout?.ellipsizeMode !== props.layout?.ellipsizeMode ||
        old.layout?.numberOfLines !== props.layout?.numberOfLines ||
        old.fields?.text !== props.fields?.text ||
        (node.richText && !sameCapturedValue(style?.color, node.styleCapture?.values.color)) ||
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
    if (oldZ !== props.layout?.style?.zIndex && node.parent && !node.parent.labelView)
      this.mark(node.parent, ORDER);
    if (node.background || props.backgroundFields) this.background(node);
    if (!node.attached) {
      this.ownerOfText(node);
      return;
    }
    this.mark(node, FIELDS | STYLE | (textChanged ? TEXT : 0));
  }
  private updateRaw(node: Element, props: SceneElementProps) {
    if (
      node.styleCapture?.values.zIndex !== props.layout?.style?.zIndex &&
      node.parent &&
      !node.parent.labelView
    )
      this.mark(node.parent, ORDER);
    node.styleCapture = captureStyleOf(props.layout?.style);
    node.radiusCapture = captureStyleOf(props.layout?.radiusStyle);
    if (node.background || props.backgroundFields) this.background(node);
    this.ownerOfText(node);
    this.mark(node, FIELDS);
  }

  private attach(parent: Element, node: Element) {
    if (this.raw) {
      if (!node.attached) {
        node.attached = true;
        node.rect = rawBox;
        this.mark(node, FIELDS | (node.children.length && !node.labelView ? ORDER : 0));
      }
      return;
    }
    let nativeParent: Element | undefined = parent;
    while (nativeParent?.layoutOnly) {
      if (
        node.layoutOnly &&
        node.props.layout?.layoutOnlyRoundedClip &&
        nativeParent.props.layout?.layoutOnlyMaskGate
      ) {
        // Hide the inner view as the outer bitmap loads, without stopping the
        // inner MaskGroup from decoding its own bitmap.
        node.layoutOnly = undefined;
        if (node.attached) {
          node.nativeParent = undefined;
          this.mark(node, FIELDS | ORDER);
          this.mark(parent, ORDER);
          for (const child of node.children) if (child.kind === "element") this.mark(child, FIELDS);
        }
      }
      nativeParent = nativeParent.parent;
    }
    const owner = parent.layout ? parent : parent.layoutOwner!;
    const newOwner = node.layoutOwner !== owner;
    if (newOwner) {
      node.layoutOwner?.paintChildren?.delete(node);
      node.layoutOwner = owner;
    }
    if (node.attached) {
      if (newOwner || node.nativeParent !== nativeParent) {
        if (node.nativeParent && node.nativeParent !== nativeParent) {
          reparentMasks(node);
          if (node.displayTextNodes) reparentDisplayText(node);
        }
        if (newOwner && node.props.layout?.paintWrapper) this.mark(node, ORDER);
        if (!node.layout) (owner.paintChildren ??= new Set()).add(node);
        this.mark(node, FIELDS);
      }
      return;
    }
    node.attached = true;
    const props = node.props.layout;
    const style = props?.style;
    // Virtual list spacers only contribute layout and focus extents. Keep
    // native anchors when preparing a screen in batches so an early reveal
    // sees the same insertion order and amount of prepared content.
    if (!this.preparingCover && style && collectionSpace in style) node.layoutOnly = true;
    const radiusStyle = props?.radiusStyle;
    if (
      (style && authoredStyles.has(style)) ||
      (radiusStyle && authoredStyles.has(radiusStyle)) ||
      (node.labelView && node.children.length)
    )
      (this.styleOwners ??= new Set()).add(node);
    if (node.labelView) this.labelsWithExternalMetrics?.add(node);
    if (this.coveredScreens && parent.coverEpoch === this.coverEpoch) {
      node.coverEpoch = this.coverEpoch;
      node.coveredAncestor = parent.covered ? parent : parent.coveredAncestor;
    }
    if (node.props.layout?.style?.display === "none") this.setCovered(node, true);
    if (node.props.layout?.scrollTranslation) indexScroll(node);
    if (node.type === "maskGroup") registerMask(node);
    if ((node.richText || node.type === "label") && this.displayResolution) indexDisplayText(node);
    if (props?.decoration || props?.resource || props?.paintWrapper)
      (owner.paintChildren ??= new Set()).add(node);
    else {
      node.layout = this.layout.create() as OwnedLayout;
      node.layout.element = node;
    }
    if (this.pendingOverrides && props?.view) {
      node.overrides = this.pendingOverrides.get(props.view);
      if (node.overrides) {
        this.pendingOverrides.delete(props.view);
        (this.overridden ??= new Set()).add(node);
      }
    }
    const needsStyle =
      node.overrides || props?.style || (node.labelView && node.type !== node.nativeType);
    this.mark(
      node,
      FIELDS |
        (needsStyle ? STYLE : 0) |
        TEXT |
        (node.children.length && !node.labelView ? ORDER : 0),
    );
  }
  private structure(parent: Element) {
    for (const child of parent.children) {
      if (child.kind === "text") {
        if (child.text.trim())
          throw new RokuHostError(
            "RAW_TEXT",
            this.raw ? "Scene text must be inside a label" : "Scene text must be inside a Label",
          );
      } else {
        const preparation = this.preparingCover;
        if (
          !preparation &&
          !child.attached &&
          parent.heldFlags & ORDER &&
          parent.heldBy &&
          this.coveredWork?.screens.get(parent.heldBy)?.revealing
        )
          continue;
        if (preparation && !child.attached) {
          if (!preparation.attachments) {
            this.hold(parent, preparation.screen, ORDER);
            break;
          }
          preparation.attachments--;
        }
        this.attach(parent, child);
      }
    }
    if (this.raw) return;
    const owner = parent.layout ? parent : parent.layoutOwner!;
    if (!owner.orderLayout) {
      owner.orderLayout = true;
      this.layoutOrders.push(owner);
    }
  }
  private prepareNativeOrder(parent: Element): Element[] {
    const children: Element[] = [];
    let stacked = false;
    let borderIndex = parent.background ? 1 : 0;
    for (const child of parent.children) {
      if (child.kind !== "element" || !child.rect) continue;
      // A covered batch may have laid out a sibling whose native fields are
      // still queued. It becomes an insertion anchor once its handle exists.
      if (
        !child.layoutOnly &&
        !child.ref &&
        !child.pendingFields &&
        (this.preparingCover ||
          (child.heldBy && this.coveredWork?.screens.get(child.heldBy)?.revealing))
      )
        continue;
      const props: PaintElementProps = child.props;
      if (props.layout?.behindContent) children.splice(borderIndex++, 0, child);
      else children.push(child);
      if (child.props.layout?.style?.zIndex) stacked = true;
    }
    if (stacked)
      children.sort(
        (a, b) =>
          Number(a.props.layout?.style?.zIndex ?? 0) - Number(b.props.layout?.style?.zIndex ?? 0),
      );
    const nativeParent = parent.layoutOnly ? parent.nativeParent : parent;
    let flattened: Element[] | undefined;
    // Keep the order within each cell before expanding it into its scroll
    // parent, so a child's zIndex still applies only within that cell.
    for (let index = 0; index < children.length; index++) {
      const child = children[index];
      if (!child.layoutOnly) flattened?.push(child);
      else {
        child.nativeParent = nativeParent;
        flattened ??= children.slice(0, index);
        for (const content of this.prepareNativeOrder(child)) flattened.push(content);
      }
    }
    const wanted = flattened ?? children;
    if (parent.layoutOnly) return wanted;
    // Mounts, removals and ordinary inserts need no scratch arrays. Only a
    // change in relative order can require moving an existing sibling.
    const start = this.orders.length;
    let maxIndex = Infinity;
    for (let i = wanted.length - 1; i >= 0; i--) {
      const node = wanted[i];
      if (node.nativeParent !== parent || node.nativeIndex < 0)
        this.orders.push({ parent, node, before: wanted[i + 1] });
      else if (node.nativeIndex < maxIndex) maxIndex = node.nativeIndex;
      else {
        // Plan this parent again, including any inserts already queued for it.
        this.orders.length = start;
        const previous = wanted.map((child) =>
          child.nativeParent === parent ? child.nativeIndex : -1,
        );
        for (const at of siblingMoves(previous))
          this.orders.push({ parent, node: wanted[at], before: wanted[at + 1] });
        break;
      }
    }
    parent.pendingOrder = wanted;
    return wanted;
  }
  private orderLayout(owner: Element) {
    const layout = owner.layout!;
    let index = 0;
    let reordered: OwnedLayout[] | undefined;
    const collect = (parent: Element) => {
      for (const child of parent.children) {
        if (child.kind !== "element") continue;
        const node = child.layout;
        if (node) {
          // Keep mounts and ordinary inserts on the single-pass path. Collect
          // the remaining siblings only when an existing child is out of order.
          if (reordered) reordered.push(node);
          else if (layout.children[index] === node) index++;
          else if (node.parent === layout) reordered = [node];
          else this.layout.insert(layout, node, index++);
        } else if (child.props.layout?.paintWrapper) collect(child);
      }
    };
    collect(owner);
    if (reordered) this.layout.reorder(layout, index, reordered);
  }
  private detach(node: Element, retiringParent?: OwnedLayout) {
    if (this.coveredWork?.screens.size && node.props.layout?.onLayout) {
      const screen = this.boundary(node.parent ?? node.nativeParent);
      if (screen) this.coveredWork.screens.get(screen)?.layouts?.delete(node);
    }
    if (node.heldBy) node.heldBy.heldNodes?.delete(node);
    node.heldBy = undefined;
    node.heldFlags = 0;
    const queue = this.coveredWork;
    if (
      queue?.screens.delete(node) &&
      !queue.screens.size &&
      (queue.timer !== undefined || queue.resumeOnInput)
    )
      cancelCoveredWork(queue);
    if (node.covered) {
      node.covered = false;
      this.coveredScreens--;
      this.coverEpoch++;
    }
    if (node.heldRemovals) {
      for (const removed of node.heldRemovals)
        if (!removed.parent && removed.attached) this.detach(removed);
      node.heldRemovals = undefined;
    }
    // Do not add optional fields to a whole subtree while retiring it.
    if (node.heldNodes) node.heldNodes = undefined;
    if (node.collectionWakeups) node.collectionWakeups = undefined;
    if (node.overrides) {
      node.overrides = undefined;
      this.overridden?.delete(node);
    }
    retireBitmap(node);
    this.labelsWithExternalMetrics?.delete(node);
    this.styleOwners?.delete(node);
    if (node.scrollPath) forgetScroll(node);
    if (node.maskPath) unregisterMask(node);
    if (node.displayTextPath) forgetDisplayText(node);
    if (node.maskPaint?.pending) node.maskPaint.pending.node = undefined;
    node.attached = false;
    for (const child of node.children) {
      if (child.kind !== "element" || !child.attached) continue;
      if (node.layoutOnly && child.ref && child.nativeParent?.attached) this.removed.push(child);
      this.detach(child, node.layout ?? retiringParent);
    }
    if (node.layout) {
      // Unlink each retiring layout subtree once. Paint wrappers can
      // skip a level and a retained child may have changed owners.
      if (!retiringParent || node.layout.parent !== retiringParent)
        this.layout.destroy(node.layout);
      node.layout = undefined;
    }
    node.layoutOwner?.paintChildren?.delete(node);
    node.orderLayout = false;
    if (node.ref && (node.type === "video" || node.type === "audio" || node.type === "soundEffect"))
      (this.stopping ??= []).push(node);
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
          " baselineSolves=" +
          (phase === "commit-start" ? 0 : this.layout.baselineSolves) +
          " " +
          Date.now(),
      );
  }

  refreshAuthoredStyles() {
    // Plain objects give no mutation signal. Inspect only their live owners
    // on explicit refresh, and feed changed inputs through normal host updates.
    for (const owner of this.styleOwners ?? []) this.refreshStyle(owner);
  }

  private refreshStyle(node: Element) {
    const layout = node.props.layout as ComparableLayout;
    const style = layout?.style;
    const radiusStyle = layout?.radiusStyle;
    if (
      ((style && authoredStyles.has(style)) || (radiusStyle && authoredStyles.has(radiusStyle))) &&
      !sameLayout(layout, layout, node.styleCapture, node.radiusCapture)
    )
      this.update(node, node.props);
    // Nested Text is virtual. Its owning native Label is marked by update().
    if (node.labelView || !node.attached)
      for (const child of node.children)
        if (child.kind === "element" && !child.attached) this.refreshStyle(child);
  }

  invalidateExternalMetrics() {
    if (this.labelsWithExternalMetrics)
      for (const node of this.labelsWithExternalMetrics) this.mark(node, FIELDS | TEXT);
  }

  flush(reactCommit = false) {
    this.beforeFlush?.();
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
    if (this.coverChanged && this.coveredScreens) this.partitionMarks();
    this.coverChanged = false;
    // A pending batch may have started before the list was covered.
    // Decide after all mutations, including a scroll in the reveal commit.
    // Recheck until the last trailing cell is ready.
    const queue = this.coveredWork;
    if (!this.preparingCover && queue?.screens.size) {
      for (const [screen, work] of queue.screens) {
        if (!work.revealing || work.collection || onlyTrailingCells(screen)) continue;
        queue.screens.delete(screen);
        this.resume(screen);
      }
      if (!queue.screens.size && (queue.timer !== undefined || queue.resumeOnInput))
        cancelCoveredWork(queue);
    }
    // React can move a retained subtree and retire its old parent in one commit.
    // Release the old Yoga parent link before recursively destroying that owner.
    if (this.crossing && this.removed.length)
      for (const node of this.crossing) {
        if (node.nativeParent !== node.parent) this.unlinkLayout(node);
      }
    for (const node of this.removed)
      if (!node.parent && node.attached) {
        const screen = this.coveredScreens && this.boundary(node.nativeParent);
        if (screen && screen !== this.preparingCover?.screen)
          (screen.heldRemovals ??= new Set()).add(node);
        else this.detach(node);
      }
    for (const node of this.dirty) {
      if (!node.attached) continue;
      if (node.flags & TEXT && (node.props.layout?.textRaster || node.richText))
        node.rasterRevision++;
      if (node.flags & STYLE) {
        setStyle(node);
        if (node.displayTextNodes) updateDisplayTextTransform(node);
        if (node.layout) {
          const scroll = node.scrollByYoga && node.props.layout?.scrollTranslation;
          const style = node.hidden ? { ...node.style, display: "none" as const } : node.style;
          this.layout.updateStyle(
            node.layout,
            scroll && (scroll[0] || scroll[1]) ? baselineScrollStyle(style, scroll) : style,
          );
        }
      }
      if (
        (node.flags & TEXT || (this.display && node.flags & STYLE)) &&
        node.layout &&
        node.labelView
      ) {
        if (node.flags & TEXT) node.measured = undefined;
        // Yoga rounds a measured leaf outward for glyph ink. An explicitly
        // sized Label owns an ordinary layout box and its siblings share its edge.
        if (this.display && node.layout.fixedSize) {
          if (node.layout.measure) this.layout.clearMeasure(node.layout);
        } else if (!node.layout.measure) {
          this.layout.setMeasure(node.layout, labelMeasure(this, node));
        } else if (node.flags & TEXT && !node.layout.fixedSize) {
          // A fixed Label keeps its Yoga box when the text changes. Fields
          // measure the new text against that box in this same commit.
          this.layout.markTextDirty(node.layout, !node.richText);
        }
      }
      if (node.flags & ORDER) this.structure(node);
    }
    const moved = this.crossing;
    if (moved) this.parkMoves();
    for (const owner of this.layoutOrders) {
      if (owner.attached && owner.orderLayout) this.orderLayout(owner);
      owner.orderLayout = false;
    }
    this.layoutOrders.length = 0;
    RNR_PERF: this.trace("structure-done");
    const tracing = typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__;
    const started = tracing ? Date.now() : 0;
    const warming = this.preparingCover;
    const movedNodes = this.raw
      ? []
      : (this.layout.calculate(
          warming && !warming.revealing
            ? { node: warming.screen.layout!, x: warming.x, y: warming.y }
            : undefined,
        ) as readonly OwnedLayout[]);
    if (tracing && this.layout.calculations !== solves)
      console.log("RNR_COST yoga " + started + " " + Date.now());
    for (const moved of movedNodes) {
      const node = moved.element ?? this.root;
      const rect = moved.rect!;
      const oldSize = node.lastVisibleRect ?? node.rect;
      if (!node.covered && (rect.width !== oldSize?.width || rect.height !== oldSize?.height)) {
        if (node.paintChildren) for (const child of node.paintChildren) this.mark(child, FIELDS);
      }
      if (node.relativeMasks && !node.covered) invalidateMasks(node);
      if (!node.covered) node.lastVisibleRect = undefined;
      node.rect = rect;
      if (node !== this.root) this.mark(node, FIELDS);
    }
    this.lastSolves = this.layout.calculations - solves;
    RNR_PERF: this.trace("yoga-done");
    this.beforeFields?.(this.fieldNodes, this.retiring, moved);
    if (this.raw && (!reactCommit || this.dirty.length || this.retiring.length))
      this.raw.prepare(this, reactCommit);
    let derivedStructure = false;
    let creatingComposedMask = false;
    for (const node of this.fieldNodes) {
      this.visits++;
      if (node.compact && !node.props.layout?.compactPaint) derivedStructure = true;
      if (!node.attached || node === this.root) continue;
      if (!node.layout && node.layoutOwner?.rect)
        node.rect = paintRect(node, node.layoutOwner.rect);
      if (!node.rect) continue;
      if (warming && node.heldFlags & STYLE) {
        this.hold(node, warming.screen, FIELDS);
        continue;
      }
      if (!node.ref && node.parent && !node.layoutOnly) {
        this.mark(node.parent, ORDER);
        if (this.preparingCover && node.children.length && !node.labelView) this.mark(node, ORDER);
        this.creating.push(node);
        if (node.type === "maskGroup" && node.props.layout?.composedMask)
          creatingComposedMask = true;
      }
      node.pendingFields =
        node.opacityOnly !== undefined &&
        node.flags === FIELDS &&
        !node.uncertainFields &&
        !node.overrides
          ? [{ key: "opacity", value: node.opacityOnly, remove: false }]
          : this.raw
            ? this.raw.changes(node)
            : fieldsFor(node, this.fonts);
      node.opacityOnly = undefined;
      this.writes += node.pendingFields.length;
      if (node.lines?.structural) derivedStructure = true;
    }
    // The new subtree is discovered parent-first. Populate each composed
    // mask's native subtree while it is detached, keeping each sibling list
    // in its usual insertion order.
    if (creatingComposedMask) this.dirty.reverse();
    for (const parent of this.dirty)
      if (parent.attached && !parent.layoutOnly && parent.flags & ORDER)
        this.prepareNativeOrder(parent);
    if (creatingComposedMask) this.dirty.reverse();
    this.writes += this.stopping?.length ?? 0;
    this.lastStructural = !!(this.orders.length || this.retiring.length || derivedStructure);
    if (reactCommit && this.creating.length && this.foregroundDefaultPending) {
      this.foregroundDefaultPending = false;
      RNR_PERF: this.trace("foreground-data-committed");
    }
    if (reactCommit && this.retiring.length && this.creating.length) {
      const oldFocus = this.options.input?.lastFocusedID;
      if (oldFocus) {
        let retiredFocus = false;
        for (const node of this.retiring) {
          if (node.applied.id !== oldFocus) continue;
          retiredFocus = true;
          break;
        }
        if (retiredFocus) {
          for (const node of this.creating) {
            if ((node.props.fields?.focusable ?? node.props.layout?.focusable) !== true) continue;
            this.foregroundDefaultPending = true;
            RNR_PERF: this.trace("foreground-data-reserved");
            break;
          }
        }
      }
    }
    if (this.beforeIssue) this.beforeIssue(this.fieldNodes);
    RNR_PERF: this.trace("fields-done");
    const issued = this.dirty.length > 0 || this.retiring.length > 0;
    if (issued) {
      if (this.confirmingEarly && !this.writes && !this.lastStructural && !this.creating.length) {
        // The previous focus batch already issued every paint field. Event
        // listeners read current props, and deferred focus retries on publication.
        for (const node of this.dirty)
          if (node.attached && node.ref && node.props.events !== node.lastEvents) syncEvents(node);
        this.releaseRetiredLeases();
      } else this.port.batch(() => this.issue());
    }
    this.confirmingEarly = false;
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
    const afterPublication = this.published?.(this.dirty, this.retiring);
    for (const node of this.dirty) {
      if (node.attached && node.ref && node.systemFit && !node.systemFit.started)
        startSystemFit(node, node.systemFit);
      if (node.attached && node.ref && node.bitmap && !node.bitmap.started)
        startBitmap(node, node.bitmap);
      node.covering = false;
      node.flags = 0;
      node.pendingFields = undefined;
      if (node.uncertainFields && !node.earlyFields) node.uncertainFields = undefined;
      node.pendingOrder = undefined;
    }
    if (issued && typeof __DEV__ !== "undefined" && __DEV__)
      checkRoundedBudget(this, this.creating, this.retiring);
    this.fieldNodes.length =
      this.dirty.length =
      this.removed.length =
      this.retiring.length =
      this.orders.length =
        0;
    // Releasing a held press can run user code and synchronously render again.
    // The new commit must begin with empty work lists and the current placements.
    this.preparingCover = undefined;
    afterPublication?.();
    this.options.textRaster?.resumeQueued?.();
    RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      performanceTrace(this.port).checkpoint("commit");
  }

  private issue() {
    let starting: Element[] | undefined;
    const repaint = this.maskRepaint;
    for (const node of this.creating) {
      node.ref =
        !this.raw && node.props.layout?.textRaster && this.port.createBitmapLabel
          ? this.port.createBitmapLabel()
          : this.port.create(node.nativeType);
      if (!this.raw && this.port.setInitial) node.flags |= INITIAL_FIELDS;
      // Allocate each physical corner chain together before a descendant claims
      // its first MaskGroup. Native creation order preserves nested clip ownership.
      if (node.compact && node.props.layout?.compactPaint)
        node.compact.allocate(node, node.props.layout.compactPaint);
    }
    for (const node of this.dirty) {
      if (!node.attached || node === this.root) continue;
      if (node.layoutOnly) {
        for (const { key, value, remove } of node.pendingFields ?? []) {
          if (remove) delete node.applied[key];
          else node.applied[key] = value;
        }
        if (repaint && (node.maskPaint || node.props.layout?.maskReadiness === true))
          repaint.sync(node);
        continue;
      }
      if (!node.ref) continue;
      if (
        node.bitmap &&
        !node.bitmap.started &&
        (node.bitmap.kind === "text" || this.options.textRaster?.resumeQueued) &&
        canAcquireForCommit(this.options.textRaster)
      )
        (starting ??= []).push(node);
      // A retry may see a partially written handle. Only the first attempt
      // can rely on the platform defaults, even before the first insertion.
      const initial = node.flags & INITIAL_FIELDS;
      node.flags &= ~INITIAL_FIELDS;
      if (node.lines) node.lines.issue(node);
      if (node.props.events !== node.lastEvents) syncEvents(node);
      if (node.compact && node.props.layout?.compactPaint)
        node.compact.issue(node, node.props.layout.compactPaint, !!initial);
      else if (node.compact) {
        node.compact.removeLeafPaint(node);
        node.compact = undefined;
      }
      let field: string | undefined;
      try {
        for (const change of node.pendingFields ?? []) {
          field = change.key;
          let value = change.reference?.ref ?? change.value;
          if (change.key === "font" && node.wantedFont) {
            const wanted = node.wantedFont;
            const fitted = change.fittedLabel;
            value = this.fonts.writeDrawingFont(node, wanted, fitted?.fallback);
            if (fitted && node.wantedFont !== wanted) fitted.text.value = fitted.fallbackText;
          } else if (
            node.bitmap?.held &&
            (change.key === "rnrBitmap" || change.key === "maskUri")
          ) {
            if (!issueHeldBitmap(node, node.bitmap, change.key, value)) continue;
          } else if (initial)
            this.port.setInitial!(node.ref, change.key, change.nativeTranslation ?? value);
          else this.port.set(node.ref, change.key, change.nativeTranslation ?? value);
          if (change.nativeTranslation || (node.nativeTranslation && change.key === "translation"))
            node.nativeTranslation = change.nativeTranslation;
          if (change.key === "font") this.fonts.own(node, node.wantedFont);
          if (change.remove) delete node.applied[change.key];
          else node.applied[change.key] = value;
        }
      } catch (error) {
        // A transport may throw after mutating the field. The next commit must
        // reissue it even when React restores the value in our old snapshot.
        if (field !== undefined) (node.uncertainFields ??= new Set()).add(field);
        throw error;
      }
      if (repaint && (node.maskPaint || node.props.layout?.maskReadiness === true))
        repaint.sync(node);
    }
    for (const { parent, node, before } of this.orders) {
      if (!node.ref || !parent.ref) continue;
      this.port.insert(parent.compact?.content ?? parent.ref, node.ref, before?.ref ?? undefined);
      if (node.maskPaint) repaint?.move(node, parent);
      node.nativeParent = parent;
    }
    for (const parent of this.dirty) {
      const order = parent.pendingOrder;
      if (order) {
        for (let i = 0; i < order.length; i++) order[i].nativeIndex = i;
      }
    }
    this.beforeRemoval?.();
    while (this.stopping?.length) {
      const node = this.stopping[this.stopping.length - 1];
      if (!node.attached && node.ref) this.port.set(node.ref, "control", "stop");
      this.stopping.pop();
    }
    for (const node of this.retiring) {
      node.compact?.retire();
      for (const unsub of node.subscriptions?.values() ?? []) unsub();
      node.subscriptions?.clear();
      // A bounded cover pass can create a native handle before its parent's order
      // runs. Give an uninserted handle an owner for removal within the same native
      // batch, or the scene graph keeps it registered after its screen is gone.
      if (
        node.ref &&
        node.nativeIndex === -1 &&
        !node.nativeParent &&
        (node.nativeType === "label" || !this.raw)
      ) {
        this.port.insert(this.port.root, node.ref);
        this.port.remove(this.port.root, node.ref);
        // A later removal in this batch can still throw. The retry must not
        // insert a handle the scene graph has already retired.
        node.ref = null;
      }
    }
    for (const node of this.removed)
      if (!node.attached && node.nativeParent?.ref && node.ref) {
        this.port.remove(node.nativeParent.compact?.content ?? node.nativeParent.ref, node.ref);
        if (node.maskPaint) repaint?.move(node);
        node.nativeParent = undefined;
      }
    for (const node of this.retiring) {
      if (node.ownedFont) this.fonts.own(node);
      if (this.paintEffects) node.compact?.releaseEffects(this.paintEffects);
      node.ref = null;
    }
    const effects = this.paintEffects;
    if (effects) {
      for (const effect of effects.detached) {
        if (effect.ref) this.port.insert(this.port.root, effect.ref);
        effects.detached.delete(effect);
      }
      for (const effect of effects.unused) {
        if (effect.ref) this.port.remove(this.port.root, effect.ref);
        effects.shared.delete(effect.key);
        effects.unused.delete(effect);
      }
    }
    this.fonts.releaseUnused();
    this.releaseRetiredLeases();
    repaint?.finish(this.port);
    // Wait for font fallback and retiring leases before looking up images.
    // The cache can still write a ready address in this batch. Preserve draw
    // order across text and masks, and leave external providers to publication.
    if (starting)
      for (const node of starting)
        if (node.attached && node.ref && node.bitmap) startBitmap(node, node.bitmap, true);
  }
}
