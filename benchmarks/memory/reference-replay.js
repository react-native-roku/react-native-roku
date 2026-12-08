function p7Record(row) {
  print("P7 " + JSON.stringify(row));
}
function p7Equal(actual, expected, label) {
  if (actual !== expected) throw Error(label + ": expected " + expected + ", got " + actual);
}

async function p7Replay() {
  const native = p7CreateNative(p7Height, p7Height === 720 ? "3840X" : "4850X");
  let announced = 0;
  let ready;
  let error;
  const log = console.log;
  console.log = (...args) => {
    if (args[0] === "RNR_HOST_READY") ready = JSON.parse(args[1]);
    if (String(args[0]).startsWith("RNR_TV_SOAK_CYCLE ")) announced = Number(args[0].split(" ")[1]);
    if (!String(args[0]).startsWith("RNR_TV_SOAK_HEAP")) log(...args);
  };
  const originalError = console.error;
  console.error = (...args) => {
    originalError(...args);
    if (
      String(args[0]).startsWith("ROKU_HOST_ERROR") ||
      String(args[0]).startsWith("ROKU_RENDER_ERROR")
    )
      error = Error(args.slice(0, 4).join(" "));
  };
  async function tick(duration) {
    do {
      const step = Math.min(duration, 100);
      p6TickTimers(step);
      await p6Yield();
      native.flush();
      if (error) throw error;
      duration -= step;
    } while (duration > 0);
  }
  async function checkpoint(cycle, screen) {
    await p6Yield();
    gc();
    await p6Yield();
    gc();
    const stats = HermesInternal.getInstrumentedStats();
    const retired = typeof p8RetirementSnapshot === "function" ? p8RetirementSnapshot() : undefined;
    p7Record({ kind: "checkpoint", cycle, screen, stats, native: native.inventory(), retired });
    if (p7Snapshots && cycle > 0 && (screen === "home" || screen === "detail"))
      createHeapSnapshot(p7Output + "-" + cycle + "-" + screen + ".heapsnapshot");
  }
  p7Record({
    kind: "runtime",
    engine: p7Engine,
    height: p7Height,
    cycles: p7Cycles,
    properties: HermesInternal.getRuntimeProperties(),
  });
  await checkpoint(0, "before-sdk");
  p7LoadSdkArchive();
  native.start();
  await tick(2000);
  p7Equal(ready?.uiResolution?.height, p7Height, "SDK resolved UI height");
  p7Equal(native.focus(), "profile:0", "initial picker");
  await checkpoint(0, "picker");
  const selected = new Set(typeof p7CheckpointAt === "undefined" ? [5, 30, 60] : p7CheckpointAt);
  if (typeof p7CheckpointEvery === "number")
    for (let cycle = p7CheckpointEvery; cycle <= p7Cycles; cycle += p7CheckpointEvery)
      selected.add(cycle);
  for (let cycle = 1; cycle <= p7Cycles; cycle++) {
    const start = HermesInternal.getInstrumentedStats();
    await referenceCycle({
      journeys: p7Journeys.journeys,
      async run(name, journey) {
        const result = await runJourney(
          name,
          journey,
          {
            focus: async () => native.focus(),
            sleep: tick,
            now: () => performance.now(),
            key: async (nameOfKey) => {
              if (selected.has(cycle) && name === "open-back" && nameOfKey === "Back") {
                await tick(10_000);
                p7Equal(native.focus(), "detail:play", "settled detail");
                await checkpoint(cycle, "detail");
              }
              // The device dispatches the press, render transaction and release
              // across turns. Give each input 80 ms of virtual device time.
              native.key(nameOfKey, true);
              await tick(35);
              native.key(nameOfKey, false);
              await tick(45);
            },
          },
          { pollMs: 20 },
        );
        p7Equal(result.status, "passed", result.failure || name);
        return result.steps.at(-1).observed;
      },
      async checkpoint(screen, id) {
        await tick(10_000);
        p7Equal(native.focus(), id, screen);
        if (screen === "home-after-back" && selected.has(cycle)) await sampleHome(cycle);
      },
    });
    p7Equal(announced, cycle, "seeded catalog cycle");
    const stats = HermesInternal.getInstrumentedStats();
    p7Record({
      kind: "cycle",
      cycle,
      stats,
      allocated: stats.js_totalAllocatedBytes - start.js_totalAllocatedBytes,
    });
  }
  native.stop();
  await tick(1000);
  native.destroyAnchor();
  await tick(0);
  await checkpoint(p7Cycles, "teardown");
  p7Equal(native.inventory().activeNativeNodes, 1, "native anchor after teardown");
  p7Record({
    kind: "complete",
    engine: p7Engine,
    height: p7Height,
    cycles: p7Cycles,
    pendingTimers: p6Timers.size,
  });
  quit(0);
  function sampleHome(cycle) {
    return checkpoint(cycle, "home");
  }
}
p7Replay().catch((error) => {
  print("P7_FAILURE", error.stack || error.message);
  quit(1);
});
