import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const idleReplyMs = 1_000;

export function referenceJourneys(root) {
  const { journeys } = JSON.parse(
    readFileSync(join(root, "examples/tv-reference/journeys.json"), "utf8"),
  );
  return Object.fromEntries(
    ["open-back", "row-move"].map((name) => {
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
