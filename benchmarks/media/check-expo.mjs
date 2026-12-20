import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseMediaPlayerXml, playerPaused, playerPlaying } from "./video-journey.mjs";

/** Check one launch of ExpoVideo.tsx. Commands alone cannot pass these checks. */
export function checkExpo(events, samples) {
  const commands = events.filter((e) => e.event === "command");
  assert.deepEqual(
    commands.map((e) => [e.session, e.value]),
    [
      [1, "pause"],
      [1, "hold"],
      [1, "resume"],
      [1, "seek"],
      [2, "replace"],
      [3, "retry"],
      [3, "near-end"],
      [3, "release"],
    ],
  );
  assert(!events.some((e) => e.event === "status" && e.value === "error"), "app playback error");
  const rows = samples.map((s) => ({ ...s, media: parseMediaPlayerXml(s.xml) }));
  assert(!rows.some((s) => s.media.error === "true"), "ECP playback error");
  const paused = rows.filter(
    (s) => s.stage === "hold" && playerPaused(s.media) && s.media.positionS !== null,
  );
  assert(
    paused.length >= 2 && paused.at(-1).at - paused[0].at >= 1000,
    "no sustained native pause",
  );
  const held = paused.map((s) => s.media.positionS);
  assert(Math.max(...held) - Math.min(...held) <= 0.5, "position advanced during pause");
  for (const session of [1, 2, 3]) {
    const current = events.filter((e) => e.session === session);
    const count = (name) => current.filter((e) => e.event === name).length;
    assert.equal(count("frame"), 1, "missing or duplicate first frame in session " + session);
    assert.equal(count("duration"), 1, "missing or duplicate load in session " + session);
    assert(
      current.some((e) => e.event === "duration" && e.value > 50),
      "missing duration",
    );
    assert(
      current.some((e) => e.event === "playing" && e.value === true),
      "missing playing",
    );
    const times = current.filter((e) => e.event === "seconds").map((e) => e.value);
    assert(
      times.length > 1 && times[0] < 3 && Math.max(...times) >= 3,
      "no fresh progress in session " + session,
    );
    const stage = ["initial", "resume", "replace", "retry"][session];
    assert(
      rows.some(
        (s) =>
          s.stage === stage &&
          playerPlaying(s.media) &&
          s.media.positionS > 0 &&
          s.media.positionS < 12,
      ),
      "no native playback during " + stage,
    );
  }
  const after = (name) => events.slice(events.indexOf(commands.find((e) => e.value === name)) + 1);
  assert(
    after("seek").some(
      (e) => e.session === 1 && e.event === "seconds" && e.value >= 25 && e.value < 32,
    ),
    "final seek unconfirmed",
  );
  assert(
    after("near-end").some((e) => e.session === 3 && e.event === "seconds" && e.value >= 51),
    "near-end seek unconfirmed",
  );
  assert.deepEqual(
    events.filter((e) => e.event === "end").map((e) => e.session),
    [3],
  );
  const final = rows.at(-1);
  assert.equal(final.stage, "release");
  assert.equal(final.video, false, "native Video remains after release");
  assert(["none", "close"].includes(final.media.state), "media still active");
}

if (import.meta.main) {
  const [events, samples] = process.argv.slice(2);
  assert(events && samples, "Usage: node check-expo.mjs EVENTS.json ECP.jsonl");
  checkExpo(
    JSON.parse(readFileSync(events)),
    readFileSync(samples, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
  );
}
