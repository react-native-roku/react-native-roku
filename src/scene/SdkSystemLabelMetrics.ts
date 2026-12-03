import type { SystemLabelMetrics, SystemLabelSize } from "../layout/textLayout";
import { SdkRequestNode } from "./SdkRequestNode";
import type { SceneGraphPort } from "./sceneGraph.types";

/** The render thread can size an unbounded Label even after the SDK has lost
 * its packaged Font handles. Ask only for new strings on the fallback path. */
export class SdkSystemLabelMetrics {
  private readonly port: SdkRequestNode;
  private readonly cache = new Map<string, SystemLabelSize>();
  private retryAfter = 0;

  constructor(scene: SceneGraphPort, component: string) {
    this.port = new SdkRequestNode(scene, component, false, 1000);
  }

  readonly measure: SystemLabelMetrics = async (labels) => {
    if (Date.now() < this.retryAfter) return [];
    const keys = labels.map(({ font, text }) => font + "\0" + text);
    const result = new Map<string, SystemLabelSize>();
    const missing = new Map<string, (typeof labels)[number]>();
    keys.forEach((key, i) => {
      const cached = this.cache.get(key);
      if (cached) result.set(key, cached);
      else if (labels[i].text.length <= 8192) missing.set(key, labels[i]);
    });
    const entries = [...missing];
    try {
      for (let from = 0; from < entries.length; from += 32) {
        const batch = entries.slice(from, from + 32);
        const reply = await this.port.request({ labels: batch.map(([, label]) => label) });
        if (!Array.isArray(reply) || reply.length !== batch.length)
          throw Error("Incomplete system font measurement");
        batch.forEach(([key], i) => {
          const size = reply[i];
          if (!(
            size &&
            Number.isFinite(size.width) &&
            size.width >= 0 &&
            Number.isFinite(size.height) &&
            size.height > 0
          ))
            return;
          result.set(key, size);
          if (key.length <= 1024) {
            this.cache.set(key, size);
            if (this.cache.size > 512) this.cache.delete(this.cache.keys().next().value!);
          }
        });
      }
    } catch (error) {
      this.retryAfter = Math.max(this.retryAfter, Date.now() + 5000);
      throw error;
    }
    return keys.map((key) => result.get(key));
  };

  dispose() {
    this.retryAfter = Infinity;
    this.cache.clear();
    this.port.dispose();
  }
}
