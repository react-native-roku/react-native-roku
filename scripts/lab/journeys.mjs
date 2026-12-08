// Journeys are data: a start state and a list of steps, each a key and the
// control that must have focus afterwards. The runner measures the time from
// the key to that focus and never presses a key it cannot account for.
//
//   {
//     "schema": "react-native-roku-journeys/v1",
//     "journeys": {
//       "open-back": {
//         "description": "Open the first card and come back",
//         "requires": ["pick-profile"],       // run first when the start is not already shown
//         "start": "card:0:0",                // focus expected before the first key
//         "repeat": 3,                        // run the steps this many times (default 1)
//         "steps": [
//           { "key": "Select", "expect": "detail:play", "label": "open" },
//           { "wait": 1500, "expect": "detail:play" },    // hold: focus must stay
//           { "key": "Back", "expect": "card:0:0", "label": "back" }
//         ]
//       }
//     }
//   }
//
// An expectation is a control name, a list of acceptable names, or
// { "pattern": "^nav:" } for a regular expression on the whole name.
// Safety rules, enforced by `validateJourneys` before any device is touched and
// again by the runner for every key:
//   - the focused control must match what the previous step expected (or `start`,
//     or the step's own `from`) before the key is sent; otherwise the run stops
//     without pressing anything;
//   - Select is allowed only where that expectation names the control exactly
//     (one name or a list of names), never a pattern;
//   - Home is never pressed.

import { waitForPlayback } from "./playback.mjs";

export const journeySchema = "react-native-roku-journeys/v1";
const KEYS = new Set([
  "Up",
  "Down",
  "Left",
  "Right",
  "Select",
  "Back",
  "Play",
  "Rev",
  "Fwd",
  "Info",
]);

const isExact = (expectation) =>
  typeof expectation === "string" ||
  (Array.isArray(expectation) &&
    expectation.length > 0 &&
    expectation.every((name) => typeof name === "string"));

/** True when `focus` satisfies the expectation. */
export function matchesExpectation(expectation, focus, { before, start } = {}) {
  if (focus === null || focus === undefined) return false;
  if (expectation?.relative === "changed")
    return !!before && !focus.startsWith("roku-error") && focus !== before;
  if (expectation?.relative === "start") return !!start && focus === start;
  if (typeof expectation === "string") return focus === expectation;
  if (Array.isArray(expectation)) return expectation.includes(focus);
  if (expectation && typeof expectation.pattern === "string")
    return new RegExp(expectation.pattern).test(focus);
  return false;
}

export const describeExpectation = (expectation) =>
  expectation?.playback === "advancing"
    ? "ECP playback advancing"
    : typeof expectation === "string"
      ? expectation
      : Array.isArray(expectation)
        ? expectation.join(" | ")
        : (expectation?.relative ?? `/${expectation?.pattern}/`);

function validateExpectation(expectation, where) {
  if (isExact(expectation)) return;
  if (expectation && typeof expectation === "object" && typeof expectation.pattern === "string") {
    try {
      new RegExp(expectation.pattern);
    } catch {
      throw Error(`${where}: "${expectation.pattern}" is not a regular expression`);
    }
    return;
  }
  throw Error(`${where}: expect a control name, a list of names or { "pattern": "..." }`);
}

/** Check a journeys document and return it. Throws a one-line error naming the problem. */
export function validateJourneys(document) {
  if (document?.schema !== journeySchema)
    throw Error(`Journeys must declare "schema": "${journeySchema}"`);
  const journeys = document.journeys;
  if (!journeys || typeof journeys !== "object" || !Object.keys(journeys).length)
    throw Error("Journeys must list at least one journey");
  for (const [name, journey] of Object.entries(journeys)) {
    const where = `journey ${name}`;
    validateExpectation(journey.start, `${where} start`);
    if (
      journey.startTimeoutMs !== undefined &&
      !(
        Number.isInteger(journey.startTimeoutMs) &&
        journey.startTimeoutMs > 0 &&
        journey.startTimeoutMs <= 120000
      )
    )
      throw Error(`${where}: startTimeoutMs must be within 1 to 120000 milliseconds`);
    if (!Array.isArray(journey.steps) || !journey.steps.length)
      throw Error(`${where} needs at least one step`);
    for (const required of journey.requires ?? [])
      if (!journeys[required] || required === name)
        throw Error(`${where} requires "${required}", which is not another journey`);
    if (
      journey.repeat !== undefined &&
      !(Number.isInteger(journey.repeat) && journey.repeat >= 1 && journey.repeat <= 50)
    )
      throw Error(`${where} repeat must be a whole number from 1 to 50`);
    let known = journey.start;
    journey.steps.forEach((step, index) => {
      const at = `${where} step ${index + 1}`;
      if (
        step.screenshot !== undefined &&
        (!("wait" in step) ||
          !isExact(step.expect) ||
          typeof step.screenshot !== "string" ||
          !/^[a-z][a-z0-9-]*$/.test(step.screenshot))
      )
        throw Error(`${at}: a screenshot needs a lowercase name and a wait with exact focus`);
      if (
        (step.playback || step.expect?.playback) &&
        step.timeoutMs !== undefined &&
        !(Number.isFinite(step.timeoutMs) && step.timeoutMs > 0 && step.timeoutMs <= 120000)
      )
        throw Error(`${at}: timeoutMs must be within 1 to 120000 milliseconds`);
      if ("playback" in step) {
        if (step.playback !== "closed" || "wait" in step || "key" in step || "expect" in step)
          throw Error(`${at}: use { "playback": "closed" } for an independent stop check`);
        return;
      }
      if (known?.playback && (step.key !== "Back" || step.from !== undefined))
        throw Error(`${at}: only Back can follow confirmed playback`);
      if ("wait" in step) {
        if (!(Number.isFinite(step.wait) && step.wait >= 0 && step.wait <= 60000))
          throw Error(`${at}: wait is milliseconds from 0 to 60000`);
        if (step.expect !== undefined) {
          validateExpectation(step.expect, at);
          known = step.expect;
        }
        return;
      }
      if (!KEYS.has(step.key))
        throw Error(
          `${at}: key "${step.key}" is not allowed (use ${[...KEYS].join(", ")}; never Home)`,
        );
      if (step.expect?.playback === "advancing") {
        if (step.key !== "Select" && step.key !== "Play")
          throw Error(`${at}: playback can start with Select or Play`);
        if (!isExact(step.from ?? known))
          throw Error(`${at}: starting playback needs an exact focused control`);
      } else if (!["changed", "start"].includes(step.expect?.relative))
        validateExpectation(step.expect, at);
      if (step.from !== undefined) {
        validateExpectation(step.from, `${at} from`);
        known = step.from;
      }
      if (step.key === "Select" && !isExact(known))
        throw Error(
          `${at}: Select needs the focused control named exactly before it (add "from" or an exact expect on the step before)`,
        );
      known = step.expect;
    });
    if (journey.repeat > 1) {
      // A repeated journey must end where it started, or the second round starts elsewhere.
      const last = [...journey.steps].reverse().find((step) => step.expect !== undefined);
      const startNames = isExact(journey.start) ? [].concat(journey.start) : null;
      const endNames = last && isExact(last.expect) ? [].concat(last.expect) : null;
      if (startNames && endNames && !endNames.some((name) => startNames.includes(name)))
        throw Error(
          `${where} repeats but ends on ${endNames.join(" | ")}, not its start ${startNames.join(" | ")}`,
        );
    }
  }
  return document;
}

/** The journeys to run, in order, with each one's `requires` first. */
export function planJourneys(document, selected) {
  const names = selected?.length ? selected : Object.keys(document.journeys);
  for (const name of names)
    if (!document.journeys[name])
      throw Error(
        `No journey named "${name}". Known: ${Object.keys(document.journeys).join(", ")}`,
      );
  return names;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const percentile = (values, share) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
};

/** Group measured steps by label: count, min, median, p95, max in milliseconds. */
export function summarizeSteps(steps) {
  const groups = new Map();
  for (const step of steps) {
    if (step.status !== "passed" || typeof step.ms !== "number") continue;
    const group = groups.get(step.label) ?? [];
    group.push(step.ms);
    groups.set(step.label, group);
  }
  return Object.fromEntries(
    [...groups].map(([label, values]) => [
      label,
      {
        n: values.length,
        min: Math.round(Math.min(...values)),
        median: Math.round(median(values)),
        p95: Math.round(percentile(values, 0.95)),
        max: Math.round(Math.max(...values)),
      },
    ]),
  );
}

/**
 * Run one journey. `driver` is the only way it touches the outside world:
 *   key(name)      send one remote key
 *   focus()        the focused control's name, or null
 *   now()          a monotonic clock in milliseconds
 *   sleep(ms)      wait
 *   screenshot?(name)  capture a named screenshot and return its relative filename
 *   beforeKey?(step)  wait for an optional prerequisite and return its evidence
 *   afterFocus?(step)  capture optional evidence before the next key
 *   mark?(event)   called with { kind: "key", journey, step, iteration, key, at } as each key goes out
 * Returns { name, status, steps, summary, failure? }. A failure stops the journey
 * and records what was found; nothing is pressed after it.
 */
export async function runJourney(
  name,
  journey,
  driver,
  { pollMs = 40, defaultTimeoutMs = 6000, log = () => {} } = {},
) {
  const result = {
    name,
    description: journey.description ?? "",
    status: "passed",
    steps: [],
    failure: null,
  };
  const iterations = journey.repeat ?? 1;
  const stop = (step, message) => {
    step.status = "failed";
    step.error = message;
    result.status = "failed";
    result.failure = message;
    log(`FAIL ${name} ${step.label ?? step.key}: ${message}`);
  };
  for (let iteration = 1; iteration <= iterations; iteration++) {
    let known = journey.start;
    let seen = await driver.focus();
    const start = seen;
    if (!matchesExpectation(known, seen)) {
      const step = { iteration, index: 0, label: "start", status: "failed", observed: seen };
      result.steps.push(step);
      stop(
        step,
        `journey starts with ${describeExpectation(known)} focused but the screen shows ${seen ?? "no focus"}`,
      );
      return finish(result);
    }
    for (let index = 0; index < journey.steps.length; index++) {
      const definition = journey.steps[index];
      const step = {
        iteration,
        index: index + 1,
        label:
          definition.label ??
          (definition.key ? `${definition.key.toLowerCase()}-${index + 1}` : `wait-${index + 1}`),
        key: definition.key ?? null,
        expect: definition.expect === undefined ? null : describeExpectation(definition.expect),
      };
      result.steps.push(step);
      const timeoutMs = definition.timeoutMs ?? defaultTimeoutMs;
      if (definition.playback === "closed") {
        const observation = await waitForPlayback("closed", driver, timeoutMs);
        step.playback = observation;
        if (observation.failure) {
          stop(step, observation.failure);
          return finish(result);
        }
        step.status = "passed";
        continue;
      }
      if ("wait" in definition) {
        await driver.sleep(definition.wait);
        if (definition.expect !== undefined) {
          seen = await driver.focus();
          step.observed = seen;
          if (!matchesExpectation(definition.expect, seen)) {
            stop(
              step,
              `after ${definition.wait} ms focus should be ${describeExpectation(definition.expect)} but is ${seen ?? "none"}`,
            );
            return finish(result);
          }
          known = definition.expect;
        }
        if (definition.screenshot && driver.screenshot) {
          try {
            step.screenshot = await driver.screenshot(
              `${encodeURIComponent(name)}-${iteration}-${step.index}-${definition.screenshot}`,
            );
          } catch (error) {
            stop(step, `Could not capture ${definition.screenshot}: ${error.message}`);
            return finish(result);
          }
          seen = await driver.focus();
          if (!matchesExpectation(definition.expect, seen)) {
            stop(step, `Focus changed during ${definition.screenshot}: ${seen ?? "none"}`);
            return finish(result);
          }
        }
        step.status = "passed";
        step.waitMs = definition.wait;
        continue;
      }
      // Never press without knowing where focus is.
      const precondition = definition.from ?? known;
      if (precondition?.playback) {
        step.playbackBefore = await waitForPlayback("advancing", driver, timeoutMs);
        if (step.playbackBefore.failure) {
          stop(step, `not pressing ${definition.key}: ${step.playbackBefore.failure}`);
          return finish(result);
        }
        step.before = describeExpectation(precondition);
      } else {
        seen = await driver.focus();
        step.before = seen;
      }
      if (!precondition?.playback && !matchesExpectation(precondition, seen)) {
        stop(
          step,
          `not pressing ${definition.key}: focus should be ${describeExpectation(precondition)} but is ${seen ?? "none"}`,
        );
        return finish(result);
      }
      if (definition.expect?.playback) {
        const closed = await waitForPlayback("closed", driver, 0);
        step.playbackBefore = closed;
        if (closed.failure) {
          stop(step, `not pressing ${definition.key}: ${closed.failure}`);
          return finish(result);
        }
        step.before = await driver.focus();
        if (!matchesExpectation(precondition, step.before)) {
          stop(step, `not pressing ${definition.key}: focus changed during the media query`);
          return finish(result);
        }
      }
      if (driver.beforeKey) {
        try {
          step.prerequisite = await driver.beforeKey({ journey: name, step });
          // A wait may outlive the focus it was initiated on. Never send a
          // Select based on the observation from before that wait.
          if (step.prerequisite && !precondition?.playback) {
            const current = await driver.focus();
            if (!matchesExpectation(precondition, current))
              throw Error(
                `Focus changed from ${step.before} to ${current ?? "none"} while waiting`,
              );
          }
        } catch (error) {
          stop(step, `not pressing ${definition.key}: ${error.message}`);
          return finish(result);
        }
      }
      const sentAt = driver.now();
      await driver.key(definition.key);
      const ackedAt = driver.now();
      driver.mark?.({
        kind: "key",
        journey: name,
        step: step.label,
        iteration,
        key: definition.key,
        at: sentAt,
      });
      if (definition.expect?.playback) {
        const observation = await waitForPlayback("advancing", driver, timeoutMs);
        step.playback = observation;
        step.ackMs = Math.round(ackedAt - sentAt);
        if (observation.failure) {
          stop(step, observation.failure);
          return finish(result);
        }
        step.ms = Math.round(driver.now() - sentAt);
        step.status = "passed";
        known = definition.expect;
        continue;
      }
      let previousPollAt = sentAt,
        polls = 0,
        firstChange = null,
        matched = null;
      for (;;) {
        const requestedAt = driver.now();
        seen = await driver.focus();
        const receivedAt = driver.now();
        polls++;
        if (matchesExpectation(definition.expect, seen, { before: step.before, start })) {
          matched = { requestedAt, receivedAt };
          break;
        }
        if (seen !== step.before && !firstChange)
          firstChange = { focus: seen, ms: Math.round(receivedAt - sentAt) };
        if (receivedAt - sentAt > timeoutMs) break;
        previousPollAt = requestedAt;
        const spare = pollMs - (driver.now() - requestedAt);
        if (spare > 0) await driver.sleep(spare);
      }
      step.observed = seen;
      step.ackMs = Math.round(ackedAt - sentAt);
      step.polls = polls;
      if (firstChange) step.firstChange = firstChange;
      if (!matched) {
        stop(
          step,
          `${definition.key} did not reach ${describeExpectation(definition.expect)} within ${timeoutMs} ms (focus is ${seen ?? "none"})`,
        );
        return finish(result);
      }
      // The change happened after the previous poll was sent and before this one was answered.
      step.ms = Math.round(matched.receivedAt - sentAt);
      step.lowMs = Math.max(0, Math.round(previousPollAt - sentAt));
      step.status = "passed";
      known = definition.expect?.relative ? seen : definition.expect;
      if (driver.afterFocus) {
        try {
          step.focusCapture = await driver.afterFocus({
            journey: name,
            step,
            observedAt: matched.receivedAt,
          });
        } catch (error) {
          stop(step, `Could not capture focus evidence: ${error.message}`);
          return finish(result);
        }
      }
      if (definition.settleMs) await driver.sleep(definition.settleMs);
    }
  }
  return finish(result);
}

function finish(result) {
  result.summary = summarizeSteps(result.steps);
  return result;
}

/**
 * Run journeys in order. A journey whose start is not on screen runs its
 * `requires` first (their steps are recorded with `setup: true`).
 */
export async function runJourneys(document, names, driver, options = {}) {
  const results = [];
  const log = options.log ?? (() => {});
  let lastFocus;
  const ensureStart = async (name, depth = 0) => {
    const journey = document.journeys[name];
    let seen = await driver.focus();
    const initialFocusMs = !results.length && seen == null ? options.initialFocusTimeoutMs : 0;
    const timeout = journey.startTimeoutMs ?? initialFocusMs;
    if (timeout && depth === 0) {
      const candidates = [
        journey.start,
        ...(journey.requires ?? []).map((required) => document.journeys[required].start),
      ];
      const until = driver.now() + timeout;
      while (
        (journey.startTimeoutMs || seen == null) &&
        !candidates.some((expected) => matchesExpectation(expected, seen)) &&
        driver.now() < until
      ) {
        await driver.sleep(Math.min(200, until - driver.now()));
        seen = await driver.focus();
      }
    }
    lastFocus = seen;
    if (matchesExpectation(journey.start, seen)) return true;
    if (depth > 4) return false;
    for (const required of journey.requires ?? []) {
      if (!(await ensureStart(required, depth + 1))) return false;
      const setup = await runJourney(required, document.journeys[required], driver, options);
      setup.setup = true;
      results.push(setup);
      if (setup.status !== "passed") return false;
      lastFocus = await driver.focus();
      if (matchesExpectation(journey.start, lastFocus)) return true;
    }
    return false;
  };
  for (const name of names) {
    if (!(await ensureStart(name))) {
      const seen = lastFocus;
      log(
        `FAIL ${name}: start ${describeExpectation(document.journeys[name].start)} is not on screen (focus ${seen ?? "none"})`,
      );
      results.push({
        name,
        description: document.journeys[name].description ?? "",
        status: "failed",
        steps: [],
        summary: {},
        failure: `start ${describeExpectation(document.journeys[name].start)} is not on screen (focus ${seen ?? "none"}) and no required journey reaches it`,
      });
      break;
    }
    const result = await runJourney(name, document.journeys[name], driver, options);
    results.push(result);
    log(`${result.status === "passed" ? "ok  " : "FAIL"} journey ${name}`);
    if (result.status !== "passed") break;
  }
  return results;
}
