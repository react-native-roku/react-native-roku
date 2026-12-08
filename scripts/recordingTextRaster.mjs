import { setTimeout as delay } from "node:timers/promises";
import { TextRasterCache } from "north-star-candidate-raster-cache";

// The recording transport uses Node timers after the application globals are masked.
const HostAbortController = AbortController;

// Native uses one Task for text draws, bitmap writes and cache eviction.
// Keep the candidate's geometry, leases, cache keys and byte budget.
export function createTimedTextRaster(latencyMs) {
  const controller = new HostAbortController();
  let tail = Promise.resolve();
  function submit(reply) {
    const result = tail.then(() => delay(latencyMs, reply, { signal: controller.signal }));
    tail = result.catch(() => {});
    return result;
  }
  const image = (name) => submit("tmp:/react-native-roku-text-host/" + name);
  return new TextRasterCache({
    draw: (_runs, name) => image(name),
    write: (name) => image(name),
    delete: () => submit(),
    dispose: () => controller.abort(),
  });
}
