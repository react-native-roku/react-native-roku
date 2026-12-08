async function replayDialog() {
  const app = "TVInputDemo";
  const native = p7CreateNative(p7Height, p7Height === 720 ? "3840X" : "4850X", app);
  const name = "about-open-dismiss";
  const journey = p7Journeys.journeys[name];
  const record = (row) => print("P7 " + JSON.stringify(row));
  let ready, observation, error;
  const { log, error: logError } = console;
  console.log = (...args) => {
    if (args[0] === "RNR_HOST_READY") ready = JSON.parse(args[1]);
    if (args[0] === "RNR_LAB_FOCUS") observation = JSON.parse(args[1]);
    log(...args);
  };
  console.error = (...args) => {
    logError(...args);
    if (/^ROKU_(HOST|RENDER)_ERROR/.test(String(args[0]))) error = Error(args.join(" "));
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

  function focus() {
    const physical = native.focus();
    if (physical && observation?.mode === "native" && observation.focus?.id === physical)
      return observation.focus.selector || null;
    return null;
  }

  async function checkpoint(cycle, screen) {
    await p6Yield();
    gc();
    await p6Yield();
    gc();
    const stats = HermesInternal.getInstrumentedStats();
    const retired = typeof p8RetirementSnapshot === "function" ? p8RetirementSnapshot() : undefined;
    record({ kind: "checkpoint", cycle, screen, stats, native: native.inventory(), retired });
  }

  record({
    kind: "runtime",
    engine: p7Engine,
    height: p7Height,
    cycles: p7Cycles,
    properties: HermesInternal.getRuntimeProperties(),
  });
  p7LoadSdkArchive();
  native.start();
  for (let time = 0; time < (journey.startTimeoutMs ?? 6000); time += 100) {
    await tick(100);
    if (ready && matchesExpectation(journey.start, focus())) break;
  }
  if (ready?.application !== app || ready.uiResolution.height !== p7Height)
    throw Error("Wrong application or SDK resolution: " + JSON.stringify(ready));
  await tick(1000);
  const driver = {
    focus: async () => focus(),
    sleep: tick,
    now: () => performance.now(),
    async key(key) {
      native.key(key, true);
      await tick(35);
      native.key(key, false);
      await tick(45);
    },
  };
  for (let cycle = 1; cycle <= p7Cycles; cycle++) {
    const result = await runJourney(name, journey, driver, { pollMs: 20 });
    if (result.status !== "passed") throw Error(result.failure);
    await tick(1000);
    if (!matchesExpectation(journey.start, focus()) || native.inventory().requestedExit)
      throw Error("The dismissed dialog did not restore focus to About");
    record({ kind: "cycle", cycle, focus: result.steps.map((step) => step.observed) });
    if (cycle === 1 || cycle === 5 || cycle === p7Cycles) await checkpoint(cycle, "returned");
  }
  native.stop();
  await tick(1000);
  native.destroyAnchor();
  await tick(0);
  await checkpoint(p7Cycles, "teardown");
  record({
    kind: "complete",
    engine: p7Engine,
    height: p7Height,
    cycles: p7Cycles,
    pendingTimers: p6Timers.size,
  });
  quit(0);
}

replayDialog().catch((error) => {
  print("P7_FAILURE", error.stack || error.message);
  quit(1);
});
