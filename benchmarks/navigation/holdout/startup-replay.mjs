import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fixture } from "../device-fixture.mjs";
import { inWindow, state } from "./replay.mjs";

const [zip, receipt, output] = process.argv.slice(2);
const launch = BigInt(process.env.ROKU_HOLDOUT_STARTUP_LAUNCH_NS ?? "0");
const delay = Number(process.env.ROKU_HOLDOUT_STARTUP_DELAY_MS ?? 0);
const pollInterval = Number(process.env.ROKU_HOLDOUT_STARTUP_POLL_MS ?? 70);
const warmWithUp = process.env.ROKU_HOLDOUT_STARTUP_NOOP_UP === "1";
const warmWithRewind = process.env.ROKU_HOLDOUT_STARTUP_NOOP_REWIND === "1";
assert.ok(!warmWithUp || !warmWithRewind, "Choose one startup perturbation");
assert.ok(launch > 0n, "Use the package lab holdout-startup scenario");
assert.ok(Number.isInteger(delay) && delay >= 0 && delay <= 5000, "Invalid first Down delay");
assert.ok(
  Number.isSafeInteger(pollInterval) && pollInterval > 0,
  "Invalid readiness poll interval",
);
const elapsed = (from, to) => Number(to - from) / 1e6;
mkdirSync(output, { mode: 0o700 });
const result = {
  workload: "holdout-startup",
  requestedDelayMs: delay,
  readinessPollMs: pollInterval,
  warmWithUp,
  ...(warmWithRewind && { warmWithRewind }),
  steps: [],
};
try {
  const { client, sha256 } = await fixture(zip, receipt, process.env.ROKU_BENCHMARK_HOST);
  result.sha256 = sha256;
  async function step(key, id, ready) {
    const item = { key, id, pass: false };
    result.steps.push(item);
    if (key) {
      item.readyToCommandMs = elapsed(ready, process.hrtime.bigint());
      await client.keypress(key);
    }
    const deadline = performance.now() + (key ? 5000 : 30000);
    let xml;
    do {
      xml = await client.query("app-ui");
      const sample = state(xml);
      if (
        sample.developer &&
        sample.focus.length === 1 &&
        sample.focus[0] === id &&
        inWindow(sample, id)
      ) {
        const observed = process.hrtime.bigint();
        Object.assign(item, {
          pass: true,
          mounted: sample.cards.length,
          launchToObservationMs: elapsed(launch, observed),
        });
        writeFileSync(join(output, result.steps.length + ".xml"), xml, { flag: "wx" });
        return observed;
      }
      await wait(pollInterval);
    } while (performance.now() < deadline);
    writeFileSync(join(output, "failure.xml"), xml, { flag: "wx" });
    throw Error(`No matching native state for ${id}`);
  }
  const ready = await step(null, "route-1");
  result.launchToReadyObservationMs = elapsed(launch, ready);
  if (warmWithUp) await step("Up", "route-1", ready);
  if (warmWithRewind) await step("Rev", "route-1", ready);
  const remaining = delay - elapsed(ready, process.hrtime.bigint());
  if (remaining > 0) await wait(remaining);
  await step("Down", "route-2", ready);
  await wait(240);
  await step("Down", "route-3", ready);
  result.pass = true;
} catch (error) {
  result.pass = false;
  result.error = String(error);
  process.exitCode = 1;
} finally {
  writeFileSync(join(output, "summary.json"), JSON.stringify(result, null, 2) + "\n", {
    flag: "wx",
  });
}
