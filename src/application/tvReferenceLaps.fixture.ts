import { TextRasterCache } from "../graphics/TextRasterCache";
import type { RecordedSceneNode, RecordingSceneGraph } from "../testing/RecordingSceneGraph";

/** Keep the actual cache, leases and queue. Only the file transport is simulated. */
export function lapRasters() {
  const dimensions = new Map<string, { width: number; height: number }>();
  const decoded = new WeakMap<RecordedSceneNode, string>();
  const cache = new TextRasterCache(
    {
      async draw(_runs, name) {
        return `fixture:/${name}`;
      },
      async mask() {
        throw Error("Expected native text drawing");
      },
      async write(name, bytes) {
        const uri = `fixture:/${name}`;
        const png = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        dimensions.set(uri, { width: png.getUint32(16), height: png.getUint32(20) });
        return uri;
      },
      async delete(uri) {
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

  function reportMasks(scene: RecordingSceneGraph) {
    for (const node of scene.nodes.values()) {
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

  return { cache, reportMasks };
}
