import { Session } from "node:inspector/promises";

/** Precise V8 function entry counts from the host bundle, with no samples or clocks. */
export async function startJsCalls(url) {
  const session = new Session();
  session.connect();
  try {
    await session.post("Profiler.enable");
    await session.post("Profiler.startPreciseCoverage", { callCount: true, detailed: false });
  } catch (error) {
    session.disconnect();
    throw error;
  }
  const seen = new Set();
  return {
    async take() {
      const { result } = await session.post("Profiler.takePreciseCoverage");
      let jsFunctionCalls = 0;
      let firstJsFunctionCalls = 0;
      for (const script of result) {
        if (script.url !== url) continue;
        for (const { ranges } of script.functions) {
          const { count, startOffset, endOffset } = ranges[0];
          if (!count) continue;
          jsFunctionCalls += count;
          const body = `${startOffset}:${endOffset}`;
          if (!seen.has(body)) {
            firstJsFunctionCalls++;
            seen.add(body);
          }
        }
      }
      return { jsFunctionCalls, firstJsFunctionCalls };
    },
    close() {
      session.disconnect();
    },
  };
}
