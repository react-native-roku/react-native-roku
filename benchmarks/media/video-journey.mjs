// Device journey for the video fixture (Video.tsx built by build-fixture.sh).
//
//   Set ROKU_HOST and ROKU_DEV_PASSWORD in the environment first.
//     node video-journey.mjs <roku-app.zip> <out-dir> [--console] [--skip-install] [--phases=hls,mp4]
//
// Install (skipped when the installer already reports this ZIP's md5), cold
// launch, then verify playback, pause/resume, seek forward/back, a source
// switch, Stop and Back, reading the app's own state from ECP /query/app-ui
// (Text nativeIDs appear as Label `name`/`text`) and the player's state from
// ECP /query/media-player. Writes <out-dir>/report.json.
//
// Remote keys used: Left, Right, Select and Back (ECP keypress). Select
// activates the focused Pressable; Back on the root screen closes the channel.
// Play/Fwd/Rev reach JavaScript too (playPause/fastForward/rewind TV events,
// which the fixture also handles) but the journey does not rely on them.
//
// The BrightScript console (port 8085) is opened only with --console.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in video-journey.test.mjs)

/** Left-to-right order of the fixture's controls (Video.tsx). */
export const CONTROL_ORDER = [
  "video-toggle",
  "video-forward",
  "video-back",
  "video-source-switch",
  "video-stop",
];
export const SEEK_FORWARD_S = 20;
export const SEEK_BACK_S = -10;

export function unescapeXml(text) {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replaceAll("&amp;", "&");
}

function attributes(source) {
  const result = {};
  for (const match of source.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g))
    result[match[1]] = unescapeXml(match[2]);
  return result;
}

/**
 * Parse ECP /query/app-ui. The fixture's Text nativeIDs are Label `name`
 * attributes with the rendered string in `text`; Pressable nativeIDs are node
 * `name`s, and `focused="true"` marks a node and all its ancestors.
 * Returns { texts: {nativeID: text}, focused: [control nativeIDs], hasScene }.
 */
export function parseAppUi(xml) {
  const texts = {};
  const focused = [];
  let elements = 0;
  for (const tag of String(xml).matchAll(/<([A-Za-z][\w-]*)\b([^>]*?)\/?>/g)) {
    elements++;
    const [, name, rest] = tag;
    const attrs = attributes(rest);
    if (attrs.name === undefined) continue;
    if (name === "Label" && attrs.text !== undefined) texts[attrs.name] = attrs.text;
    else if (attrs.focused === "true" && CONTROL_ORDER.includes(attrs.name))
      focused.push(attrs.name);
  }
  return { texts, focused, elements, hasScene: /<screen\b/.test(String(xml)) && elements > 3 };
}

/** The focused control, or null. Controls are siblings, so at most one matches. */
export const focusedControl = (ui) => ui.focused[0] ?? null;

/** Text for a nativeID; a Text that is empty may have no Label, so missing is "". */
export const textOf = (ui, id) => ui.texts[id] ?? "";

/** Whole seconds from a video-position/progress text, or null. */
export function wholeSeconds(text) {
  return /^\d+$/.test(String(text).trim()) ? Number(text) : null;
}

/**
 * Parse ECP /query/media-player. `<player state="play" error="false">`, with
 * `<position>4000 ms</position>` and `<duration>..</duration>` children.
 * States seen in Roku docs: none, startup, buffer, play, pause, close.
 */
export function parseMediaPlayerXml(xml) {
  const text = String(xml);
  const player = /<player\b([^>]*)>/.exec(text)?.[1] ?? "";
  const attrs = attributes(player);
  const child = (name) =>
    new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`, "i").exec(text)?.[1]?.trim() ?? null;
  const seconds = (value) => {
    if (!value) return null;
    const number = parseFloat(value);
    if (!Number.isFinite(number)) return null;
    return /\bs$/.test(value) && !/ms$/.test(value) ? number : number / 1000;
  };
  const format = attributes(/<format\b([^>]*)>/.exec(text)?.[1] ?? "");
  return {
    present: player !== "",
    state: attrs.state ?? null,
    error: attrs.error ?? null,
    positionS: seconds(child("position")),
    durationS: seconds(child("duration")),
    container: format.container ?? null,
    video: format.video ?? null,
    audio: format.audio ?? null,
  };
}
export const playerPlaying = (p) => p.state === "play" || p.state === "playing";
export const playerPaused = (p) => p.state === "pause" || p.state === "paused";

/** Key presses to move focus from one control to another along the single row. */
export function focusKeys(from, to, order = CONTROL_ORDER) {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (b < 0) throw new Error(`Unknown control ${to}`);
  if (a < 0) return null; // unknown start: caller must resync
  return Array(Math.abs(b - a)).fill(b > a ? "Right" : "Left");
}

/**
 * Where a seek of `delta` seconds from `before` should land, clamped like the
 * fixture (never past duration - 2, never before 0), and the accepted window
 * for a sample taken `elapsedS` after the key press while playback continues.
 * Slack allows for a stale `before` sample, seek stalls and ECP sampling.
 */
export function seekWindow({ before, delta, durationS = 60, elapsedS }) {
  const target = Math.min(Math.max(0, before + delta), Math.max(0, durationS - 2));
  return { target, min: target - 2.5, max: target + Math.max(0, elapsedS) + 3 };
}

/**
 * From samples taken after the key press ({atMs, position} in order), find the
 * first one that shows the jump (not merely ongoing playback) and judge it.
 */
export function judgeSeek({ before, delta, durationS = 60, samples }) {
  const target = Math.min(Math.max(0, before + delta), Math.max(0, durationS - 2));
  const jumped = (position) =>
    delta > 0 ? position >= before + Math.min(delta, target - before) / 2 : position <= before - 3;
  const landing = samples.find((sample) => sample.position !== null && jumped(sample.position));
  if (!landing)
    return { pass: false, reason: "position never showed the jump", target, landing: null };
  const window = seekWindow({ before, delta, durationS, elapsedS: landing.atMs / 1000 });
  return {
    pass: landing.position >= window.min && landing.position <= window.max,
    target,
    landing,
    offsetFromTarget: Number((landing.position - target).toFixed(2)),
    window,
  };
}

/** True when the newest position is at least `minDelta` ahead of the oldest. */
export function advanced(samples, minDelta) {
  const values = samples.map((s) => s.position).filter((v) => v !== null && v !== undefined);
  return values.length >= 2 && values.at(-1) - values[0] >= minDelta;
}
/** True when no sample differs from the first by more than `tolerance`. */
export function stationary(samples, tolerance) {
  const values = samples.map((s) => s.position).filter((v) => v !== null && v !== undefined);
  return values.length >= 2 && values.every((v) => Math.abs(v - values[0]) <= tolerance);
}

export function summarize(steps, totalMs) {
  const failed = steps.filter((s) => s.status === "failed");
  const passed = steps.filter((s) => s.status === "passed").length;
  const skipped = steps.filter((s) => s.status === "skipped").length;
  return {
    passed,
    failed: failed.length,
    skipped,
    totalMs,
    failedSteps: failed.map((s) => s.name),
    line:
      `VIDEO JOURNEY: ${passed}/${steps.length} steps passed, ${failed.length} failed` +
      (skipped ? `, ${skipped} skipped` : "") +
      ` in ${(totalMs / 1000).toFixed(0)} s` +
      (failed.length ? ` [failed: ${failed.map((s) => s.name).join("; ")}]` : ""),
  };
}

export function parseCli(argv, env = process.env) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      console: { type: "boolean", default: false },
      "skip-install": { type: "boolean", default: false },
      "no-lease": { type: "boolean", default: false },
      phases: { type: "string", default: "hls,mp4" },
      help: { type: "boolean", default: false },
    },
  });
  const phases = values.phases
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!["hls", "hls,mp4"].includes(phases.join(",")))
    throw new Error("--phases takes hls or hls,mp4 (HLS always plays first)");
  return {
    help: values.help,
    zip: positionals[0],
    out: positionals[1],
    console: values.console,
    skipInstall: values["skip-install"],
    noLease: values["no-lease"],
    phases,
    host: env.ROKU_HOST,
    password: env.ROKU_DEV_PASSWORD,
    // Only a simulator on localhost needs these.
    ecpPort: Number(env.ROKU_ECP_PORT ?? 8060),
    installerPort: Number(env.ROKU_INSTALLER_PORT ?? 80),
  };
}

// ---------------------------------------------------------------------------
// Device journey

const USAGE =
  "usage: ROKU_HOST=<ip> ROKU_DEV_PASSWORD=<pw> node video-journey.mjs <roku-app.zip> <out-dir> " +
  "[--console] [--skip-install] [--no-lease] [--phases=hls,mp4]";

export async function runJourney(options, { log = console.log } = {}) {
  const repo = process.env.RNR_REPO ?? fileURLToPath(new URL("../../", import.meta.url));
  const load = (path) => import(pathToFileURL(resolve(repo, path)).href);
  const { createRokuDeviceClient, captureRokuDiagnostics, parseActiveApp } =
    await load("build/device.mjs");
  const { identify, installed, lease } = await load("benchmarks/navigation/lab.mjs");

  const out = resolve(options.out);
  mkdirSync(out, { recursive: true });
  if (existsSync(join(out, "report.json"))) throw new Error(`${out}/report.json already exists`);
  const channel = identify(resolve(options.zip));
  const client = createRokuDeviceClient({
    host: options.host,
    timeoutMs: 8000,
    ecpPort: options.ecpPort ?? 8060,
    installerPort: options.installerPort ?? 80,
  });
  const t0 = performance.now();
  const now = () => Math.round(performance.now() - t0);
  const report = {
    schema: "react-native-roku-video-journey/v1",
    startedAt: new Date().toISOString(),
    host: options.host,
    zip: {
      path: resolve(options.zip),
      md5: channel.md5,
      bytes: channel.bytes.length,
      title: channel.title,
    },
    options: { console: options.console, skipInstall: options.skipInstall, phases: options.phases },
    device: null,
    steps: [],
    snapshots: [],
    console: null,
    summary: null,
  };
  const save = () =>
    writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2) + "\n");

  // -- ECP readers ----------------------------------------------------------
  const readApp = async () => parseAppUi(await client.query("app-ui"));
  const readPlayer = async (label) => {
    const xml = await client.query("media-player");
    if (label) report.snapshots.push({ label, atMs: now(), xml });
    return { ...parseMediaPlayerXml(xml), atMs: now() };
  };
  const activeApp = async () => parseActiveApp(await client.query("active-app"));
  const inDev = async () => (await activeApp()).id === "dev";

  /** Poll `read` until `accept(value)`; returns { ok, value, ms }. Read errors are retried. */
  async function until(read, accept, { timeoutMs, pollMs = 400 }) {
    const begin = performance.now();
    let value, lastError;
    for (;;) {
      try {
        value = await read();
        lastError = undefined;
        if (accept(value)) return { ok: true, value, ms: Math.round(performance.now() - begin) };
      } catch (error) {
        lastError = error;
      }
      if (performance.now() - begin >= timeoutMs)
        return {
          ok: false,
          value,
          error: lastError?.message,
          ms: Math.round(performance.now() - begin),
        };
      await sleep(pollMs);
    }
  }

  // -- Step runner ------------------------------------------------------------
  let currentPhase = "setup";
  async function step(name, expected, action, { timeoutMs = 60_000 } = {}) {
    const entry = {
      name: currentPhase === "setup" ? name : `[${currentPhase}] ${name}`,
      status: "failed",
      expected,
    };
    const begin = performance.now();
    let timer;
    try {
      const result = await Promise.race([
        action(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`step timed out after ${timeoutMs} ms`)),
            timeoutMs,
          );
        }),
      ]);
      entry.status = result.pass ? "passed" : "failed";
      entry.observed = result.observed;
      if (result.error) entry.error = result.error;
      if (result.skipped) entry.status = "skipped";
    } catch (error) {
      entry.error = error.cause ? `${error.message}: ${error.cause.message}` : error.message;
    } finally {
      clearTimeout(timer);
    }
    entry.elapsedMs = Math.round(performance.now() - begin);
    if (entry.status === "failed") {
      try {
        const xml = await client.query("app-ui");
        const file = `app-ui-${report.steps.length}.xml`;
        writeFileSync(join(out, file), xml);
        entry.appUiFile = file;
      } catch {}
    }
    report.steps.push(entry);
    save();
    log(
      `${entry.status === "passed" ? "ok  " : entry.status === "skipped" ? "skip" : "FAIL"} ${entry.name} (${entry.elapsedMs} ms)` +
        (entry.status === "failed"
          ? ` ${(entry.error ?? JSON.stringify(entry.observed)).slice(0, 240)}`
          : ""),
    );
    return entry;
  }

  /** Move focus to `target` along the row and confirm it from app-ui. */
  async function focus(target) {
    const trail = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const ui = await readApp();
      const at = focusedControl(ui);
      trail.push(at);
      if (at === target) return { pass: true, observed: { focused: at, trail } };
      const keys = focusKeys(at, target) ?? ["Left", "Left", "Left", "Left"];
      for (const key of keys) {
        await client.keypress(key);
        await sleep(350);
      }
      await sleep(300);
    }
    const final = focusedControl(await readApp());
    trail.push(final);
    return {
      pass: final === target,
      observed: { focused: final, trail },
      error: final === target ? undefined : `focus ended on ${final}`,
    };
  }
  const press = async (key) => {
    await client.keypress(key);
  };

  // -- Playback phases -----------------------------------------------------
  const appState = async () => {
    const ui = await readApp();
    return {
      state: textOf(ui, "video-state"),
      position: wholeSeconds(textOf(ui, "video-position")),
      source: textOf(ui, "video-source"),
      error: textOf(ui, "video-error"),
      buffering: textOf(ui, "video-buffering"),
      focus: focusedControl(ui),
    };
  };

  async function appPlayingAndAdvancing(from = "start") {
    const samples = [];
    let playingAtMs;
    const begin = performance.now();
    const result = await until(
      async () => {
        const s = await appState();
        if (s.state === "playing" && playingAtMs === undefined)
          playingAtMs = Math.round(performance.now() - begin);
        samples.push({
          atMs: Math.round(performance.now() - begin),
          state: s.state,
          position: s.position,
        });
        return s;
      },
      (s) => {
        const playing = samples.filter((x) => x.state === "playing");
        return s.state === "playing" && advanced(playing, 2);
      },
      { timeoutMs: 20_000, pollMs: 500 },
    );
    return {
      pass: result.ok,
      observed: {
        from,
        firstPlayingMs: playingAtMs ?? null,
        final: result.value,
        samples: samples.slice(-12),
      },
      error: result.ok ? undefined : result.error,
    };
  }

  async function playerPlayingAndAdvancing() {
    const samples = [];
    const result = await until(
      async () => {
        const p = await readPlayer(samples.length === 0 ? "player-first" : undefined);
        samples.push({ atMs: p.atMs, state: p.state, position: p.positionS });
        return p;
      },
      () => {
        const playing = samples.filter((x) => x.state === "play" || x.state === "playing");
        return playing.length >= 2 && advanced(playing, 1.5);
      },
      { timeoutMs: 20_000, pollMs: 500 },
    );
    const last = await readPlayer("player-after-advance").catch(() => null);
    return {
      pass: result.ok,
      observed: {
        samples: samples.slice(-10),
        format: last && {
          container: last.container,
          video: last.video,
          audio: last.audio,
          durationS: last.durationS,
          error: last.error,
        },
      },
      error: result.ok ? undefined : result.error,
    };
  }

  async function playerStillFor(ms) {
    const samples = [];
    const begin = performance.now();
    while (performance.now() - begin < ms) {
      const p = await readPlayer();
      const app = await appState();
      samples.push({
        atMs: Math.round(performance.now() - begin),
        state: p.state,
        position: p.positionS,
        appPosition: app.position,
      });
      await sleep(700);
    }
    return samples;
  }

  async function seekStep(delta, label) {
    // Position just before the key; the fixture seeks from its own latest position.
    const before = await readPlayer(`before-${label}`);
    const beforeApp = await appState();
    if (before.positionS === null)
      return {
        pass: false,
        observed: { before },
        error: "no media-player position before the seek",
      };
    const pressedAt = performance.now();
    await press("Select");
    const samples = [];
    const judged = await until(
      async () => {
        const p = await readPlayer();
        const atMs = Math.round(performance.now() - pressedAt);
        samples.push({ atMs, state: p.state, position: p.positionS });
        return judgeSeek({
          before: before.positionS,
          delta,
          durationS: before.durationS ?? 60,
          samples,
        });
      },
      (result) => result.landing !== null && result.landing !== undefined,
      { timeoutMs: 15_000, pollMs: 250 },
    );
    const verdict =
      judged.value ??
      judgeSeek({ before: before.positionS, delta, durationS: before.durationS ?? 60, samples });
    await readPlayer(`after-${label}`);
    // Playback should carry on from the landing point.
    const after = await until(appState, (s) => s.state === "playing", {
      timeoutMs: 10_000,
      pollMs: 500,
    });
    const appUiAfter = after.value;
    return {
      pass: verdict.pass && after.ok,
      observed: {
        beforePlayerS: before.positionS,
        beforeAppS: beforeApp.position,
        deltaRequestedS: delta,
        targetS: verdict.target,
        landingS: verdict.landing?.position ?? null,
        landingAfterKeyMs: verdict.landing?.atMs ?? null,
        offsetFromTargetS: verdict.offsetFromTarget ?? null,
        acceptedWindow: verdict.window ?? null,
        appStateAfter: appUiAfter?.state,
        appPositionAfterS: appUiAfter?.position,
        samples: samples.slice(-14),
      },
      error: verdict.pass
        ? after.ok
          ? undefined
          : "app did not return to playing after the seek"
        : (verdict.reason ?? "landing outside the accepted window"),
    };
  }

  async function playbackPhase(source, { fromSwitch } = {}) {
    currentPhase = source;
    await step(
      "a1 app shows playing and position advancing",
      "video-state playing and video-position +2 s within 20 s",
      () => appPlayingAndAdvancing(),
    );
    await step(
      "a2 media-player playing and position advancing",
      "state play, position +1.5 s",
      playerPlayingAndAdvancing,
    );
    await step("a3 source label", `video-source is ${source}`, async () => {
      const s = await appState();
      return { pass: s.source === source, observed: { source: s.source, error: s.error } };
    });

    await step("b0 focus on toggle", "video-toggle focused", () => focus("video-toggle"));
    await step("b1 Select pauses (app)", "video-state paused within 6 s", async () => {
      const at = performance.now();
      await press("Select");
      const r = await until(appState, (s) => s.state === "paused", {
        timeoutMs: 6000,
        pollMs: 300,
      });
      return {
        pass: r.ok,
        observed: { latencyMs: Math.round(performance.now() - at), final: r.value },
        error: r.error,
      };
    });
    await step(
      "b2 media-player paused and position stops",
      "state pause; position moves <= 0.5 s over ~3 s",
      async () => {
        const paused = await until(() => readPlayer("player-paused"), playerPaused, {
          timeoutMs: 6000,
          pollMs: 400,
        });
        const samples = await playerStillFor(3000);
        const still = stationary(
          samples.map((s) => ({ position: s.position })),
          0.5,
        );
        const appStill = stationary(
          samples.map((s) => ({ position: s.appPosition })),
          1,
        );
        return {
          pass: paused.ok && still && appStill,
          observed: {
            playerState: paused.value?.state,
            playerStationary: still,
            appStationary: appStill,
            samples,
          },
          error: paused.ok ? undefined : "media-player never reported pause",
        };
      },
    );
    await step("c1 Select resumes (app)", "video-state playing within 10 s", async () => {
      const at = performance.now();
      await press("Select");
      const r = await until(appState, (s) => s.state === "playing", {
        timeoutMs: 10_000,
        pollMs: 300,
      });
      return {
        pass: r.ok,
        observed: { latencyMs: Math.round(performance.now() - at), final: r.value },
        error: r.error,
      };
    });
    await step(
      "c2 media-player playing and advancing after resume",
      "state play, position +1.5 s",
      playerPlayingAndAdvancing,
    );

    await step("d0 focus on video-forward", "video-forward focused", () => focus("video-forward"));
    await step(
      "d1 forward +20 s",
      `position jumps ~${SEEK_FORWARD_S} s`,
      () => seekStep(SEEK_FORWARD_S, "forward"),
      { timeoutMs: 45_000 },
    );
    await step("e0 focus on video-back", "video-back focused", () => focus("video-back"));
    await step(
      "e1 back -10 s",
      `position jumps ~${-SEEK_BACK_S} s back`,
      () => seekStep(SEEK_BACK_S, "back"),
      { timeoutMs: 45_000 },
    );
  }

  // -- Run ----------------------------------------------------------------
  let release, diagnostics;
  try {
    const facts = await client.query("device-info");
    const serial = /<serial-number>([^<]+)<\/serial-number>/i.exec(facts)?.[1]?.trim();
    if (!serial) throw new Error("device-info did not include a serial number");
    report.device = {
      model: /<model-number>([^<]*)</i.exec(facts)?.[1] ?? null,
      name: /<model-name>([^<]*)</i.exec(facts)?.[1] ?? null,
      firmware: /<software-version>([^<]*)</i.exec(facts)?.[1] ?? null,
      developerEnabled: /<developer-enabled>([^<]*)</i.exec(facts)?.[1] ?? null,
    };
    if (!options.noLease) {
      const dir = process.env.ROKU_LEASE_DIR || join(homedir(), ".roku-leases");
      try {
        release = lease(dir, serial);
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        throw new Error(
          `Another job holds this device's lease in ${dir} (use --no-lease to ignore)`,
        );
      }
    }
    const idle = await readPlayer("player-initial");
    const appXml = await client.query("active-app");
    const app = parseActiveApp(appXml);
    // Home plays preview video when left idle; launching a channel stops it, so
    // only another channel's media session blocks the journey.
    const home = /<app\b[^>]*\btype="home"/i.test(appXml);
    if (!["none", "close", null].includes(idle.state) && app.id !== "dev" && !home)
      throw new Error(
        `The device is playing media (${idle.state}) in another app; not interrupting it`,
      );

    if (options.console) {
      diagnostics = captureRokuDiagnostics(options.host, { port: 8085 });
      if (!(await diagnostics.ready)) {
        log(
          "note: could not connect to the console on 8085 (another client?); continuing without it",
        );
        diagnostics.close();
        diagnostics = undefined;
      }
    }

    let installedAt = 0;
    await step(
      "install",
      "installer reports this ZIP's md5 (skipped if already installed)",
      async () => {
        if (options.skipInstall) return { skipped: true, pass: true, observed: "--skip-install" };
        const present = async () =>
          installed(await client.installerPage(options.password), channel);
        if (await present().catch(() => false))
          return { pass: true, observed: { alreadyInstalled: true, md5: channel.md5 } };
        // Never replace a running channel: a sideload over one that is starting, ending or
        // suspended can leave the Roku unable to start anything until a reboot.
        if (await inDev()) {
          await client.terminate().catch(() => {});
          await until(async () => !(await inDev()), Boolean, { timeoutMs: 20_000, pollMs: 500 });
          await sleep(1500);
        }
        try {
          await client.install(channel.bytes, options.password);
        } catch (error) {
          if (/refused the channel/.test(error.message)) throw error;
        }
        const r = await until(() => present().catch(() => false), Boolean, {
          timeoutMs: 60_000,
          pollMs: 1000,
        });
        installedAt = Date.now();
        return { pass: r.ok, observed: { installed: r.ok, md5: channel.md5 } };
      },
      { timeoutMs: 180_000 },
    );

    await step(
      "launch (cold start)",
      "channel foreground and app-ui shows video-state",
      async () => {
        // Sideloading starts the channel; let that launch draw, then stop it, so the launch
        // below is a cold start that never overlaps a starting or ending instance.
        await until(
          async () =>
            (await inDev()) &&
            /<(?:Scene|Label|Rectangle|Poster)\b/.test(await client.query("app-ui")),
          Boolean,
          { timeoutMs: 45_000, pollMs: 500 },
        );
        // Closing a channel that is still starting ends in a system kill; give the
        // installer's launch time to finish first.
        if (Date.now() - installedAt < 8000) await sleep(8000 - (Date.now() - installedAt));
        // Back is the channel's own exit; ECP exit-app ends in a forced teardown about 5 s
        // later that must not overlap the launch below, so it is the waited-out fallback.
        let terminated = "not running";
        for (let press = 0; press < 3 && (await inDev()); press++) {
          await client.keypress("Back").catch(() => {});
          await until(async () => !(await inDev()), Boolean, { timeoutMs: 3000, pollMs: 250 });
          terminated = "back";
        }
        if (await inDev()) {
          terminated = await client.terminate().catch((e) => `terminate failed: ${e.message}`);
          await sleep(6000);
        }
        await until(async () => !(await inDev()), Boolean, { timeoutMs: 20_000, pollMs: 500 });
        await sleep(2000);
        diagnostics?.clear();
        const launchedAt = performance.now();
        await client.launch();
        const fg = await until(
          async () => await activeApp(),
          (a) => a.id === "dev",
          { timeoutMs: 20_000, pollMs: 500 },
        );
        const ui = await until(readApp, (u) => "video-state" in u.texts, {
          timeoutMs: 60_000,
          pollMs: 500,
        });
        return {
          pass: fg.ok && ui.ok,
          observed: {
            terminated,
            foregroundMs: fg.ms,
            firstUiMs: Math.round(performance.now() - launchedAt),
            app: fg.value,
          },
          error: ui.ok ? undefined : "video-state never appeared in app-ui",
        };
      },
      { timeoutMs: 120_000 },
    );
    // The first UI appears before the video has started; a1 waits for playing.

    const phases = options.phases;
    await playbackPhase("hls");

    if (phases.includes("mp4")) {
      currentPhase = "switch";
      await step("f0 focus on video-source-switch", "video-source-switch focused", () =>
        focus("video-source-switch"),
      );
      await step(
        "f1 Select switches to MP4",
        "video-source mp4; position restarts at 0",
        async () => {
          await press("Select");
          const r = await until(appState, (s) => s.source === "mp4", {
            timeoutMs: 8000,
            pollMs: 300,
          });
          return { pass: r.ok && (r.value.position ?? 0) <= 5, observed: r.value, error: r.error };
        },
      );
      await playbackPhase("mp4");
    }

    currentPhase = "end";
    await step("g0 focus on video-stop", "video-stop focused", () => focus("video-stop"));
    await step("g1 Stop (app)", "video-state stopped or finished within 10 s", async () => {
      await press("Select");
      const r = await until(appState, (s) => s.state === "stopped" || s.state === "finished", {
        timeoutMs: 10_000,
        pollMs: 300,
      });
      return { pass: r.ok, observed: r.value, error: r.error };
    });
    await step(
      "g2 media-player not playing after Stop",
      "state not play/buffer/startup within 8 s",
      async () => {
        const r = await until(
          () => readPlayer("player-stopped"),
          (p) => !["play", "playing", "buffer", "startup"].includes(p.state),
          { timeoutMs: 8000, pollMs: 400 },
        );
        return { pass: r.ok, observed: { state: r.value?.state, positionS: r.value?.positionS } };
      },
    );
    await step("h Back exits to Home", "active app is no longer dev within 8 s", async () => {
      const at = performance.now();
      await press("Back");
      const r = await until(
        async () => await activeApp(),
        (a) => a.id !== "dev",
        { timeoutMs: 8000, pollMs: 250 },
      );
      return {
        pass: r.ok,
        observed: { app: r.value, exitMs: Math.round(performance.now() - at) },
        error: r.error,
      };
    });
  } catch (error) {
    report.steps.push({
      name: "journey aborted",
      status: "failed",
      expected: "journey runs",
      error: error.message,
      elapsedMs: 0,
    });
    log(`ABORT ${error.message}`);
  } finally {
    // Leave the device on Home if a step failed before Back closed the app.
    try {
      if (report.device && (await inDev())) await client.terminate();
    } catch {}
    if (diagnostics) {
      await sleep(500);
      const capture = diagnostics.snapshot();
      diagnostics.close();
      const videoLines = capture.lines.filter((line) => line.includes("RNR_VIDEO "));
      writeFileSync(join(out, "console.json"), JSON.stringify(capture, null, 2) + "\n");
      report.console = {
        available: capture.available,
        retainedLines: capture.lines.length,
        videoLines: videoLines.length,
        droppedLines: capture.droppedLines,
      };
    }
    try {
      release?.();
    } catch {}
    report.summary = summarize(report.steps, now());
    save();
  }
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let options;
  try {
    options = parseCli(process.argv.slice(2));
  } catch (error) {
    console.error(error.message + "\n" + USAGE);
    process.exit(2);
  }
  if (options.help || !options.zip || !options.out || !options.host || !options.password) {
    console.error(
      USAGE +
        "\nROKU_HOST and ROKU_DEV_PASSWORD must be set in the environment (the password is never printed).",
    );
    process.exit(options.help ? 0 : 2);
  }
  if (!existsSync(options.zip)) {
    console.error(`ZIP not found: ${options.zip}`);
    process.exit(2);
  }
  try {
    const report = await runJourney(options);
    console.log(report.summary.line + ` -> ${join(resolve(options.out), "report.json")}`);
    process.exit(report.summary.failed ? 1 : 0);
  } catch (error) {
    console.error(`journey could not start: ${error.message}`);
    process.exit(2);
  }
}
