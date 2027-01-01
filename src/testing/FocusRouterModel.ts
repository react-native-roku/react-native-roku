import type { PreparedScrollRange } from "../react-native/root/focusTable";
import type { SceneValue } from "../scene/sceneGraph.types";
import { RecordingSceneGraph, type RecordedSceneNode } from "./RecordingSceneGraph";

/** A host journey can delay native focus writes and the observations crossing
 * back to JS. Unit tests use synchronous writes and explicitly flush reports. */
export interface JourneyFocusTransport {
  render?(work: () => void): void;
  observeFocus?(work: () => void): void;
  readonly classicHandler?: boolean;
  readonly cacheNativeNodes?: boolean;
}

interface Write {
  readonly node: string;
  readonly scrollRange?: PreparedScrollRange;
  readonly fields: Readonly<Record<string, SceneValue>>;
}
interface Entry {
  readonly dirs: readonly string[];
  readonly gain?: readonly Write[];
  readonly lose?: readonly Write[];
}
interface Table {
  readonly ses?: string;
  readonly gen: number;
  readonly seq: number;
  readonly ack: number;
  readonly focus: string;
  readonly full?: boolean;
  readonly resetCache?: boolean;
  readonly prepared?: boolean;
  readonly nodes: Readonly<Record<string, Entry>>;
  readonly routes?: Readonly<Record<string, readonly string[]>>;
  readonly drop?: readonly string[];
}

const directions: Readonly<Record<string, number>> = { up: 0, down: 1, left: 2, right: 3 };

/**
 * A line-for-line model of native/components/RNRFocusRouter.brs for host tests:
 * the same state, the same table handling and the same decisions per key. It
 * keeps the device's physical focus and queues what the device would report, in
 * the order it happens, so tests can deliver it to JavaScript in any order.
 * Keep it in step with the BrightScript; it is not evidence of the device.
 */
export class FocusRouterModel {
  nodes: Map<string, Entry> | undefined;
  private readonly found?: Map<string, RecordedSceneNode>;
  private readonly scrollPositions = new Map<string, number>();
  /** The JavaScript session whose table this is. */
  session = "";
  generation = 0;
  acknowledged = 0;
  /** Moves the router made and arrow presses it left to JavaScript. */
  sequence = 0;
  forwarded = 0;
  /** The node that has focus on the device, below the router. */
  physical: RecordedSceneNode | undefined;
  /** The router itself has focus: nothing below it does. */
  onRouter = false;
  /** A system dialog (the keyboard) holds focus outside the router. */
  dialog = false;
  /** Keys that never reached the router because focus was outside it. */
  lostKeys = 0;
  /** Reports on their way to JavaScript, oldest first. */
  readonly outbox: Array<() => void> = [];
  /** Every table received, for tests. */
  readonly tables: Table[] = [];
  /** Keys that reached JavaScript, as written to keyEvent. */
  readonly keyEvents: Record<string, unknown>[] = [];

  constructor(
    private readonly scene: RecordingSceneGraph,
    private readonly keyEvent: (event: Record<string, unknown>) => void,
    private readonly transport?: JourneyFocusTransport,
  ) {
    if (transport?.cacheNativeNodes) this.found = new Map();
  }

  cacheHits = 0;
  cacheMisses = 0;
  private find(id: string): RecordedSceneNode | undefined {
    const cached = this.found?.get(id);
    if (cached && cached.fields.id === id) {
      this.cacheHits++;
      return cached;
    }
    if (this.found) this.cacheMisses++;
    const candidates = [...this.scene.nodes.values()];

    // Drawing Font handles live in the recorder for resource accounting.
    // Anonymous faces cannot be a focus target. Keep named nodes in
    // recording order and avoid counting host predicates through idle faces.
    let kept = 0;
    for (const node of candidates)
      if (node.type !== "font" || node.fields.id !== undefined) candidates[kept++] = node;
    candidates.length = kept;

    const found = candidates.find((node) => node.fields.id === id);
    if (found) this.found?.set(id, found);
    return found;
  }

  /** onFocusTable */
  receive(json: string): void {
    const table = JSON.parse(json) as Table;
    this.tables.push(table);
    const session = table.ses ?? "";
    if (session !== this.session) {
      this.session = session;
      this.nodes = undefined;
      this.found?.clear();
      this.generation = 0;
      this.acknowledged = 0;
      this.sequence = 0;
      this.forwarded = 0;
    }
    if (table.full || (table.prepared && table.seq >= this.sequence)) this.scrollPositions.clear();
    if (table.full === true || !this.nodes) {
      this.nodes = new Map();
      this.found?.clear();
    } else if (table.resetCache) this.found?.clear();
    for (const id of table.drop ?? []) {
      this.nodes.delete(id);
      this.found?.delete(id);
    }
    for (const [id, entry] of Object.entries(table.nodes)) this.nodes.set(id, entry);
    if (table.routes) {
      for (const [id, dirs] of Object.entries(table.routes)) {
        const existing = this.nodes.get(id);
        if (existing) this.nodes.set(id, { ...existing, dirs });
      }
    }
    this.generation = table.gen;
    this.acknowledged = table.ack;
    if (table.seq < this.sequence) {
      const current = this.physical;
      if (current && current.fields.id !== table.focus) {
        this.applyWrites(table.focus, "lose");
        this.applyWrites(String(current.fields.id), "gain");
      }
    }
  }

  /** What a gainFocus the application's JavaScript sent does on the device. */
  setFocus(node: RecordedSceneNode | undefined): void {
    const previous = this.physical;
    if (node) this.onRouter = false;
    if (previous === node) return;
    this.physical = node;
    if (previous) this.report(previous, "");
    if (node) this.report(node, String(node.fields.id));
  }

  /**
   * Focus left the router's subtree: the focused node was removed or focus fell
   * to the Scene. Mirrors onFocusedChild: the router takes focus back unless a
   * dialog has it.
   */
  focusLost(): void {
    const previous = this.physical;
    this.physical = undefined;
    this.onRouter = false;
    if (previous) this.report(previous, "");
    this.retake();
  }

  /** The dialog closed and the node that had focus before it is gone. */
  closeDialog(): void {
    this.dialog = false;
    this.retake();
  }

  /** retakeFocus: focus is taken only when it is outside the router and no dialog has it. */
  private retake(): void {
    if (this.transport?.classicHandler || this.physical || this.onRouter || this.dialog) return;
    this.onRouter = true;
  }

  /**
   * onKeyEvent: the key press the device delivers to the router. Its report
   * follows the observations of the move it made, or with `keyFirst` goes
   * before them: JavaScript must follow either order.
   */
  press(key: string, press = true, keyFirst = false): Record<string, unknown> {
    const start = this.outbox.length;
    const event: Record<string, unknown> = { key, press };
    // A key goes to the focused node and up through its ancestors: with focus
    // outside the router, it never arrives.
    if (!this.physical && !this.onRouter) {
      this.lostKeys++;
      return event;
    }
    if (this.nodes) {
      event.session = this.session;
      event.generation = this.generation;
      const index = directions[key];
      if (press && index !== undefined) this.route(event, index);
    }
    this.keyEvents.push(event);
    this.outbox.splice(keyFirst ? start : this.outbox.length, 0, () => this.keyEvent(event));
    return event;
  }

  private route(event: Record<string, unknown>, index: number): void {
    const current = this.physical;
    if (current && this.forwarded <= this.acknowledged) {
      const entry = this.nodes?.get(String(current.fields.id));
      const targetId = entry?.dirs[index];
      const target = targetId ? this.find(targetId) : undefined;
      if (entry && targetId && target) {
        this.setFocus(target);
        this.sequence++;
        event.moved = true;
        event.focus = targetId;
        event.from = String(current.fields.id);
        event.sequence = this.sequence;
        this.applyWrites(String(current.fields.id), "lose");
        this.applyWrites(targetId, "gain");
        return;
      }
    }
    this.forwarded++;
    event.forwarded = this.forwarded;
  }

  private applyWrites(id: string, kind: "gain" | "lose"): void {
    for (const write of this.nodes?.get(id)?.[kind] ?? []) {
      const node = this.find(write.node);
      if (!node) continue;
      const range = write.scrollRange;
      if (range) {
        const { axis, origin, min, max } = range;
        const translation = [...origin];
        const current = this.scrollPositions.get(write.node) ?? origin[axis];
        const next = Math.max(min, Math.min(max, current));
        translation[axis] = next;
        this.scrollPositions.set(write.node, next);
        this.scene.set(node, "translation", translation);
      } else {
        for (const [field, value] of Object.entries(write.fields))
          this.scene.set(node, field, value);
      }
    }
  }

  private report(node: RecordedSceneNode, value: string): void {
    const notify = () => this.scene.emit(node, "focusedChild", value);
    if (this.transport?.observeFocus) this.transport.observeFocus(notify);
    else this.outbox.push(notify);
  }

  /** Deliver what the device reported, oldest first: all of it, or the first `count`. */
  flush(count = Infinity): void {
    for (let report = this.outbox.shift(); report; report = this.outbox.shift()) {
      report();
      if (--count <= 0) return;
    }
  }
}

/**
 * A recording scene with a focus router. `publishFocusTable` reaches the model's
 * onFocusTable, and a gainFocus moves the model's physical focus as the device
 * does. Observations are not delivered until `router.flush()`, so a test chooses
 * what JavaScript sees and when.
 */
export class RoutedSceneGraph extends RecordingSceneGraph {
  readonly router: FocusRouterModel;
  /** Tables as published, for tests. */
  readonly published: string[] = [];
  constructor(
    keyEvent: (event: Record<string, unknown>) => void,
    private readonly transport?: JourneyFocusTransport,
  ) {
    super();
    this.router = new FocusRouterModel(this, keyEvent, transport);
  }
  private render(work: () => void): void {
    if (this.transport?.render) this.transport.render(work);
    else work();
  }
  publishFocusTable = (table: string): void => {
    this.published.push(table);
    this.render(() => this.router.receive(table));
  };
  override remove(
    parent: Parameters<RecordingSceneGraph["remove"]>[0],
    child: Parameters<RecordingSceneGraph["remove"]>[1],
  ) {
    const focused = this.router.physical;
    let holds = false;
    for (let at = focused; at; at = at.parent ?? undefined) if (at.id === child.id) holds = true;
    super.remove(parent, child);
    if (holds)
      this.render(() => {
        if (this.router.physical === focused) this.router.focusLost();
      });
  }
  override set(ref: Parameters<RecordingSceneGraph["set"]>[0], field: string, value: SceneValue) {
    super.set(ref, field, value);
    if (field === "gainFocus" && value === true) {
      const node = this.nodes.get(ref.id);
      this.render(() => {
        // A focus write may reach the render thread after its target was removed.
        if (!this.transport?.render || (node && this.attached(node))) this.router.setFocus(node);
      });
    }
  }
  private attached(node: RecordedSceneNode): boolean {
    for (let at: RecordedSceneNode | null = node; at; at = at.parent) {
      if (at === this.root) return true;
    }
    return false;
  }
}
