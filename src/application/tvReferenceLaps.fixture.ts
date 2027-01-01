import { DirectFonts } from "../direct/fonts";
import { TextRasterCache } from "../graphics/TextRasterCache";
import type { TextRasterLease, TextRasterProvider } from "../graphics/textRaster.types";
import type { ParagraphLayoutCache } from "../layout/paragraphCache";
import type { PreparedTextMetrics } from "../layout/preparedTextMetrics";
import Yoga, { yogaMemory, type YogaNode } from "../layout/yoga";
import type { SceneFieldListener, SceneNodeRef, SceneValue } from "../scene/sceneGraph.types";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { recordedBitmapUri } from "../testing/recordedBitmap.fixture";
import type { RecordedSceneNode, RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const textPrefix = "fixture:/draw/";

// A stable bitmap count says nothing about cached line breaks. Observe each
// font cache once without retaining the metrics or the measured strings.
export function watchParagraphs() {
  const metrics = DirectFonts.prototype.metrics;
  const seen = new WeakSet<ParagraphLayoutCache>();
  const refs = new Set<WeakRef<ParagraphLayoutCache>>();
  DirectFonts.prototype.metrics = function (this: DirectFonts, style) {
    const result: PreparedTextMetrics = metrics.call(this, style);
    const cache = result.paragraphs;
    if (cache && !seen.has(cache)) {
      if (typeof WeakRef === "undefined") throw Error("Counting paragraph caches needs WeakRef");
      seen.add(cache);
      refs.add(new WeakRef(cache));
    }
    return result;
  };
  return {
    counts() {
      let paragraphLayouts = 0;
      for (const ref of refs) {
        const cache = ref.deref();
        if (cache) paragraphLayouts += cache.size;
        else refs.delete(ref);
      }
      return { paragraphCaches: refs.size, paragraphLayouts };
    },
    restore() {
      DirectFonts.prototype.metrics = metrics;
    },
  };
}

// Layout-only views have no recording handle. Count their allocations even
// when the JS wrapper can collect without a matching Yoga destroy.
export function watchYogaNodes() {
  const { createWithConfig, destroy } = Yoga.Node;
  const active = new WeakSet<YogaNode>();
  let live = 0;
  Yoga.Node.createWithConfig = (config) => {
    const node = createWithConfig(config);
    active.add(node);
    live++;
    return node;
  };
  Yoga.Node.destroy = (node) => {
    if (!active.delete(node)) throw Error("Unexpected or repeated Yoga node destruction");
    destroy(node);
    live--;
  };
  return {
    get live() {
      return live;
    },
    get arenaBytes() {
      return yogaMemory.HEAP32.byteLength;
    },
    restore() {
      Yoga.Node.createWithConfig = createWithConfig;
      Yoga.Node.destroy = destroy;
    },
  };
}

export class LapSceneGraph extends RoutedSceneGraph {
  private readonly records = new Set<WeakRef<RecordedSceneNode>>();
  readonly decoded = new WeakMap<SceneNodeRef, string>();
  created = 0;
  openSubscriptions = 0;

  override create(type: string) {
    const node = super.create(type);
    if (typeof WeakRef === "undefined") throw Error("Counting retired handles needs WeakRef");
    this.records.add(new WeakRef(node));
    this.created++;
    return node;
  }

  override set(ref: SceneNodeRef, field: string, value: SceneValue) {
    super.set(ref, field, value);
    // A retry can clear and reissue the same cached address between samples.
    if (field !== "maskUri" && field !== "rnrBitmap" && field !== "uri") return;
    const uri = field === "maskUri" ? value : recordedBitmapUri(this.nodes.get(ref.id));
    if (uri !== this.decoded.get(ref)) this.decoded.delete(ref);
  }

  // A field or router can still hold a handle after removal from the scene
  // map. Sample after the same collection as the renderer Elements.
  reachableRemovedRecords() {
    const byType: Record<string, number> = Object.create(null);
    for (const ref of this.records) {
      const node = ref.deref();
      if (!node) this.records.delete(ref);
      else if (this.nodes.get(node.id) !== node) byType[node.type] = (byType[node.type] ?? 0) + 1;
    }
    return byType;
  }

  // RecordingSceneGraph removes listeners along with their node. Count the
  // renderer's own cleanup independently, without keeping retired callbacks.
  override subscribe(node: SceneNodeRef, field: string, listener: SceneFieldListener) {
    const release = super.subscribe(node, field, listener);
    this.openSubscriptions++;
    let active = true;
    return () => {
      if (!active) return;
      release();
      active = false;
      this.openSubscriptions--;
    };
  }
}

/** Keep the actual cache and queue. Only the file transport is simulated. */
export function lapRasters() {
  const dimensions = new Map<string, { width: number; height: number }>();
  // A steady cache size can hide repeated eviction and redrawing. Count
  // issued commands without retaining their source bytes or text runs.
  const totals = { textDraws: 0, pngWrites: 0, pngBytes: 0, deletes: 0 };
  const cache = new TextRasterCache(
    {
      async draw(runs, name) {
        const uri = textPrefix + name;
        const { width, height } = runs[0];
        dimensions.set(uri, { width, height });
        totals.textDraws++;
        return uri;
      },
      async mask() {
        throw Error("Expected native text drawing");
      },
      async write(name, bytes) {
        const uri = `fixture:/${name}`;
        const png = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        dimensions.set(uri, { width: png.getUint32(16), height: png.getUint32(20) });
        totals.pngWrites++;
        totals.pngBytes += bytes.byteLength;
        return uri;
      },
      async delete(uri) {
        totals.deletes++;
        dimensions.delete(uri);
      },
      dispose() {
        dimensions.clear();
      },
    },
    undefined,
    undefined,
    true,
  );

  // The cache counts a shared mask once, even if a hundred cards still
  // hold it. Count outstanding releases without keeping a list of owners.
  let liveLeases = 0;
  function track(lease: TextRasterLease): TextRasterLease {
    liveLeases++;
    let active = true;
    return {
      image: lease.image,
      release() {
        if (!active) return;
        lease.release();
        active = false;
        liveLeases--;
      },
    };
  }
  const provider: TextRasterProvider = {
    acquire: (request) => cache.acquire(request).then(track),
    acquireInline: (request) => cache.acquireInline(request).then(track),
    acquirePixels: (request) => cache.acquirePixels(request).then(track),
    resumeQueued: cache.resumeQueued,
    dispose: () => cache.dispose(),
  };
  const diagnostics = () => ({ ...cache.diagnostics(), liveLeases, files: dimensions.size });
  const traffic = () => ({ ...totals });

  function reportDecodes(scene: LapSceneGraph) {
    const { decoded } = scene;
    for (const node of scene.nodes.values()) {
      const text = recordedBitmapUri(node);
      if (text?.startsWith(textPrefix) && decoded.get(node) !== text) {
        if (!dimensions.has(text)) throw Error(`Missing text bitmap ${text}`);
        decoded.set(node, text);
        scene.emit(node, "loadStatus", "ready");
      }
      if (node.type !== "maskGroup") continue;
      const uri = node.fields.maskUri;
      if (typeof uri !== "string" || !uri || decoded.get(node) === uri) continue;
      const size = dimensions.get(uri);
      if (!size) throw Error(`Missing mask bitmap ${uri}`);
      decoded.set(node, uri);
      scene.emit(node, "maskBitmapWidth", size.width);
      scene.emit(node, "maskBitmapHeight", size.height);
    }
  }

  return { provider, diagnostics, traffic, reportDecodes };
}

export function rasterizedTitles(scene: RecordingSceneGraph) {
  let count = 0;
  for (const node of scene.nodes.values())
    if (recordedBitmapUri(node)?.startsWith(textPrefix)) count++;
  return count;
}
