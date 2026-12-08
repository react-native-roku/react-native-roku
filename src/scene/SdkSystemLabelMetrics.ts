import { warnOnce } from "../host/degrade";
import type { SystemLabelMetrics, SystemLabelSize } from "../layout/textLayout";
import { SdkRequestNode } from "./SdkRequestNode";
import type { SceneGraphPort } from "./sceneGraph.types";

type Label = Parameters<SystemLabelMetrics>[0][number];
type Sizes = Map<string, SystemLabelSize>;

/** The render thread can size an unbounded Label even after the SDK has lost
 * its packaged Font handles. Ask only for new strings on the fallback path. */
export class SdkSystemLabelMetrics {
  private readonly port: SdkRequestNode;
  private readonly cache: Sizes = new Map();
  private readonly pending = new Map<string, Promise<Sizes>>();
  private retryAfter = 0;

  constructor(scene: SceneGraphPort, component: string) {
    this.port = new SdkRequestNode(scene, component, false, 1000);
  }

  readonly measure: SystemLabelMetrics = async (labels) => {
    const keys = labels.map(({ font, text }) => font + "\0" + text);
    const missing = new Map<string, Label>();
    if (Date.now() >= this.retryAfter) {
      keys.forEach((key, i) => {
        if (!this.cache.has(key) && !this.pending.has(key) && labels[i].text.length <= 8192)
          missing.set(key, labels[i]);
      });
    }
    if (missing.size) {
      const requested = [...missing.keys()];
      const batch = this.load(missing).finally(() => {
        for (const key of requested) this.pending.delete(key);
      });
      for (const key of requested) this.pending.set(key, batch);
    }
    return Promise.all(
      keys.map(
        (key) => this.cache.get(key) ?? this.pending.get(key)?.then((sizes) => sizes.get(key)),
      ),
    );
  };

  private async load(missing: Map<string, Label>): Promise<Sizes> {
    const sizes: Sizes = new Map();
    // A new system face can return zero bounds before its first native draw.
    // Retry only missing lines, before the current paint, even if no further
    // React commit or remote key arrives.
    for (let attempt = 0; attempt < 2 && missing.size && Date.now() >= this.retryAfter; attempt++) {
      const entries = [...missing];
      try {
        for (let from = 0; from < entries.length; from += 32) {
          const group = entries.slice(from, from + 32);
          const reply = await this.port.request({ labels: group.map(([, label]) => label) });
          if (!Array.isArray(reply) || reply.length !== group.length)
            throw Error("Incomplete system font measurement");
          group.forEach(([key], i) => {
            const size = reply[i];
            if (!(
              size &&
              Number.isFinite(size.width) &&
              size.width >= 0 &&
              Number.isFinite(size.height) &&
              size.height > 0
            ))
              return;
            missing.delete(key);
            sizes.set(key, size);
            if (key.length <= 1024) {
              this.cache.set(key, size);
              if (this.cache.size > 512) this.cache.delete(this.cache.keys().next().value!);
            }
          });
        }
      } catch {
        if (attempt === 1) {
          this.retryAfter = Math.max(this.retryAfter, Date.now() + 5000);
          warnOnce(
            "system-font-measure",
            "C04_SYSTEM_FONT_MEASURE",
            "The Roku system font could not be measured. Text uses its estimated bounds.",
          );
        }
      }
    }
    return sizes;
  }

  dispose() {
    this.retryAfter = Infinity;
    this.cache.clear();
    this.port.dispose();
  }
}
