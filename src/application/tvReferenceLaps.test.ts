import { createRequire } from "node:module";
import { performance as hostPerformance } from "node:perf_hooks";
import { getHeapCodeStatistics, setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { expect, it, vi } from "vitest";
import HeavyReference from "../../examples/tv-reference/heavy/Entry";
import { homeRows, relatedRows } from "../../examples/tv-reference/heavy/catalog";
import config from "../../examples/tv-reference/heavy/roku.config.json";
import type { Element } from "../direct/node";
import { DirectPlacements } from "../direct/placements";
import { createDirectReconciler } from "../direct/reconciler";
import { createDirectRoot } from "../direct/root";
import { DirectScene } from "../direct/scene";
import { measurePackagedFace, type PackagedFontFace } from "../layout/packagedFontMetrics";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { viewForNativeTag, type NativeViewHandle } from "../react-native/nativeViewHandle";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { mountApplication } from "./mountApplication";
import {
  LapSceneGraph,
  lapRasters,
  rasterizedTitles,
  watchParagraphs,
  watchYogaNodes,
} from "./tvReferenceLaps.fixture";

const require = createRequire(import.meta.url);
const { packagedFontMetrics } = require("../../build/packagedFontMetrics.mjs") as {
  packagedFontMetrics(paths: Record<string, string>): Record<string, PackagedFontFace>;
};
const faces = packagedFontMetrics(
  Object.fromEntries(
    Object.entries(config.fonts.assets).map(([name, path]) => [name, require.resolve(path)]),
  ),
);
const family = (style: { readonly fontWeight?: number | string }) =>
  style.fontWeight === "700" ? "InterBold" : "InterRegular";
const card = (row: number) => `heavy:home:card:${row}:0`;

function watchRemovedElements() {
  setFlagsFromString("--expose_gc");
  const collect: () => void = runInNewContext("gc");
  const nextTurn = setImmediate;
  const refs = new Map<WeakRef<Element>, number>();
  const retiredTags = new Map<number, WeakRef<NativeViewHandle> | undefined>();
  let renderer: WeakRef<DirectScene> | undefined;
  const ownership = { placementOwners: 0, placedTags: 0, sharedEffects: 0, effectUsers: 0 };
  let removed = 0;
  let taggedRemovals = 0;
  let viewsObserved = 0;
  let lap = 0;
  // A spy's argument history would keep the whole tree alive. Publication sees
  // every detached descendant and excludes moves within the same commit.
  const publish = DirectPlacements.prototype.publish;
  DirectPlacements.prototype.publish = function (this: DirectPlacements, dirty, detached) {
    for (const element of detached) {
      refs.set(new WeakRef(element), lap);
      const tag = element.props.layout?.nativeTag;
      if (tag != null) {
        const view = element.props.layout?.view;
        retiredTags.set(tag, view && new WeakRef(view));
        if (view) viewsObserved++;
        taggedRemovals++;
      }
    }
    removed += detached.length;
    const callbacks = publish.call(this, dirty, detached);
    ownership.placementOwners = this.owners.size;
    ownership.placedTags = this.placedTags.size;
    const node = dirty[0] ?? detached[0];
    if (node) {
      renderer ??= new WeakRef(node.scene);
      // Repeated users can accumulate even when the effect keys stay fixed.
      const effects = node.scene.paintEffects?.shared;
      ownership.sharedEffects = effects?.size ?? 0;
      ownership.effectUsers = 0;
      if (effects) for (const effect of effects.values()) ownership.effectUsers += effect.users;
    }
    return callbacks;
  };
  return {
    ownership,
    pendingInput() {
      // Sample after the last key-up and focus reports. A publication
      // itself can happen while the renderer still holds directions.
      const scene = renderer?.deref();
      const input = scene?.options.input;
      if (!scene || !input) throw Error("Expected a live renderer with input");
      return {
        queuedKeys: input.queuedDirectionCount,
        pendingFocus: Number(input.focusRequestPending),
        unsettledRoute: Number(!input.routeState.quiescent),
        pendingFocusPaint: Number(!!scene.beforeFlush),
      };
    },
    beginLap(index: number) {
      lap = index;
    },
    get removed() {
      return removed;
    },
    async reachable() {
      // WeakRef keeps its target alive for the job that created or read it.
      // Leave virtual time fixed while V8 crosses a real job boundary.
      await new Promise<void>((resolve) => nextTurn(resolve));
      collect();
      const memory = process.memoryUsage();
      const seen = new WeakSet<Element>();
      const byType: Record<string, number> = Object.create(null);
      let oldestLap: number | undefined;
      for (const [ref, when] of refs) {
        const element = ref.deref();
        if (!element || element.attached || seen.has(element)) {
          refs.delete(ref);
          continue;
        }
        seen.add(element);
        oldestLap ??= when;
        byType[element.type] = (byType[element.type] ?? 0) + 1;
      }
      // A mounted view can survive a host replacement. Count it separately
      // from handles that remain reachable after their binding disappears.
      let stillBound = 0;
      let unboundViews = 0;
      for (const [tag, view] of retiredTags) {
        if (viewForNativeTag(tag)) stillBound++;
        else if (view?.deref()) unboundViews++;
        else retiredTags.delete(tag);
      }
      return {
        count: refs.size,
        byType,
        oldestLap,
        memory,
        taggedRemovals,
        viewsObserved,
        stillBound,
        unboundViews,
      };
    },
    restore() {
      DirectPlacements.prototype.publish = publish;
    },
  };
}

function mount() {
  const keys = new RokuKeySession();
  const system = new NativeSystemState({ appState: "active" });
  const scene = new LapSceneGraph((event) =>
    keys.handle(String(event.key), event.press === true, app.remote, routeOf(event)),
  );
  const { provider, diagnostics, traffic, reportDecodes } = lapRasters();
  const app = mountApplication(
    {
      scene,
      system,
      viewport: { width: 1920, height: 1080 },
      graphics: { effects: true, composedMasks: true },
      textRaster: provider,
      packagedFontMetrics: faces,
      text: {
        prepare() {},
        fontFamily: family,
        fontAsset: (style) => `pkg:/fonts/${family(style)}.ttf`,
        metrics: (style) => measurePackagedFace(faces[family(style)], Number(style.fontSize ?? 14)),
      },
    },
    {
      webRuntime: "host",
      errorScreen: false,
      createContent: () => ({ element: createElement(HeavyReference) }),
    },
  );

  async function settle(ms: number) {
    // Allow one frame for bitmap readiness and one turn for focus reports.
    await vi.advanceTimersByTimeAsync(ms - 21);
    await app.whenCommitted();
    reportDecodes(scene);
    await vi.advanceTimersByTimeAsync(20);
    await app.whenCommitted();
    scene.router.flush();
    await vi.advanceTimersByTimeAsync(1);
    await app.whenCommitted();
  }
  const focus = () => app.inputSnapshot().focusedID;
  async function press(key: string, ms: number) {
    scene.router.press(key);
    scene.router.flush();
    const received = keys.isPressed;
    scene.router.press(key, false);
    scene.router.flush();
    await settle(ms);
    return received && !keys.isPressed;
  }
  return { app, scene, system, diagnostics, traffic, settle, focus, press };
}

for (const journey of ["Home rows", "Detail and Back"]) {
  it.runIf(process.env.RNR_TEST_ENGINE === "direct")(
    `keeps the same owners after 10 and 40 laps of ${journey}`,
    async () => {
      const elements = watchRemovedElements();
      vi.useFakeTimers();
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const yoga = watchYogaNodes();
      const paragraphs = watchParagraphs();
      let fixture: ReturnType<typeof mount> | undefined;
      let timersAfterDisposal: number;
      try {
        fixture = mount();
        const { app, scene, system, diagnostics, traffic, settle, focus, press } = fixture;
        await settle(30);
        expect(focus()).toBe("profile:0");
        expect(await press("OK", 1_000)).toBe(true);
        expect(focus()).toBe(card(0));
        expect(app.inputSnapshot().targets).toBeGreaterThanOrEqual(homeRows.flat().length);
        const initial = diagnostics();
        expect(initial.leased).toBeGreaterThan(0);
        expect(initial.liveLeases).toBeGreaterThan(initial.leased);
        expect(traffic().textDraws).toBeGreaterThan(0);
        expect(traffic().pngWrites).toBeGreaterThan(0);
        expect(elements.removed).toBeGreaterThan(0);
        expect(elements.ownership.placementOwners).toBeGreaterThan(0);
        expect(elements.ownership.placedTags).toBeGreaterThan(0);
        expect(scene.openSubscriptions).toBeGreaterThan(0);
        expect(system.listenerCount).toBeGreaterThan(0);
        expect(scene.created).toBeGreaterThan(scene.nodes.size - 1);
        expect(yoga.live).toBeGreaterThan(0);

        const homeObservers = app.inputSnapshot().observers;
        // Growing a list of diagnostic objects would add to the heap slope
        // we are trying to measure. Keep full records only at checkpoints.
        const checkpoints = [];
        const history: Record<string, Float64Array> = Object.create(null);
        let firstMismatch: string | undefined;
        for (let lap = 1; lap <= 40; lap++) {
          elements.beginLap(lap);
          let missed = 0;
          const move = async (key: string, expected: string, ms = 600) => {
            const from = focus();
            if (!(await press(key, ms)))
              firstMismatch ??= `lap ${lap} incomplete press and release for ${key}`;
            const { focusedID: to, focusedEnabled } = app.inputSnapshot();
            const target = scene.router.physical;
            if (from === to) missed++;
            if (to !== expected)
              firstMismatch ??= `lap ${lap} ${key} ${from} to ${to}, expected ${expected}`;
            else if (!focusedEnabled || !target || scene.nodes.get(target.id) !== target)
              firstMismatch ??= `lap ${lap} ${key} has no live enabled target for ${expected}`;
            else if (target.fields.id !== expected)
              firstMismatch ??= `lap ${lap} ${key} router ${String(target.fields.id)}, JS ${to}`;
          };
          if (journey === "Home rows") {
            for (let row = 1; row < homeRows.length; row++) await move("down", card(row));
            for (let row = homeRows.length - 2; row >= 0; row--) await move("up", card(row));
          } else {
            const before = elements.removed;
            await move("OK", "heavy:play", 1_000);
            if (app.inputSnapshot().observers !== homeObservers + 1)
              firstMismatch ??= `lap ${lap} expected one additional Detail Back handler`;
            const lastRow = `heavy:related:row:${relatedRows.length - 1}`;
            expect([...scene.nodes.values()].some((n) => n.fields.id === lastRow)).toBe(true);
            await move("back", card(0));
            if (app.inputSnapshot().observers !== homeObservers)
              firstMismatch ??= `lap ${lap} Home observer count changed after Back`;
            expect(elements.removed).toBeGreaterThan(before);
          }

          // A forwarded arrow can still arrive at the correct card. Track
          // that change in routing separately from a missed press.
          const routes = { preparedArrows: 0, forwardedArrows: 0 };
          for (const event of scene.router.keyEvents) {
            if (event.moved === true) routes.preparedArrows++;
            else if (typeof event.forwarded === "number") routes.forwardedArrows++;
          }
          // Drop only recorder history. Leave all live maps, timers and
          // subscriptions intact so the next lap can expose extra owners.
          scene.operations.length = scene.published.length = 0;
          scene.router.tables.length = scene.router.keyEvents.length = 0;
          log.mockClear();
          const reachable = await elements.reachable();
          const { memory } = reachable;
          const { focusedID, targets, observers } = app.inputSnapshot();
          const sample = {
            lap,
            missed,
            routes,
            lostKeyEvents: scene.router.lostKeys,
            heapBytes: memory.heapUsed,
            externalBytes: memory.external,
            arrayBufferBytes: memory.arrayBuffers,
            yogaArenaBytes: yoga.arenaBytes,
            removalsSoFar: elements.removed,
            taggedRemovalsSoFar: reachable.taggedRemovals,
            viewsObservedSoFar: reachable.viewsObserved,
            sceneNodesCreated: scene.created,
            rasterCommands: traffic(),
            oldestRetainedLap: reachable.oldestLap,
            focusedID,
            counts: {
              ...elements.ownership,
              ...elements.pendingInput(),
              ...paragraphs.counts(),
              nodes: scene.nodes.size,
              yogaNodes: yoga.live,
              reachableRemovedRecords: scene.reachableRemovedRecords(),
              listeners: scene.listenerCount,
              systemListeners: system.listenerCount,
              openSubscriptions: scene.openSubscriptions,
              timers: vi.getTimerCount(),
              rasters: diagnostics(),
              rasterizedTitles: rasterizedTitles(scene),
              targets,
              routerEntries: scene.router.nodes?.size ?? 0,
              pendingReports: scene.router.outbox.length,
              pendingArrows: scene.router.forwarded - scene.router.acknowledged,
              observers,
              reachableRemovedElements: reachable.count,
              removedTagsStillBound: reachable.stillBound,
              reachableUnboundViews: reachable.unboundViews,
              reachableRemovedByType: reachable.byType,
            },
          };
          // Repeated calls can grow V8's compiled code even with a stable
          // scene. Keep this diagnostic out of the renderer assertions.
          if (lap === 10 || lap === 40)
            checkpoints.push({
              ...sample,
              v8Code: getHeapCodeStatistics(),
              // Inspect the host timeline without storing entries or clearing other tests' data.
              hostMarks: hostPerformance.getEntriesByType("mark").length,
              hostMeasures: hostPerformance.getEntriesByType("measure").length,
            });
          const counters = {
            ...sample.counts,
            ...sample.counts.rasters,
            ...routes,
            retiredHandles: Object.values(sample.counts.reachableRemovedRecords).reduce(
              (sum, value) => sum + value,
              0,
            ),
            heapBytes: sample.heapBytes,
            externalBytes: sample.externalBytes,
            arrayBufferBytes: sample.arrayBufferBytes,
            yogaArenaBytes: sample.yogaArenaBytes,
            missed,
          };
          for (const [name, value] of Object.entries(counters)) {
            if (typeof value !== "number") continue;
            (history[name] ??= new Float64Array(40))[lap - 1] = value;
          }
        }
        const [early, late] = checkpoints;
        const { heapBytes, missed, ...measurements } = history;
        // A transient rise after warmup can disappear by the last lap.
        const changed: Record<string, number[]> = {};
        for (const [name, values] of Object.entries(measurements))
          if (values.some((value, index) => index > 9 && value !== values[9]))
            changed[name] = Array.from(values);
        console.info(journey, {
          checkpoints: JSON.stringify(checkpoints),
          heapBytes: Array.from(heapBytes),
          missed: Array.from(missed),
          changedAfterWarmup: JSON.stringify(changed),
          lostKeyEvents: scene.router.lostKeys,
        });
        expect(firstMismatch).toBeUndefined();
        expect(missed.reduce((sum, value) => sum + value, 0)).toBe(0);
        expect(scene.router.lostKeys).toBe(0);
        expect(early.focusedID).toBe(card(0));
        expect(late.focusedID).toBe(card(0));
        expect(early.taggedRemovalsSoFar).toBeGreaterThan(0);
        expect(early.viewsObservedSoFar).toBeGreaterThan(0);
        expect(early.counts.paragraphCaches).toBeGreaterThan(0);
        // Each shelf heading plus the hero title and synopsis use letter spacing.
        // Both checkpoints could otherwise be comparing the plain text fallback.
        expect(early.counts.rasterizedTitles).toBe(homeRows.length + 2);
        expect(late.counts.rasterizedTitles).toBe(homeRows.length + 2);
        expect(late.counts, "lap 40 compared with lap 10").toEqual(early.counts);
      } finally {
        try {
          await fixture?.app.dispose();
          // Drain next-turn callbacks without waiting out a scroll indicator
          // or a bitmap deadline that should have been cancelled on unmount.
          await vi.advanceTimersByTimeAsync(1);
          timersAfterDisposal = vi.getTimerCount();
        } finally {
          paragraphs.restore();
          yoga.restore();
          elements.restore();
          log.mockRestore();
          vi.useRealTimers();
        }
      }
      const { app, scene, system, diagnostics } = fixture;
      expect(timersAfterDisposal).toBe(0);
      expect(yoga.live).toBe(0);
      expect(scene.nodes.size).toBe(1);
      expect(scene.nodes.get(scene.root.id)).toBe(scene.root);
      expect(scene.listenerCount).toBe(0);
      expect(scene.openSubscriptions).toBe(0);
      expect(system.listenerCount).toBe(0);
      expect(scene.router.physical).toBeUndefined();
      expect(app.inputSnapshot()).toEqual({
        focusedID: null,
        focusedEnabled: false,
        targets: 0,
        observers: 0,
      });
      expect(diagnostics()).toEqual({
        entries: 0,
        bytes: 0,
        pending: 0,
        leased: 0,
        liveLeases: 0,
        files: 0,
      });
    },
    120_000,
  );
}

// A covered screen can keep its previous native children until reveal.
// Compare the same mask replaced alone and inside a keyed group.
for (const grouped of [false, true]) {
  const shape = grouped ? "grouped" : "leaf";
  it.runIf(process.env.RNR_TEST_ENGINE === "direct")(
    `releases old leases after revealing 40 covered ${shape} mask replacements`,
    async () => {
      const viewport = { width: 120, height: 100 };
      const style = { width: 40, height: 40 };
      const layout = { style, composedMask: true, radiusStyle: { borderRadius: 4 } };
      const port = new LapSceneGraph(() => {});
      const { provider, diagnostics, traffic, reportDecodes } = lapRasters();
      const decoded: number[] = [];
      vi.useFakeTimers();
      const yoga = watchYogaNodes();
      let unmount: (() => void) | undefined;
      try {
        const scene = new DirectScene(port, {
          viewport,
          text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
          textRaster: provider,
        });
        const root = createDirectReconciler(scene);
        unmount = () => root.unmount();
        const render = (key: number, hidden: boolean) => {
          const observe = () => decoded.push(key);
          const mask = createElement("maskGroup", {
            key,
            layout,
            events: { maskBitmapWidth: observe, maskBitmapHeight: observe },
          });
          root.render(
            createElement(
              "group",
              { layout: { style: hidden ? { ...viewport, display: "none" } : viewport } },
              grouped ? createElement("group", { key, layout: { style } }, mask) : mask,
            ),
          );
        };
        const counts = () => {
          const screen = scene.root.children[0];
          if (screen?.kind !== "element") throw Error("Missing cover");
          return {
            heldRemovals: screen.heldRemovals?.size ?? 0,
            nodes: port.nodes.size,
            yogaNodes: yoga.live,
            listeners: port.listenerCount,
            openSubscriptions: port.openSubscriptions,
            ...diagnostics(),
          };
        };
        render(0, false);
        await vi.advanceTimersByTimeAsync(0);
        reportDecodes(port);
        expect(decoded).toEqual([0, 0]);
        const initial = counts();
        expect(initial.yogaNodes).toBeGreaterThan(0);
        expect(initial.liveLeases).toBe(1);
        expect(initial.listeners).toBe(2);
        expect(initial.openSubscriptions).toBe(2);
        render(0, true);
        expect(port.root.children[0].fields.visible).toBe(false);
        const covered = [];
        for (let lap = 1; lap <= 40; lap++) {
          render(lap, true);
          await vi.advanceTimersByTimeAsync(32);
          if (lap === 10 || lap === 40) covered.push({ lap, ...counts() });
        }
        render(40, false);
        await vi.advanceTimersByTimeAsync(600);
        reportDecodes(port);
        const revealed = counts();
        console.info(`Covered ${shape} masks`, JSON.stringify({ initial, covered, revealed }));
        expect(decoded).toEqual([0, 0, 40, 40]);
        expect(port.created).toBeGreaterThan(40);
        expect(traffic().pngWrites).toBe(1);
        expect(revealed).toEqual(initial);
      } finally {
        try {
          unmount?.();
        } finally {
          try {
            provider.dispose();
          } finally {
            yoga.restore();
            vi.useRealTimers();
          }
        }
      }
      expect(yoga.live).toBe(0);
      expect(diagnostics().liveLeases).toBe(0);
      expect(port.nodes.size).toBe(1);
      expect(port.listenerCount).toBe(0);
      expect(port.openSubscriptions).toBe(0);
    },
  );
}

// A hidden child can leave the native tree while the screen still has
// its layout saved for reveal. Compare removing its handler first with
// keeping the handler until the child leaves.
for (const removeHandler of [false, true]) {
  const action = removeHandler ? "clearing" : "keeping";
  it.runIf(process.env.RNR_TEST_ENGINE === "direct")(
    `checks removed leaves after ${action} their layout handlers under cover`,
    async () => {
      const viewport = { width: 120, height: 100 };
      const style = { width: 20, height: 10 };
      const port = new RecordingSceneGraph();
      const root = createDirectRoot(port, {
        viewport,
        text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
      });
      const onLayout = vi.fn();
      const render = (hidden: boolean, key?: number, measure = true) => {
        const layout = { style, onLayout: measure ? onLayout : undefined };
        root.render(
          createElement(
            "group",
            { layout: { style: hidden ? { ...viewport, display: "none" } : viewport } },
            key === undefined ? null : createElement("rectangle", { key, layout }),
          ),
        );
      };
      const elements = watchRemovedElements();
      const defer = DirectScene.prototype.deferCoveredLayout;
      let prepared = 0;
      DirectScene.prototype.deferCoveredLayout = function (this: DirectScene, node, rect) {
        const saved = defer.call(this, node, rect);
        if (saved) prepared++;
        return saved;
      };
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        render(false);
        await root.whenCommitted();
        const covered = [];
        for (let lap = 1; lap <= 40; lap++) {
          elements.beginLap(lap);
          render(true, lap);
          await vi.advanceTimersByTimeAsync(32);
          if (removeHandler) render(true, lap, false);
          render(true);
          await vi.advanceTimersByTimeAsync(32);
          if (lap === 10 || lap === 40) {
            expect(port.nodes.size).toBe(2);
            expect(elements.removed).toBe(lap);
            const { count, oldestLap } = await elements.reachable();
            covered.push({ lap, count, oldestLap });
          }
        }
        expect(prepared).toBe(40);
        render(false);
        await root.whenCommitted();
        const revealed = await elements.reachable();
        console.info(
          `Covered leaves ${action} handlers`,
          JSON.stringify({ covered, revealed: revealed.count }),
        );
        expect(onLayout).not.toHaveBeenCalled();
        expect(revealed.count).toBe(0);
      } finally {
        DirectScene.prototype.deferCoveredLayout = defer;
        elements.restore();
        vi.useRealTimers();
        root.unmount();
      }
    },
  );
}

it("acknowledges a cleared and reissued mask without replaying an unchanged address", async () => {
  const scene = new LapSceneGraph(() => {});
  const { provider, reportDecodes, traffic } = lapRasters();
  const mask = scene.create("maskGroup");
  scene.insert(scene.root, mask);
  const width = vi.fn();
  const unsubscribe = scene.subscribe(mask, "maskBitmapWidth", width);
  try {
    const lease = await provider.acquirePixels!({
      kind: "mask",
      key: "clip",
      width: 2,
      height: 1,
      pixels: new Uint8Array(8),
    });
    try {
      const issue = () => {
        scene.set(mask, "maskUri", lease.image.uri);
        reportDecodes(scene);
      };
      issue();
      issue();
      expect(width).toHaveBeenCalledExactlyOnceWith(2);
      scene.set(mask, "maskUri", null);
      issue();
      expect(width.mock.calls).toEqual([[2], [2]]);
      expect(traffic().pngWrites).toBe(1);
    } finally {
      lease.release();
    }
  } finally {
    unsubscribe();
    scene.remove(scene.root, mask);
    provider.dispose();
  }
});
