import type { DomNode, TmValue } from "@roku-sdk/interfaces";
import { decodedTextKey, type CachedText, type DecodedTextKey } from "../graphics/acquireRaster";
import { DecodedPosters, type BitmapImage } from "./SdkDecodedPosters";
import { tmTransaction } from "@roku-sdk/solid";
import { inSdkTransaction, joinSdkTransaction, repeatsFocusRequest } from "./SdkTransaction";
import {
  RokuHostError,
  type SceneFieldListener,
  type SceneGraphPort,
  type SceneNodeRef,
  type SceneValue,
} from "./sceneGraph.types";

// The SDK Tree reports Audio and Video read clocks in milliseconds. The scene
// port and seek commands use elapsed seconds. UTC video frame samples have a
// separate clock domain.
function mediaTimeObservation(field: string, value: unknown): unknown {
  if ((field === "position" || field === "duration") && typeof value === "number")
    return value / 1000;
  if (field === "positionInfo" && value && typeof value === "object") {
    const sample = value as { epoch?: unknown; video?: unknown };
    if (sample.epoch === 0 && typeof sample.video === "number")
      return { ...sample, video: sample.video / 1000 };
  }
  return value;
}

// Bound the wait for sibling decodes independently of the mask timeout.
const titleBatchMs = 4;
interface BitmapLabel {
  label: DomNode;
  poster?: DomNode;
  showing?: boolean;
  key?: DecodedTextKey;
  placement?: BitmapImage;
  loadStatus?: SceneFieldListener;
}

// Glyph fields belong to the fallback Label; transforms and focus belong to its Group.
const bitmapLabelFields = new Set([
  "text",
  "color",
  "font",
  "width",
  "height",
  "horizAlign",
  "vertAlign",
  "wrap",
  "numLines",
  "lineSpacing",
  "displayPartialLines",
]);

// Fields the native Audio component owns so it can hold a seek until playback takes it.
const AUDIO_COMPONENT_FIELDS = new Map([
  ["control", "rnrAudioControl"],
  ["mute", "rnrRequestedMute"],
  ["seek", "rnrPlayingSeek"],
]);

/** SceneGraph's defaults for the fields a renderer can stop setting. */
const clearedDefaults: ReadonlyMap<string, SceneValue> = new Map<string, SceneValue>([
  ["opacity", 1],
  ["scale", [1, 1]],
  ["rotation", 0],
  ["scaleRotateCenter", [0, 0]],
  ["translation", [0, 0]],
  ["clippingRect", [0, 0, 0, 0]],
  // A string field cleared with null is a type mismatch, which the SDK reports
  // as a transaction error and does not apply. A text bitmap that stops
  // showing (its node is hidden, or its text changes to a plain label) clears
  // these.
  ["uri", ""],
  ["loadDisplayMode", "noScale"],
  ["maskUri", ""],
  ["maskSize", [0, 0]],
  ["maskOffset", [0, 0]],
  ["text", ""],
]);

/** Whether a new node already shows this value. Most of a label's first fields do. */
function isInitialDefault(type: string, field: string, value: SceneValue): boolean {
  // A component can override inherited defaults in its XML or initialization.
  if (type === "RNRAnimatedImage" || type === "audio") return false;
  switch (field) {
    case "visible":
      return value === true;
    case "horizAlign":
      return type === "label" && value === "left";
    case "vertAlign":
      return type === "label" && value === "top";
    case "shaderCompatible":
      return type === "poster" && value === false;
    case "loadingBitmapUri":
      return type === "poster" && value === "";
    case "opacity":
      return value === 1;
    case "rotation":
      return value === 0;
    case "scaleRotateCenter":
    case "translation":
      return Array.isArray(value) && value.length === 2 && value[0] === 0 && value[1] === 0;
    case "scale":
      return Array.isArray(value) && value.length === 2 && value[0] === 1 && value[1] === 1;
    default:
      return false;
  }
}

/** All unstable SDK Tree API access stays in this device-only adapter. */
export class SdkSceneGraph implements SceneGraphPort {
  afterBatch?: () => void;
  requestMaskRepaint?: SceneGraphPort["requestMaskRepaint"];
  readonly root: SceneNodeRef;
  private nextId = 0;
  private readonly nativeNodes = new Map<SceneNodeRef, DomNode>();
  /** Reverse of nativeNodes, so removal only visits the removed subtree. */
  private readonly refs = new WeakMap<DomNode, SceneNodeRef>();
  private readonly issuedRefs = new WeakSet<object>();
  private startingVideos?: Set<SceneNodeRef>;

  readonly createBitmapLabel?: () => SceneNodeRef;
  private idlePosters?: DecodedPosters;
  private maskReplies?: Map<SceneFieldListener, unknown>;
  private maskTimer?: ReturnType<typeof setTimeout>;
  // Titles and clipping masks often finish decoding in the same native
  // event burst. Allow the pending mask render to carry the visibility
  // swaps, with a short, fixed deadline if the render never arrives.
  private decodingTitles?: Set<DomNode>;
  private readyTitles?: Map<DomNode, () => void>;
  private titleTimer?: ReturnType<typeof setTimeout>;
  private readonly flushTitles = () => {
    clearTimeout(this.titleTimer);
    this.titleTimer = undefined;
    const pending = this.readyTitles;
    this.readyTitles = undefined;
    // One rejected field write must not strand the rest of the batch.
    if (!pending) return;
    let failure: { error: unknown } | undefined;
    for (const reveal of pending.values()) {
      try {
        reveal();
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  };
  private readonly flushMaskReplies = () => {
    this.maskTimer = undefined;
    const pending = this.maskReplies;
    this.maskReplies = undefined;
    if (pending) for (const [notify, value] of pending) notify(value);
  };
  private bitmapLabels?: WeakMap<DomNode, BitmapLabel>;

  private focusSampleSequence = 0;
  private releaseFocusSample?: () => void;

  /** Present only with a focus router: hands it the table of prepared moves. */
  readonly publishFocusTable?: (table: string) => void;

  /**
   * @param focusControl The app control node that answers focus samples.
   * @param audioComponent The registered native Audio component (RNRAudio).
   *   Without it, Audio nodes use the SDK Audio fields directly.
   * @param focusRouter The focus router (RNRFocusRouter), when the host runs
   *   the render-thread focus engine.
   */
  constructor(
    container: DomNode,
    private readonly focusControl?: DomNode,
    private readonly audioComponent?: string,
    focusRouter?: DomNode,
    bitmapLabels = false,
  ) {
    this.root = this.retain(container);
    if (bitmapLabels && focusControl) {
      const labels = (this.bitmapLabels = new WeakMap());
      this.createBitmapLabel = () => {
        joinSdkTransaction();
        const group = tmTransaction.createElement("group");
        const label = tmTransaction.createElement("label");
        tmTransaction.insertNode(group, label);
        labels.set(group, { label });
        return this.retain(group, "label");
      };
    }
    if (focusRouter)
      this.publishFocusTable = (table) =>
        this.batch(() => tmTransaction.setProperty(focusRouter, "focusTable", table));
  }
  cancelFocusSample(): void {
    this.releaseFocusSample?.();
  }
  get videoStarting(): boolean {
    return (this.startingVideos?.size ?? 0) > 0;
  }
  sampleFocus(nodes: readonly SceneNodeRef[], receive: (node: SceneNodeRef) => void): void {
    const control = this.focusControl;
    if (!control) return;
    this.releaseFocusSample?.();
    const ticket = ++this.focusSampleSequence;
    const property = "onFocusSampleReply";
    const listener = (value: unknown) => {
      if (typeof value !== "string") return;
      const [sequence, index] = value.split(":").map(Number);
      if (sequence !== ticket) return;
      release();
      if (nodes[index]) receive(nodes[index]);
    };
    const release = () => {
      if (this.releaseFocusSample !== release) return;
      this.releaseFocusSample = undefined;
      clearTimeout(timer);
      this.batch(() =>
        tmTransaction.setProperty(control, property, null as unknown as TmValue, listener),
      );
    };
    const timer = setTimeout(release, 250);
    this.releaseFocusSample = release;
    this.batch(() => {
      tmTransaction.setProperty(control, property, listener);
      tmTransaction.setProperty(control, "focusSampleTarget", this.native(nodes[0]));
      if (nodes[1])
        tmTransaction.setProperty(control, "focusSamplePrevious", this.native(nodes[1]));
      tmTransaction.setProperty(control, "focusSampleTicket", ticket);
    });
  }
  // Every tree operation joins the current SDK transaction, as the SDK's own
  // renderer does, so work outside batch() (for example an unsubscribe during
  // cleanup) is still committed.
  create(type: string): SceneNodeRef {
    joinSdkTransaction();
    if (type === "audio" && this.audioComponent)
      return this.retain(tmTransaction.createElement(this.audioComponent), type);
    return this.retain(tmTransaction.createElement(type));
  }
  setInitial(node: SceneNodeRef, field: string, value: SceneValue): void {
    if (!isInitialDefault(node.type, field, value)) this.set(node, field, value);
  }
  set(node: SceneNodeRef, field: string, value: SceneValue): void {
    const property =
      node.type === "audio" && this.audioComponent
        ? (AUDIO_COMPONENT_FIELDS.get(field) ?? field)
        : field;
    // The SDK coerces a cleared float to zero and leaves a cleared vector as it
    // was, so a style that stops setting one of these restores SceneGraph's default.
    const nativeValue = value === null ? (clearedDefaults.get(property) ?? null) : value;
    let nativeNode = this.native(node);
    if (this.bitmapLabels) {
      const bitmap = this.bitmapLabels.get(nativeNode);
      if (bitmap) {
        if (property === "rnrBitmap") {
          this.setBitmapLabel(nativeNode, bitmap, nativeValue);
          return;
        }
        if (bitmapLabelFields.has(property)) nativeNode = bitmap.label;
      }
    }
    const converted =
      typeof nativeValue === "object" && nativeValue !== null
        ? (this.convert(nativeValue) as TmValue)
        : (nativeValue as TmValue);
    if (property === "gainFocus") {
      if (repeatsFocusRequest(nativeNode, converted === true)) return;
    } else joinSdkTransaction();
    tmTransaction.setProperty(nativeNode, property, converted);
    if (node.type === "video" && field === "control") {
      if (value === "play" || value === "prebuffer") (this.startingVideos ??= new Set()).add(node);
      else if (value === "stop" || value === "pause") this.startingVideos?.delete(node);
    }
  }
  releaseDecodedText() {
    if (this.idlePosters?.size) this.batch(() => this.idlePosters!.clear());
  }
  private setBitmapLabel(owner: DomNode, bitmap: BitmapLabel, value: SceneValue) {
    const image = value && typeof value === "object" ? (value as Partial<BitmapImage>) : undefined;
    const uri = image?.uri ?? "";
    if (!bitmap.poster && !uri) return;
    const previous = bitmap.placement;
    if (bitmap.poster && previous?.uri === uri) {
      // A throwing transport can leave a partial move. Only cache a complete one.
      bitmap.placement = undefined;
      bitmap.placement = this.placeBitmap(bitmap.poster, uri, image, previous);
      return;
    }
    joinSdkTransaction();
    const key = (image as CachedText | undefined)?.[decodedTextKey];
    if (bitmap.poster) {
      this.cancelTitle(bitmap.poster);
      const parked =
        bitmap.showing &&
        previous &&
        bitmap.key &&
        (this.idlePosters ??= new DecodedPosters()).park(
          owner,
          bitmap.poster,
          bitmap.key,
          previous,
        );
      if (!parked) tmTransaction.removeNode(owner, bitmap.poster);
    }
    bitmap.key = key;
    bitmap.poster = undefined;
    bitmap.placement = undefined;
    // A new fallback Label starts visible. Only undo an actual swap.
    if (bitmap.showing) {
      tmTransaction.setProperty(bitmap.label, "visible", true);
      bitmap.showing = false;
    }
    if (!uri) return;
    const cached = key && this.idlePosters?.take(owner, key);
    if (cached) {
      bitmap.poster = cached.poster;
      const placement = this.placeBitmap(cached.poster, uri, image, cached.placement);
      tmTransaction.setProperty(cached.poster, "visible", true);
      tmTransaction.setProperty(bitmap.label, "visible", false);
      // Each assignment needs a distinct identity, even for unchanged geometry.
      const assignment = (bitmap.placement =
        placement === cached.placement ? { ...placement } : placement);
      bitmap.showing = true;
      // Notify the new observer only if this exact assignment survived the
      // commit. No decoding event is expected for a still-loaded Poster.
      // Direct publishes the source in the first microtask after issue.
      // Deliver readiness after that notification has armed the new address.
      queueMicrotask(() =>
        queueMicrotask(() => {
          if (this.refs.has(owner) && bitmap.placement === assignment && bitmap.showing)
            bitmap.loadStatus?.("ready");
        }),
      );
      return;
    }
    // A separate Poster for each URI also gives its decode event a stable
    // identity. A retired source cannot hide the fallback for a newer one.
    const poster = (bitmap.poster = tmTransaction.createElement("poster"));
    tmTransaction.setProperty(poster, "loadSync", true);
    tmTransaction.setProperty(poster, "loadDisplayMode", "scaleToFill");
    tmTransaction.setProperty(poster, "visible", false);
    const placement = this.placeBitmap(poster, uri, image);
    const present = (ready: boolean) => {
      if (!this.refs.has(owner) || bitmap.poster !== poster) return;
      if (ready !== !!bitmap.showing) {
        joinSdkTransaction();
        tmTransaction.setProperty(poster, "visible", ready);
        tmTransaction.setProperty(bitmap.label, "visible", !ready);
        bitmap.showing = ready;
      }
      bitmap.loadStatus?.(ready ? "ready" : "failed");
    };
    tmTransaction.setProperty(poster, "onLoadStatus", (status: unknown) => {
      if (!this.refs.has(owner)) return;
      if (bitmap.poster !== poster) {
        if (status === "failed" || status === "loading") this.idlePosters?.evict(poster);
        return;
      }
      if (status === "ready") {
        this.decodingTitles?.delete(poster);
        // A single title on a directional move is ready immediately. A
        // burst can share the next scene write or one timer transaction.
        if (
          !bitmap.showing &&
          key &&
          (this.maskReplies || this.readyTitles || this.decodingTitles?.size)
        ) {
          (this.readyTitles ??= new Map()).set(poster, () => present(true));
          if (this.titleTimer === undefined)
            this.titleTimer = setTimeout(this.flushTitles, titleBatchMs);
        } else present(true);
        return;
      }
      if (status === "failed" || status === "loading") {
        this.cancelTitle(poster);
        if (status === "loading" && key && !bitmap.showing) this.decodingTitles?.add(poster);
      }
      if (status === "failed") present(false);
    });
    tmTransaction.insertNode(owner, poster);
    if (key) (this.decodingTitles ??= new Set()).add(poster);
    try {
      tmTransaction.setProperty(poster, "uri", uri);
    } catch (error) {
      this.cancelTitle(poster);
      throw error;
    }
    bitmap.placement = placement;
  }
  private cancelTitle(poster: DomNode) {
    this.decodingTitles?.delete(poster);
    if (this.readyTitles?.delete(poster) && !this.readyTitles.size) this.flushTitles();
  }
  private placeBitmap(
    poster: DomNode,
    uri: string,
    image?: Partial<BitmapImage>,
    before?: BitmapImage,
  ): BitmapImage {
    const width = image?.width ?? 0,
      height = image?.height ?? 0,
      x = image?.x ?? 0,
      y = image?.y ?? 0;
    const moved = before?.x !== x || before.y !== y;
    if (before) {
      if (!moved && before.width === width && before.height === height) return before;
      joinSdkTransaction();
    }
    if (before?.width !== width) tmTransaction.setProperty(poster, "width", width);
    if (before?.height !== height) tmTransaction.setProperty(poster, "height", height);
    if (moved) tmTransaction.setProperty(poster, "translation", [x, y]);
    return { uri, width, height, x, y };
  }
  /** Seek a paused Audio node without starting playback. */
  setPausedAudioSeek(node: SceneNodeRef, seconds: number): void {
    if (node.type !== "audio") throw new RokuHostError("C31_AUDIO_SEEK", "Expected an Audio node");
    this.set(node, this.audioComponent ? "rnrPausedSeek" : "seek", seconds);
  }
  startSpinner(
    node: SceneNodeRef,
    id: string,
    durationSeconds: number,
    center: readonly [number, number],
  ): () => void {
    const parent = this.native(node);
    let animation!: DomNode;
    this.batch(() => {
      animation = tmTransaction.createElement("animation");
      const rotation = tmTransaction.createElement("floatFieldInterpolator");
      tmTransaction.setProperty(parent, "scaleRotateCenter", [...center]);
      tmTransaction.setProperty(animation, "duration", durationSeconds);
      tmTransaction.setProperty(animation, "repeat", true);
      tmTransaction.setProperty(animation, "easeFunction", "linear");
      tmTransaction.setProperty(rotation, "key", [0, 1]);
      tmTransaction.setProperty(rotation, "keyValue", [0, -2 * Math.PI]);
      tmTransaction.setProperty(rotation, "fieldToInterp", `${id}.rotation`);
      tmTransaction.insertNode(animation, rotation);
      try {
        tmTransaction.insertNode(parent, animation);
        tmTransaction.setProperty(animation, "control", "start");
      } catch (error) {
        if (animation.parent === parent) tmTransaction.removeNode(parent, animation);
        throw error;
      }
    });
    return () => {
      if (!this.refs.has(parent) || animation.parent !== parent) return;
      this.batch(() => {
        tmTransaction.setProperty(animation, "control", "stop");
        tmTransaction.removeNode(parent, animation);
        tmTransaction.setProperty(parent, "rotation", 0);
      });
    };
  }
  insert(parent: SceneNodeRef, child: SceneNodeRef, before?: SceneNodeRef): void {
    const nativeParent = this.native(parent),
      nativeChild = this.native(child),
      nativeBefore = before && this.native(before);
    joinSdkTransaction();
    // The SDK maintains parent.c for same-parent moves only. Detach a moved node
    // from the old bookkeeping tree before insertion cancels deferred removal.
    if (nativeChild.parent && nativeChild.parent !== nativeParent)
      tmTransaction.removeNode(nativeChild.parent, nativeChild);
    tmTransaction.insertNode(nativeParent, nativeChild, nativeBefore);
  }
  remove(parent: SceneNodeRef, child: SceneNodeRef): void {
    const nativeParent = this.native(parent),
      nativeChild = this.native(child);
    joinSdkTransaction();
    tmTransaction.removeNode(nativeParent, nativeChild);
    // Forget the removed subtree. Iterative, so deep trees cannot overflow the stack.
    const pending: DomNode[] = [nativeChild];
    for (let node = pending.pop(); node; node = pending.pop()) {
      if (this.decodingTitles?.size || this.readyTitles) this.cancelTitle(node);
      if (this.idlePosters?.size) this.idlePosters.forget(node);
      const ref = this.refs.get(node);
      if (ref) {
        this.refs.delete(node);
        this.nativeNodes.delete(ref);
        this.startingVideos?.delete(ref);
      }
      for (const descendant of node.c ?? []) pending.push(descendant);
    }
  }
  subscribe(node: SceneNodeRef, field: string, listener: SceneFieldListener): () => void {
    const native = this.native(node);
    if (field === "loadStatus") {
      const bitmap = this.bitmapLabels?.get(native);
      if (bitmap) {
        bitmap.loadStatus = listener;
        return () => {
          if (bitmap.loadStatus === listener) bitmap.loadStatus = undefined;
        };
      }
    }
    // The native Audio component republishes the decoder state it acts on.
    const observedField =
      node.type === "audio" && this.audioComponent && field === "state" ? "rnrAudioState" : field;
    const property = `on${observedField.charAt(0).toUpperCase()}${observedField.slice(1)}`;
    const elapsedClock =
      (node.type === "audio" || node.type === "video") &&
      (field === "position" || field === "duration");
    const videoFrameClock = node.type === "video" && field === "positionInfo";
    let observe: SceneFieldListener =
      elapsedClock || videoFrameClock
        ? (value) => listener(mediaTimeObservation(field, value))
        : listener;
    if (node.type === "video" && field === "state") {
      observe = (value) => {
        if (
          value === "playing" ||
          value === "paused" ||
          value === "stopped" ||
          value === "finished" ||
          value === "error"
        )
          this.startingVideos?.delete(node);
        listener(value);
      };
    }
    // Mask dimensions can arrive as a burst of separate native events.
    // Publish the latest measurements together instead of triggering a
    // separate React commit for every newly ready mask.
    const dimension =
      node.type === "maskGroup" && (field === "maskBitmapWidth" || field === "maskBitmapHeight");
    let active = true;
    const deliver = dimension
      ? (value: unknown) => {
          if (active && this.refs.has(native)) listener(value);
        }
      : undefined;
    if (deliver)
      observe = (value) => {
        if (!active || !this.refs.has(native)) return;
        (this.maskReplies ??= new Map()).set(deliver, value);
        if (this.maskTimer === undefined) this.maskTimer = setTimeout(this.flushMaskReplies, 0);
      };
    joinSdkTransaction();
    tmTransaction.setProperty(native, property, observe as TmValue);
    return () => {
      if (deliver) {
        active = false;
        if (this.maskReplies?.delete(deliver) && !this.maskReplies.size) {
          clearTimeout(this.maskTimer);
          this.maskTimer = undefined;
          this.maskReplies = undefined;
        }
      }
      joinSdkTransaction();
      tmTransaction.setProperty(native, property, null as unknown as TmValue, observe as TmValue);
    };
  }
  /** Group changes into the current SDK transaction; see inSdkTransaction. */
  batch(work: () => void): void {
    inSdkTransaction(work);
    if (this.readyTitles && !this.maskReplies) this.flushTitles();
    this.afterBatch?.();
  }
  native(ref: SceneNodeRef): DomNode {
    const node = this.nativeNodes.get(ref);
    if (!node) throw new RokuHostError("STALE_NODE", `Unknown or retired SDK node ${ref.id}`);
    return node;
  }
  private retain(node: DomNode, type = node.t ?? "anchor"): SceneNodeRef {
    const ref = Object.freeze({ id: ++this.nextId, type });
    this.issuedRefs.add(ref);
    this.nativeNodes.set(ref, node);
    this.refs.set(node, ref);
    return ref;
  }
  private convert(value: unknown): unknown {
    if (value && typeof value === "object" && this.issuedRefs.has(value))
      return this.native(value as SceneNodeRef);
    if (Array.isArray(value)) return value.map((item) => this.convert(item));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, this.convert(item)]),
      );
    return value;
  }
}
