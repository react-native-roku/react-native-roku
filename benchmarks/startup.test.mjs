import assert from "node:assert/strict";
import test from "node:test";
import { checkBudgets, median, readLaunch, summarize } from "./startup.mjs";

// Console lines as port 8085 delivered them for one Roku Ultra launch (November 28, 2026).
const launch = [
  [1810, "11-28 14:32:28.310 sdkl [beacon.signal] |AppLaunchInitiate ---------> TimeBase(0 ms)"],
  [2082, "------ Running dev 'React Native Roku Hello' main ------"],
  [2900, "[TS]: RNR_T host-create 1764340349000"],
  [3217, "11-28 14:32:29.716 sdkl [beacon.signal] |AppLaunchChainComplete ----> Duration(1549 ms)"],
  [3300, "[TS]: RNR_T committed 1764340350406"],
  [4717, '[TS]: RNR_HOST_READY {"application":"HelloRoku"}'],
  [
    4836,
    "11-28 14:32:31.334 sdkl [beacon.signal] |AppLaunchComplete ---------> Duration(3024 ms : 2774 ms)",
  ],
  [4907, "11-28 14:32:31.406 app  [beacon.report] |AppLaunchChainComplete ----> Duration(1799 ms)"],
].map(([t, text]) => ({ t, text }));

test("a launch is read from Roku's beacons and the host markers", () => {
  const result = readLaunch(launch);
  assert.equal(result.chainMs, 1549);
  assert.equal(result.launchCompleteMs, 3024);
  assert.equal(result.mainToReadyMs, 4717 - 2082);
  assert.deepEqual(result.phases, { "host-create": 0, committed: 1406 });
});

test("a build without startup markers has no phases, and frozen launches are counted apart", () => {
  const plain = readLaunch(launch.filter(({ text }) => !text.includes("RNR_T")));
  assert.equal(plain.phases, undefined);
  const summary = summarize([
    { label: "a", ...plain },
    { label: "a", ...plain, launchCompleteMs: 3100 },
    { label: "a", frozen: true },
    { label: "b", ...readLaunch(launch) },
  ]);
  assert.equal(summary.a.launches, 3);
  assert.equal(summary.a.frozen, 1);
  assert.equal(summary.a.launchCompleteMs, 3062);
  assert.equal(summary.b.phases.committed, 1406);
  assert.equal(median([]), null);
});

test("a budget passes on the median from Main to host ready and fails on a frozen launch", () => {
  const ready = (mainToReadyMs) => ({ label: "large", mainToReadyMs });
  const summary = summarize([ready(4400), ready(4420), ready(9000)]);
  assert.deepEqual(checkBudgets(summary, ["large:5500"]), {
    large: { budgetMs: 5500, mainToReadyMs: 4420, frozen: 0, passed: true },
  });
  assert.equal(checkBudgets(summary, ["large:4000"]).large.passed, false);
  const froze = summarize([ready(4400), { label: "large", frozen: true }]);
  assert.equal(checkBudgets(froze, ["large:5500"]).large.passed, false);
  assert.equal(checkBudgets(summary, ["missing:5500"]).missing.passed, false);
  assert.throws(() => checkBudgets(summary, ["large"]), /label:MS/);
});
