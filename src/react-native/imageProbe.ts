import { RokuHostError, type SceneGraphPort, type SceneNodeRef } from "../scene/sceneGraph.types";

/** Loads an image through the device's own Poster node, without showing it. */
export interface ImageProbe {
  load(
    uri: string,
    purpose?: "prefetch",
  ): Promise<{ readonly width: number; readonly height: number }>;
  /** Stops pending loads; they reject. */
  retire(): void;
}

/** How long a probe waits for the Poster before it gives up. */
export const imageProbeTimeoutMs = 30_000;

/**
 * Shares concurrent requests of the same kind and address through a Poster attached to
 * the scene with zero opacity and then removed. The size is what the Poster
 * reports after it decoded the bitmap, so success is always a real load.
 */
export function createImageProbe(
  port: SceneGraphPort,
  active: () => boolean,
  viewport: { width: number; height: number },
): ImageProbe {
  const pending = new Map<string, Promise<{ width: number; height: number }>>();
  const retirers = new Set<() => void>();
  const start = (uri: string, key: string, prefetch: boolean) =>
    new Promise<{ width: number; height: number }>((resolve, reject) => {
      let node: SceneNodeRef | undefined;
      const unsubscribe: Array<() => void> = [];
      let width = 0,
        height = 0,
        ready = false,
        done = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (error?: RokuHostError) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        retirers.delete(retire);
        pending.delete(key);
        for (const release of unsubscribe) release();
        if (error) reject(error);
        else resolve({ width, height });
        if (node) {
          const poster = node;
          port.batch(() => port.remove(port.root, poster));
        }
      };
      const retire = () =>
        finish(new RokuHostError("C08_IMAGE_RETIRED", `The screen closed while loading ${uri}`));
      const check = () => {
        if (ready && width > 0 && height > 0) finish();
      };
      try {
        retirers.add(retire);
        const poster = (node = port.create("poster"));
        unsubscribe.push(
          port.subscribe(poster, "bitmapWidth", (value) => {
            width = Number(value);
            check();
          }),
          port.subscribe(poster, "bitmapHeight", (value) => {
            height = Number(value);
            check();
          }),
          port.subscribe(poster, "loadStatus", (value) => {
            if (value === "ready") {
              ready = true;
              check();
            } else if (value === "failed")
              finish(new RokuHostError("C08_IMAGE_LOAD", `Native Poster failed to load ${uri}`));
          }),
        );
        timer = setTimeout(
          () => finish(new RokuHostError("C08_IMAGE_TIMEOUT", `Loading ${uri} took too long`)),
          imageProbeTimeoutMs,
        );
        // Listeners come first, then the address, so no early report is missed.
        port.batch(() => {
          port.set(poster, "opacity", 0);
          port.set(poster, "width", 1);
          port.set(poster, "height", 1);
          if (prefetch) {
            port.set(poster, "loadDisplayMode", "limitSize");
            port.set(poster, "loadWidth", Math.max(1, Math.round(viewport.width)));
            port.set(poster, "loadHeight", Math.max(1, Math.round(viewport.height)));
          }
          port.insert(port.root, poster);
          port.set(poster, "uri", uri);
        });
      } catch (error) {
        finish(
          error instanceof RokuHostError
            ? error
            : new RokuHostError("C08_IMAGE_LOAD", `Could not start loading ${uri}`),
        );
      }
    });
  return {
    load(uri, purpose) {
      if (!active())
        return Promise.reject(
          new RokuHostError("C08_IMAGE_RETIRED", "The native root has been unmounted"),
        );
      // A bounded prefetch cannot report the image's intrinsic dimensions.
      const key = (purpose === "prefetch" ? "prefetch:" : "size:") + uri;
      let load = pending.get(key);
      if (!load) {
        load = start(uri, key, purpose === "prefetch");
        pending.set(key, load);
      }
      return load;
    },
    retire() {
      for (const retire of [...retirers]) retire();
    },
  };
}

const probes: ImageProbe[] = [];
/** The most recently mounted native root loads images for `Image.getSize` and `Image.prefetch`. */
export function registerImageProbe(probe: ImageProbe): () => void {
  probes.push(probe);
  return () => {
    const index = probes.indexOf(probe);
    if (index >= 0) probes.splice(index, 1);
    probe.retire();
  };
}
export function currentImageProbe(): ImageProbe | undefined {
  return probes[probes.length - 1];
}
