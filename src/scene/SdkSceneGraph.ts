import type { DomNode, TmValue } from "@roku-sdk/interfaces";
import { tmTransaction } from "@roku-sdk/solid";
import { inSdkTransaction, joinSdkTransaction } from "./SdkTransaction";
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

interface BitmapImage {
  uri: string;
  width: number;
  height: number;
  x: number;
  y: number;
}

interface BitmapLabel {
  label: DomNode;
  poster?: DomNode;
  uri?: string;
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

/** All unstable SDK Tree API access stays in this device-only adapter. */
export class SdkSceneGraph implements SceneGraphPort {
  requestMaskRepaint?: SceneGraphPort["requestMaskRepaint"];
  readonly root: SceneNodeRef;
  private nextId = 0;
  private readonly nativeNodes = new Map<SceneNodeRef, DomNode>();
  /** Reverse of nativeNodes, so removal only visits the removed subtree. */
  private readonly refs = new WeakMap<DomNode, SceneNodeRef>();
  private readonly issuedRefs = new WeakSet<object>();
  private startingVideos?: Set<SceneNodeRef>;

  readonly createBitmapLabel?: () => SceneNodeRef;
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
    RNR_DIRECT: if (bitmapLabels && focusControl) {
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
  set(node: SceneNodeRef, field: string, value: SceneValue): void {
    const property =
      node.type === "audio" && this.audioComponent
        ? (AUDIO_COMPONENT_FIELDS.get(field) ?? field)
        : field;
    // The SDK coerces a cleared float to zero and leaves a cleared vector as it
    // was, so a style that stops setting one of these restores SceneGraph's default.
    const nativeValue = value === null ? (clearedDefaults.get(property) ?? null) : value;
    let nativeNode = this.native(node);
    RNR_DIRECT: if (this.bitmapLabels) {
      const bitmap = this.bitmapLabels.get(nativeNode);
      if (bitmap) {
        if (property === "rnrBitmap") {
          joinSdkTransaction();
          this.setBitmapLabel(nativeNode, bitmap, nativeValue);
          return;
        }
        if (bitmapLabelFields.has(property)) nativeNode = bitmap.label;
      }
    }
    const converted = this.convert(nativeValue) as TmValue;
    joinSdkTransaction();
    tmTransaction.setProperty(nativeNode, property, converted);
    if (node.type === "video" && field === "control") {
      if (value === "play" || value === "prebuffer") (this.startingVideos ??= new Set()).add(node);
      else if (value === "stop" || value === "pause") this.startingVideos?.delete(node);
    }
  }
  private setBitmapLabel(owner: DomNode, bitmap: BitmapLabel, value: SceneValue) {
    const image = value && typeof value === "object" ? (value as Partial<BitmapImage>) : undefined;
    const uri = image?.uri ?? "";
    if (!bitmap.poster && !uri) return;
    if (bitmap.poster && bitmap.uri === uri) {
      this.placeBitmap(bitmap.poster, image);
      return;
    }
    if (bitmap.poster) tmTransaction.removeNode(owner, bitmap.poster);
    bitmap.poster = undefined;
    bitmap.uri = uri;
    tmTransaction.setProperty(bitmap.label, "visible", true);
    if (!uri) return;
    // A separate Poster for each URI also gives its decode event a stable
    // identity. A retired source cannot hide the fallback for a newer one.
    const poster = (bitmap.poster = tmTransaction.createElement("poster"));
    tmTransaction.setProperty(poster, "loadSync", true);
    tmTransaction.setProperty(poster, "loadDisplayMode", "scaleToFill");
    tmTransaction.setProperty(poster, "visible", false);
    this.placeBitmap(poster, image);
    tmTransaction.setProperty(poster, "onLoadStatus", (status: unknown) => {
      if (bitmap.poster !== poster || !this.refs.has(owner)) return;
      if (status !== "ready" && status !== "failed") return;
      const ready = status === "ready";
      joinSdkTransaction();
      tmTransaction.setProperty(poster, "visible", ready);
      tmTransaction.setProperty(bitmap.label, "visible", !ready);
      bitmap.loadStatus?.(status);
    });
    tmTransaction.insertNode(owner, poster);
    tmTransaction.setProperty(poster, "uri", uri);
  }
  private placeBitmap(poster: DomNode, image?: Partial<BitmapImage>) {
    tmTransaction.setProperty(poster, "width", image?.width ?? 0);
    tmTransaction.setProperty(poster, "height", image?.height ?? 0);
    tmTransaction.setProperty(poster, "translation", [image?.x ?? 0, image?.y ?? 0]);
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
    RNR_DIRECT: if (field === "loadStatus") {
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
    joinSdkTransaction();
    tmTransaction.setProperty(native, property, observe as TmValue);
    return () => {
      joinSdkTransaction();
      tmTransaction.setProperty(native, property, null as unknown as TmValue, observe as TmValue);
    };
  }
  /** Group changes into the current SDK transaction; see inSdkTransaction. */
  batch(work: () => void): void {
    inSdkTransaction(work);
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
