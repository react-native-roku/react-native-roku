// The device lifecycle shared by scripts/device-smoke.mjs and scripts/lab-device.mjs:
// take the device lease, connect the console, sideload a channel, launch it and
// wait until it can take keys, then put the device back the way it was found.
//
// The lifecycle is a set of steps on one `report` object that the caller owns.
// A step records itself in `report.steps` and a failure in `report.failures`.
// Nothing here presses keys for the caller's test, takes screenshots or writes files.
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  captureRokuDiagnostics,
  createRokuDeviceClient,
  parseActiveApp,
  parseDeviceFacts,
  parseMediaPlayer,
  parseRokuHostDiagnostics,
} from "../../build/device.mjs";
import {
  assertRestingChannel,
  identify,
  installed,
  lease,
} from "../../benchmarks/navigation/lab.mjs";

export const sessionDefaults = { pollMs: 300, timeoutMs: 30000, settleMs: 1500, quietMs: 1500 };

export const escapeXml = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

/** Poll `condition` until it returns true; throw with the last error after `timeoutMs`. */
export async function waitUntil(condition, { timeoutMs, pollMs, label }) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  for (;;) {
    try {
      if (await condition()) return;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline)
      throw Error(`Timed out after ${timeoutMs} ms waiting for ${label}`, { cause: lastError });
    await sleep(pollMs);
  }
}

/** True when `query/app-ui` shows a rendered scene. */
export const hasDrawnScene = (tree) =>
  /<(?:RenderableNode|Scene|Label|Rectangle|Poster)\b/.test(tree);

/**
 * Prepare one device session. Throws before touching the device when a ZIP is
 * unreadable or the rollback uses instant resume. Nothing contacts the device
 * until the first step runs.
 */
export function createDeviceSession({
  host,
  password,
  zip,
  rollback,
  report,
  log = (line) => console.log(line),
  pollMs = sessionDefaults.pollMs,
  timeoutMs = sessionDefaults.timeoutMs,
  settleMs = sessionDefaults.settleMs,
  // A launch or sideload that reaches the device while a channel is still starting or
  // ending can leave it unable to start anything until a reboot; closes wait this long.
  quietMs = sessionDefaults.quietMs,
  leaseDirectory = process.env.ROKU_LEASE_DIR || join(homedir(), ".roku-leases"),
  ecpPort = 8060,
  installerPort = 80,
  consolePort = 8085,
  // Console text that shows the app can take keys. Channels built by this
  // package log it once React has committed; null waits only for the Scene.
  // Only console lines containing "RNR_" are kept, so a marker must too.
  readyMarker = "RNR_HOST_READY",
  // Replaceable so a caller can keep timestamps; must match captureRokuDiagnostics.
  captureConsole = captureRokuDiagnostics,
  // How a running developer channel is ended before a sideload or at the end.
  // "back" presses Back (up to three times), the channel's own exit; the smoke
  // uses it. "terminate" asks ECP to exit the app and presses no key, which is the
  // only safe way to end a channel whose screen is unknown (someone's app).
  exitWith = "back",
}) {
  if (!["back", "terminate"].includes(exitWith)) throw Error('exitWith is "back" or "terminate"');
  if (!host || !password) throw Error("Device smoke needs a host and developer password");
  if (!zip) throw Error("Choose the channel ZIP to sideload");
  if (readyMarker && !readyMarker.includes("RNR_"))
    throw Error('The ready marker must contain "RNR_" to be kept from the console');
  const channel = identify(resolve(zip));
  const original = rollback ? identify(resolve(rollback)) : null;
  if (original) assertRestingChannel(original);
  report.steps ??= [];
  report.failures ??= [];
  const client = createRokuDeviceClient({ host, ecpPort, installerPort, timeoutMs: 10000 });
  const wait = (condition, label, limit = timeoutMs) =>
    waitUntil(condition, { timeoutMs: limit, pollMs, label });
  const activeApp = async () => parseActiveApp(await client.query("active-app"));
  const foreground = async (want) => {
    const app = await activeApp();
    return app.id === "dev" && app.name === want.title;
  };
  const notDev = async () => (await activeApp()).id !== "dev";
  const isInstalled = async (want) => installed(await client.installerPage(password), want);
  const fail = (message) => {
    report.failures.push(message);
    log(`FAIL ${message}`);
  };
  async function step(name, action) {
    const started = Date.now();
    try {
      const detail = await action();
      report.steps.push({ name, status: "passed", ms: Date.now() - started, ...detail });
      log(`ok   ${name} (${Date.now() - started} ms)`);
    } catch (error) {
      const message = error.cause ? `${error.message}: ${error.cause.message}` : error.message;
      report.steps.push({ name, status: "failed", ms: Date.now() - started, error: message });
      fail(`${name}: ${message}`);
      throw error;
    }
  }
  // A lost acknowledgement can follow a delivered command, so always check the
  // observed state instead of trusting the HTTP reply.
  async function transition(label, command, observed) {
    try {
      await command();
    } catch (error) {
      log(`note ${label} was not acknowledged (${error.message}); checking device state`);
    }
    await wait(observed, label);
  }
  const drawn = async () => hasDrawnScene(await client.query("app-ui"));
  // A channel this session started is not closed before it can have finished starting:
  // closing one that is still starting ends in a system kill.
  let startedAt = 0;
  // The installer starts what it installs, except an upload identical to the installed channel.
  let installerLaunched = true;
  /** Ends a running developer channel and lets the device settle before the next command. */
  async function closeDev(label) {
    if (await notDev()) return;
    const age = Date.now() - startedAt;
    if (age < quietMs * 5) await sleep(quietMs * 5 - age);
    // Back is the channel's own exit; ECP exit-app ends in a forced teardown about 5 s
    // later that must not overlap a sideload or launch, so it is the waited-out fallback.
    for (let press = 0; exitWith === "back" && press < 3 && !(await notDev()); press++) {
      await client.keypress("Back").catch(() => {});
      await wait(notDev, label + " (Back)", Math.min(timeoutMs, 3000)).catch(() => {});
    }
    if (!(await notDev())) {
      const sent = Date.now();
      await transition(label, () => client.terminate(), notDev);
      if (Date.now() - sent < quietMs * 4) await sleep(quietMs * 4 - (Date.now() - sent));
    }
    await sleep(quietMs);
  }
  /** The installer launches what it installed; let that launch draw before closing it. */
  async function settleInstallerLaunch(want) {
    await wait(
      async () => (await foreground(want)) && (await drawn()),
      "the installer's own launch to draw",
      Math.max(timeoutMs, 45000),
    ).catch(() => log("note the installer's own launch did not draw"));
  }

  let release,
    touched = false,
    restored = false,
    initial,
    diagnostics;
  const session = {
    client,
    channel,
    original,
    report,
    step,
    fail,
    wait,
    transition,
    foreground,
    activeApp,
    /** The console capture, once `connectConsole` has run. */
    get launchStartedAt() {
      return startedAt;
    },
    get console() {
      return diagnostics;
    },
    async checkDevice() {
      await step("check device", async () => {
        const facts = await client.query("device-info");
        const serial = /<serial-number>([^<]+)<\/serial-number>/i.exec(facts)?.[1]?.trim();
        if (!serial) throw Error("device-info did not include a serial number");
        const { model, modelName, firmware, developerEnabled } = parseDeviceFacts(facts);
        report.device = { model, modelName, firmware };
        if (developerEnabled && developerEnabled !== "true")
          throw Error("Developer mode is not enabled on this Roku");
        try {
          release = lease(leaseDirectory, serial);
        } catch (error) {
          if (error.code !== "EEXIST") throw error;
          throw Error(`Another job holds this device's lease in ${leaseDirectory}`);
        }
        const media = parseMediaPlayer(await client.query("media-player")).state;
        const activeXml = await client.query("active-app");
        // Home plays preview video when left idle, and launching a channel stops
        // it; only another channel's media session is worth not interrupting.
        const home = /<app\b[^>]*\btype="home"/i.test(activeXml);
        if (media && !["close", "none"].includes(media) && !home)
          throw Error(`The device is playing media (${media}) in another app; not interrupting it`);
        initial = parseActiveApp(activeXml);
        if (original && !(await isInstalled(original)))
          throw Error("The installed developer channel does not match the rollback ZIP");
        return { model, firmware, initialApp: initial.id ?? "home" };
      });
    },
    async connectConsole() {
      diagnostics = captureConsole(host, { port: consolePort });
      await step("connect debug console", async () => {
        if (!(await diagnostics.ready))
          throw Error(
            `Could not connect to the BrightScript console on port ${consolePort}; ` +
              "close other telnet sessions to the device",
          );
      });
    },
    async sideload() {
      touched = true;
      await step("sideload channel", async () => {
        // A running channel, such as an instant-resume rollback, is never replaced while it runs.
        await closeDev("channel stop before sideload");
        try {
          const reply = await client.install(channel.bytes, password);
          installerLaunched = !/Identical to previous version/i.test(reply);
        } catch (error) {
          // The installer can drop the upload connection while it restarts the
          // channel; trust the installed checksum rather than the reply.
          if (/refused the channel/.test(error.message)) {
            if (!(await isInstalled(channel).catch(() => false))) throw error;
          } else
            log(`note installer reply lost (${error.message}); checking the installed checksum`);
        }
        await wait(() => isInstalled(channel), "the installer to report the new checksum");
        startedAt = Date.now();
      });
    },
    /** Cold start through ECP and wait for the first scene and, with a marker, the first React commit. */
    async launch() {
      await step("launch channel", async () => {
        // Sideloading starts the channel; stop it once it has drawn, so the ECP
        // launch is a cold start that does not overlap the installer's launch.
        if (installerLaunched) await settleInstallerLaunch(channel);
        await closeDev("channel stop");
        // The channel the installer started may already have logged the ready
        // marker, so only a marker logged after this launch counts.
        const readyLines = () =>
          diagnostics.snapshot().lines.filter((line) => line.includes(readyMarker)).length;
        const readyBefore = readyMarker ? readyLines() : 0;
        startedAt = Date.now();
        const launchedAt = Date.now();
        await transition(
          "channel launch",
          () => client.launch(),
          () => foreground(channel),
        );
        await wait(drawn, "the channel to render its first scene");
        // The Scene exists seconds before React's first commit, and keys sent
        // before that commit are dropped. The generated host logs the marker
        // from createRokuHost's onReady, after that commit.
        if (readyMarker)
          await wait(
            async () => readyLines() > readyBefore,
            `the channel to log ${readyMarker} after its first React commit`,
          );
        return { launchToReadyMs: Date.now() - launchedAt };
      });
    },
    /**
     * Capture the console, put the device back (rollback ZIP, or Home) and release the
     * lease. Returns the console capture. A failed restoration keeps the lease.
     */
    async finish() {
      let capture;
      if (diagnostics) {
        // Give the console a moment to flush output from the last key press.
        await sleep(Math.min(settleMs, 1000));
        capture = diagnostics.snapshot();
        diagnostics.close();
        const { errors } = parseRokuHostDiagnostics(capture.lines);
        report.console = {
          available: capture.available,
          retainedLines: capture.lines.length,
          droppedLines: capture.droppedLines,
          errors,
        };
        if (errors.length)
          fail(`The debug console reported ${errors.length} error line(s): ${errors[0]}`);
      }
      if (touched) {
        try {
          if (original) {
            if (!(await isInstalled(original))) {
              try {
                await client.install(original.bytes, password);
              } catch (error) {
                log(`note rollback reply lost (${error.message}); checking the installed checksum`);
              }
              await wait(() => isInstalled(original), "the rollback channel to be installed");
              startedAt = Date.now();
            }
          }
          if (original && initial?.id === "dev") {
            if (!(await foreground(original)))
              await transition(
                "rollback launch",
                () => client.launch(),
                () => foreground(original),
              );
          } else {
            // Home would suspend an instant-resume rollback; a later sideload over a
            // suspended channel could stop the device starting anything.
            if (original) await settleInstallerLaunch(original);
            await closeDev("return to Home");
          }
          restored = true;
          report.restoration = {
            rollback: Boolean(original),
            foreground: original && initial?.id === "dev" ? "rollback channel" : "home",
            ...(original
              ? { rollbackSha256: original.sha256 }
              : { note: "No rollback ZIP was given; the sideloaded channel stays installed" }),
          };
          log(`ok   restore device (${report.restoration.foreground})`);
        } catch (error) {
          report.restoration = { verified: false, error: error.message };
          fail(`restore device: ${error.message}`);
        }
      }
      if (release && (!touched || restored)) release();
      else if (release)
        log(
          `FAIL restoration was not verified; the device lease in ${leaseDirectory} is kept. ` +
            "Check the device, then delete the lease file.",
        );
      return capture;
    },
  };
  return session;
}
