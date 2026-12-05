import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const idleReplyMs = 1_000;

export const journeyTickMs = 5;

export function referenceJourneys(root, { includeRowCross = false } = {}) {
  const { journeys } = JSON.parse(
    readFileSync(join(root, "examples/tv-reference/journeys.json"), "utf8"),
  );
  const names = ["open-back", "row-move"];
  if (includeRowCross) names.push("row-cross");
  return Object.fromEntries(
    names.map((name) => {
      const journey = journeys[name];
      const setup = journey.requires.flatMap((required) => journeys[required].steps);
      const occurrences = new Map();
      const steps = Array.from({ length: journey.repeat ?? 1 }, () => journey.steps)
        .flat()
        .map((step) => {
          const label = step.label ?? "data-waves";
          const occurrence = (occurrences.get(label) ?? 0) + 1;
          occurrences.set(label, occurrence);
          return { ...step, label: label + "-" + occurrence };
        });
      return [
        "tv-reference-" + name,
        {
          fixture: "tv-reference/src/App.tsx",
          start: journeys[journey.requires[0]].start,
          setup,
          steps,
        },
      ];
    }),
  );
}

/** Script the same virtual key times for both engines with room for the
 * picker and Home on the planned path. The detail timer starts its own
 * phase while the first key's focus can still be awaiting observation. */
export function referenceJourneyPhases(workload, firstDetailWaveMs, replyDelayMs) {
  const extra = replyDelayMs ?? 0;
  const profileAt = Math.max(2_035, 3 * extra + 35);
  const phases = [{ label: "startup", endMs: profileAt, keys: [] }];
  const setup = workload.setup.map((step, index) => ({
    ...step,
    atMs: profileAt + index * 30,
  }));
  let atMs = setup.at(-1).atMs + 1_520 + 3 * extra;
  phases.push({ label: "pick-profile", endMs: atMs, keys: setup });
  let openedAt;
  for (const [index, step] of workload.steps.entries()) {
    const keys = step.key ? [{ ...step, atMs }] : [];
    if (step.wait !== undefined) {
      assert.ok(openedAt !== undefined, "Expected a Select before the detail data waves");
      atMs = openedAt + step.wait + (step.label === "data-waves-1" ? 440 : 30) + 3 * extra;
      openedAt = undefined;
    } else if (workload.steps[index + 1]?.wait !== undefined) {
      openedAt = atMs;
      atMs += firstDetailWaveMs;
    } else {
      if (step.label === "right-1") atMs += 50;
      else if (step.label.startsWith("right-")) atMs += 1_030 + extra;
      else if (/^(?:down|up)-/.test(step.label)) atMs += 1_030 + 3 * extra;
      else atMs += step.label.startsWith("back-") ? 35 : 30;
    }
    phases.push({ label: step.label, endMs: atMs, keys });
  }
  // The scripted journey has a fixed final observation window. A reply
  // surviving it is an error, rather than work dropped outside the counters.
  phases.at(-1).endMs += 3 * extra;
  return phases;
}

/** Default replies arrive on the first timer tick after another commit starts.
 * The idle deadline also releases the last request on a stable screen. */
export function createReplyGate(delayMs) {
  assert.ok(
    delayMs === undefined || (Number.isSafeInteger(delayMs) && delayMs >= 0 && delayMs <= 5_000),
    "Reply delay must be between 0 and 5000 ms",
  );
  const waiting = new Set();
  let closed = false;
  return {
    get pending() {
      return waiting.size;
    },
    wait(value) {
      if (closed || delayMs === 0) return Promise.resolve(value);
      return new Promise((resolve) => {
        let late;
        const request = {
          reply() {
            clearTimeout(deadline);
            clearTimeout(late);
            waiting.delete(request);
            resolve(value);
          },
          afterCommit() {
            if (late === undefined) late = setTimeout(request.reply, 1);
          },
        };
        const deadline = setTimeout(request.reply, delayMs ?? idleReplyMs);
        waiting.add(request);
      });
    },
    commit() {
      if (delayMs === undefined) for (const request of waiting) request.afterCommit();
    },
    close() {
      closed = true;
      for (const request of waiting) request.reply();
    },
  };
}
