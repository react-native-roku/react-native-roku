/** The device boundary. A host commit is distinct from observed device presentation. */
export interface SceneNodeRef {
  readonly id: number;
  readonly type: string;
}

export type SceneValue =
  | null
  | boolean
  | number
  | string
  | SceneNodeRef
  | readonly unknown[]
  | Readonly<Record<string, unknown>>;
export type SceneFields = Readonly<Record<string, SceneValue>>;
export type SceneFieldListener = (value: unknown) => void;

export interface SceneGraphPort {
  readonly root: SceneNodeRef;
  /** Rotate a placed Group on the render thread and return its cleanup. */
  startSpinner?(
    node: SceneNodeRef,
    id: string,
    durationSeconds: number,
    center: readonly [number, number],
  ): () => void;
  create(type: string): SceneNodeRef;
  /** A Label with an optional decoded bitmap in the same layout and focus box. */
  createBitmapLabel?(): SceneNodeRef;
  set(node: SceneNodeRef, field: string, value: SceneValue): void;
  /** A composed mask's previously hidden content has become visible. */
  requestMaskRepaint?(isVisible: () => boolean): void;
  /** Seek a paused Audio node without starting playback. Ports without it set `seek`. */
  setPausedAudioSeek?(node: SceneNodeRef, seconds: number): void;
  insert(parent: SceneNodeRef, child: SceneNodeRef, before?: SceneNodeRef): void;
  remove(parent: SceneNodeRef, child: SceneNodeRef): void;
  subscribe(node: SceneNodeRef, field: string, listener: SceneFieldListener): () => void;
  batch(work: () => void): void;
  /** Optional native readback after a focus event was missed. */
  sampleFocus?(nodes: readonly SceneNodeRef[], receive: (node: SceneNodeRef) => void): void;
  /**
   * Optional: hands the render-thread focus router its table of prepared
   * directional targets, as JSON (see `root/focusEngine.ts`). A port without a
   * router leaves it out and every key is decided by JavaScript.
   */
  publishFocusTable?(table: string): void;
}

export class RokuHostError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(`[Roku ${code}] ${message}`);
    this.name = "RokuHostError";
  }
}
