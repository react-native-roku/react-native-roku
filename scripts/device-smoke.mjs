// Sideload a channel ZIP onto a developer-mode Roku, launch it, press a few
// keys, take a screenshot and check it against a reference, and scan the
// BrightScript debug console for crashes. The device is put back the way it
// was found afterwards (or left on Home when no rollback ZIP is given).
//
//   ROKU_HOST=192.168.1.20 ROKU_DEV_PASSWORD=... \
//     node scripts/device-smoke.mjs --zip=dist/roku-app.zip --reference=ref.jpg
//
// Run with --help for every option.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import {
  captureRokuDiagnostics,
  createRokuDeviceClient,
  parseActiveApp,
  parseDeviceFacts,
  parseMediaPlayer,
  parseRokuHostDiagnostics,
} from "../build/device.mjs";
import { assertRestingChannel, identify, installed, lease } from "../benchmarks/navigation/lab.mjs";

export const defaultKeys = ["Down", "Select", "Select"];
export const defaults = {
  channelTolerance: 32,
  maxDifferentRatio: 0.01,
  keyDelayMs: 600,
  settleMs: 1500,
  pollMs: 300,
  timeoutMs: 30000,
};

// ---------------------------------------------------------------------------
// Images

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Encode 8-bit RGB pixels as a PNG. */
export function encodePng(width, height, rgb) {
  if (rgb.length !== width * height * 3) throw Error("RGB buffer does not match the image size");
  const rows = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++)
    rgb.copy(rows, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Decode a non-interlaced 8-bit PNG (gray, RGB, palette, with or without alpha) to RGB. */
export function decodePng(bytes) {
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) throw Error("Not a PNG image");
  let offset = 8,
    width,
    height,
    colorType,
    palette;
  const data = [];
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      colorType = body[9];
      if (body[8] !== 8 || body[12] !== 0 || ![0, 2, 3, 4, 6].includes(colorType))
        throw Error("Only non-interlaced 8-bit PNG screenshots are supported");
    } else if (type === "PLTE") palette = body;
    else if (type === "IDAT") data.push(body);
    else if (type === "IEND") break;
  }
  if (!width || !height) throw Error("PNG image has no header");
  if (colorType === 3 && !palette) throw Error("Palette PNG has no palette");
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(data));
  if (raw.length < height * (stride + 1)) throw Error("PNG image data is truncated");
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const corner = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - corner;
        const [a, b, c] = [left, up, corner].map((value) => Math.abs(estimate - value));
        predictor = a <= b && a <= c ? left : b <= c ? up : corner;
      } else if (filter !== 0) throw Error(`Unknown PNG filter ${filter}`);
      pixels[y * stride + x] = (line[x] + predictor) & 255;
    }
  }
  const rgb = Buffer.alloc(width * height * 3);
  for (let index = 0; index < width * height; index++) {
    const source = index * channels;
    const color =
      colorType === 3
        ? palette.subarray(pixels[source] * 3, pixels[source] * 3 + 3)
        : channels < 3
          ? [pixels[source], pixels[source], pixels[source]]
          : pixels.subarray(source, source + 3);
    rgb.set(color, index * 3);
  }
  return { width, height, rgb };
}

/** Decode a PNG in-process, or a JPEG with ffmpeg (Roku installers usually return JPEG). */
export function decodeImage(bytes) {
  if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return decodePng(bytes);
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw Error("Expected a PNG or JPEG image");
  const run = (program, args, maxBuffer) => {
    const result = spawnSync(program, args, { input: bytes, maxBuffer, timeout: 20000 });
    if (result.error?.code === "ENOENT")
      throw Error(`Install ${program} to compare JPEG screenshots (or use PNG references)`);
    if (result.status !== 0) throw Error(`${program} could not read the JPEG image`);
    return result.stdout;
  };
  const probe = JSON.parse(
    run(
      "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height"].concat([
        "-of",
        "json",
        "pipe:0",
      ]),
      1 << 20,
    ),
  );
  const { width, height } = probe.streams?.[0] ?? {};
  if (!width || !height) throw Error("ffprobe found no image size");
  const rgb = run(
    "ffmpeg",
    ["-nostdin", "-v", "error", "-i", "pipe:0", "-frames:v", "1"].concat([
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "pipe:1",
    ]),
    width * height * 3 + 65536,
  );
  if (rgb.length !== width * height * 3) throw Error("ffmpeg returned a truncated image");
  return { width, height, rgb };
}

/**
 * Compare two decoded images. A pixel counts as different when any channel
 * differs by more than `channelTolerance`; the comparison passes when no more
 * than `maxDifferentRatio` of all pixels differ.
 */
export function compareImages(
  actual,
  reference,
  {
    channelTolerance = defaults.channelTolerance,
    maxDifferentRatio = defaults.maxDifferentRatio,
  } = {},
) {
  if (actual.width !== reference.width || actual.height !== reference.height)
    return {
      passed: false,
      reason: `Screenshot is ${actual.width}x${actual.height} but the reference is ${reference.width}x${reference.height}`,
      channelTolerance,
      maxDifferentRatio,
    };
  const pixels = actual.width * actual.height;
  const mask = Buffer.alloc(pixels * 3);
  let differentPixels = 0,
    totalDelta = 0;
  for (let index = 0; index < pixels; index++) {
    let worst = 0;
    for (let channel = 0; channel < 3; channel++) {
      const delta = Math.abs(actual.rgb[index * 3 + channel] - reference.rgb[index * 3 + channel]);
      totalDelta += delta;
      if (delta > worst) worst = delta;
    }
    if (worst > channelTolerance) {
      differentPixels++;
      mask.set([255, 0, 255], index * 3);
    } else {
      const gray = actual.rgb[index * 3 + 1] >> 2;
      mask.set([gray, gray, gray], index * 3);
    }
  }
  const differentRatio = differentPixels / pixels;
  return {
    passed: differentRatio <= maxDifferentRatio,
    width: actual.width,
    height: actual.height,
    differentPixels,
    differentRatio: Number(differentRatio.toFixed(6)),
    meanChannelDelta: Number((totalDelta / (pixels * 3)).toFixed(3)),
    channelTolerance,
    maxDifferentRatio,
    mask,
  };
}

// ---------------------------------------------------------------------------
// Device run

const escapeXml = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

async function waitUntil(condition, { timeoutMs, pollMs, label }) {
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

/**
 * Run the device smoke and return its report. Writes report.json, the
 * screenshot, a difference mask and the console lines into `output`, which
 * must not exist yet.
 */
export async function runDeviceSmoke({
  host,
  password,
  zip,
  output,
  reference,
  writeReference,
  rollback,
  keys = defaultKeys,
  expectText = [],
  channelTolerance = defaults.channelTolerance,
  maxDifferentRatio = defaults.maxDifferentRatio,
  keyDelayMs = defaults.keyDelayMs,
  settleMs = defaults.settleMs,
  // A launch or sideload that reaches the device while a channel is still starting or
  // ending can leave it unable to start anything until a reboot; closes wait this long.
  quietMs = 1500,
  pollMs = defaults.pollMs,
  timeoutMs = defaults.timeoutMs,
  leaseDirectory = process.env.ROKU_LEASE_DIR || join(homedir(), ".roku-leases"),
  ecpPort = 8060,
  installerPort = 80,
  consolePort = 8085,
  // Console text that shows the app can take keys. Channels built by this
  // package log it once React has committed; null waits only for the Scene.
  // Only console lines containing "RNR_" are kept, so a marker must too.
  readyMarker = "RNR_HOST_READY",
  log = (line) => console.log(line),
}) {
  if (!host || !password) throw Error("Device smoke needs a host and developer password");
  if (!zip) throw Error("Choose the channel ZIP to sideload");
  if (readyMarker && !readyMarker.includes("RNR_"))
    throw Error('The ready marker must contain "RNR_" to be kept from the console');
  const channel = identify(resolve(zip));
  const original = rollback ? identify(resolve(rollback)) : null;
  if (original) assertRestingChannel(original);
  const referenceImage = reference ? decodeImage(readFileSync(reference)) : null;
  const folder = resolve(output);
  mkdirSync(dirname(folder), { recursive: true });
  mkdirSync(folder);
  const save = (name, content) => writeFileSync(join(folder, name), content, { flag: "wx" });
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
  const report = {
    schema: "react-native-roku-device-smoke/v1",
    status: "running",
    startedAt: new Date().toISOString(),
    channel: { title: channel.title, sha256: channel.sha256, bytes: channel.bytes.length },
    device: null,
    steps: [],
    keys,
    expectText,
    screenshot: null,
    console: null,
    restoration: null,
    failures: [],
  };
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
  const drawn = async () =>
    /<(?:RenderableNode|Scene|Label|Rectangle|Poster)\b/.test(await client.query("app-ui"));
  // A channel this smoke started is not closed before it can have finished starting:
  // closing one that is still starting ends in a system kill.
  let startedAt = 0;
  /** Ends a running developer channel and lets the device settle before the next command. */
  async function closeDev(label) {
    if (await notDev()) return;
    const age = Date.now() - startedAt;
    const pause = (ms) => new Promise((done) => setTimeout(done, ms));
    if (age < quietMs * 5) await pause(quietMs * 5 - age);
    // Back is the channel's own exit; ECP exit-app ends in a forced teardown about 5 s
    // later that must not overlap a sideload or launch, so it is the waited-out fallback.
    for (let press = 0; press < 3 && !(await notDev()); press++) {
      await client.keypress("Back").catch(() => {});
      await wait(notDev, label + " (Back)", Math.min(timeoutMs, 3000)).catch(() => {});
    }
    if (!(await notDev())) {
      const sent = Date.now();
      await transition(label, () => client.terminate(), notDev);
      if (Date.now() - sent < quietMs * 4) await pause(quietMs * 4 - (Date.now() - sent));
    }
    await pause(quietMs);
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
  try {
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

    diagnostics = captureRokuDiagnostics(host, { port: consolePort });
    await step("connect debug console", async () => {
      if (!(await diagnostics.ready))
        throw Error(
          `Could not connect to the BrightScript console on port ${consolePort}; ` +
            "close other telnet sessions to the device",
        );
    });

    touched = true;
    await step("sideload channel", async () => {
      // A running channel, such as an instant-resume rollback, is never replaced while it runs.
      await closeDev("channel stop before sideload");
      try {
        await client.install(channel.bytes, password);
      } catch (error) {
        // The installer can drop the upload connection while it restarts the
        // channel; trust the installed checksum rather than the reply.
        if (/refused the channel/.test(error.message)) {
          if (!(await isInstalled(channel).catch(() => false))) throw error;
        } else log(`note installer reply lost (${error.message}); checking the installed checksum`);
      }
      await wait(() => isInstalled(channel), "the installer to report the new checksum");
      startedAt = Date.now();
    });

    await step("launch channel", async () => {
      // Sideloading starts the channel; stop it once it has drawn, so the ECP
      // launch is a cold start that does not overlap the installer's launch.
      await settleInstallerLaunch(channel);
      await closeDev("channel stop");
      // The channel the installer started may already have logged the ready
      // marker, so only a marker logged after this launch counts.
      const readyLines = () =>
        diagnostics.snapshot().lines.filter((line) => line.includes(readyMarker)).length;
      const readyBefore = readyMarker ? readyLines() : 0;
      startedAt = Date.now();
      await transition(
        "channel launch",
        () => client.launch(),
        () => foreground(channel),
      );
      await wait(
        async () =>
          /<(?:RenderableNode|Scene|Label|Rectangle|Poster)\b/.test(await client.query("app-ui")),
        "the channel to render its first scene",
      );
      // The Scene exists seconds before React's first commit, and keys sent
      // before that commit are dropped. The generated host logs the marker
      // from createRokuHost's onReady, after that commit.
      if (readyMarker)
        await wait(
          async () => readyLines() > readyBefore,
          `the channel to log ${readyMarker} after its first React commit`,
        );
    });

    await step("send keys", async () => {
      for (const key of keys) {
        await client.keypress(key);
        await sleep(keyDelayMs);
      }
      if (!(await foreground(channel)))
        throw Error("The channel left the foreground while keys were sent");
      return { sent: keys.length };
    });

    if (expectText.length)
      await step("check rendered text", async () => {
        let missing = expectText;
        try {
          await wait(async () => {
            const tree = await client.query("app-ui");
            missing = expectText.filter(
              (text) => !tree.includes(text) && !tree.includes(escapeXml(text)),
            );
            return missing.length === 0;
          }, "the expected text");
        } catch (error) {
          throw Error(`Text never appeared in the channel UI: ${missing.join(", ")}`, {
            cause: error.cause,
          });
        }
      }).catch(() => {});

    await step("take screenshot", async () => {
      await sleep(settleMs);
      const { data, format } = await client.screenshot(password);
      const file = "screenshot." + format;
      save(file, data);
      if (writeReference) {
        mkdirSync(dirname(resolve(writeReference)), { recursive: true });
        writeFileSync(resolve(writeReference), data);
        log(`note wrote reference screenshot to ${resolve(writeReference)}`);
      }
      report.screenshot = { file, format, bytes: data.length, comparison: null };
      if (!referenceImage) return { compared: false };
      const { mask, ...comparison } = compareImages(decodeImage(data), referenceImage, {
        channelTolerance,
        maxDifferentRatio,
      });
      report.screenshot.comparison = comparison;
      if (mask) {
        save("difference.png", encodePng(comparison.width, comparison.height, mask));
        report.screenshot.differenceFile = "difference.png";
      }
      if (!comparison.passed)
        throw Error(
          comparison.reason ??
            `Screenshot differs from the reference in ${(comparison.differentRatio * 100).toFixed(2)}% ` +
              `of pixels (allowed ${(maxDifferentRatio * 100).toFixed(2)}%); see difference.png`,
        );
      return { compared: true, differentRatio: comparison.differentRatio };
    });
  } catch {
    // The failing step is already in the report; restore the device below.
  } finally {
    if (diagnostics) {
      // Give the console a moment to flush output from the last key press.
      await sleep(Math.min(settleMs, 1000));
      const capture = diagnostics.snapshot();
      diagnostics.close();
      const { errors } = parseRokuHostDiagnostics(capture.lines);
      report.console = {
        available: capture.available,
        retainedLines: capture.lines.length,
        droppedLines: capture.droppedLines,
        errors,
      };
      save("console.json", JSON.stringify(capture, null, 2) + "\n");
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
            : { note: "No rollback ZIP was given; the smoke channel stays installed" }),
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
    report.status = report.failures.length ? "failed" : "passed";
    report.finishedAt = new Date().toISOString();
    save("report.json", JSON.stringify(report, null, 2) + "\n");
  }
  return report;
}

// ---------------------------------------------------------------------------
// Command line

const usage = `Usage: ROKU_HOST=... ROKU_DEV_PASSWORD=... node scripts/device-smoke.mjs --zip=CHANNEL.zip [options]

  --zip=PATH                 Channel ZIP to sideload (or pass it as the first argument)
  --output=DIR               New directory for report.json and the screenshot
                             (default .local/device-smoke/<time>)
  --reference=IMAGE          PNG or JPEG to compare the screenshot against
  --write-reference=IMAGE    Save this run's screenshot as a new reference
  --keys=Down,Select,...     Keys to press after launch (default ${defaultKeys.join(",")})
  --expect-text=TEXT         Text that must appear in the channel UI after the keys (repeatable)
  --tolerance=RATIO          Share of pixels allowed to differ (default ${defaults.maxDifferentRatio})
  --channel-tolerance=N      Per-channel difference before a pixel counts (default ${defaults.channelTolerance})
  --rollback=PATH            ZIP currently installed on the device; reinstalled afterwards
  --key-delay-ms=N           Pause after each key (default ${defaults.keyDelayMs})
  --settle-ms=N              Pause before the screenshot (default ${defaults.settleMs})

Environment: ROKU_HOST and ROKU_DEV_PASSWORD are required. ROKU_LEASE_DIR is the
lock directory shared by every job that uses the device (default ~/.roku-leases).`;

export async function main(argv = process.argv.slice(2), env = process.env) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      zip: { type: "string" },
      output: { type: "string" },
      reference: { type: "string" },
      "write-reference": { type: "string" },
      keys: { type: "string" },
      "expect-text": { type: "string", multiple: true },
      tolerance: { type: "string" },
      "channel-tolerance": { type: "string" },
      rollback: { type: "string" },
      "key-delay-ms": { type: "string" },
      "settle-ms": { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(usage);
    return 0;
  }
  const missing = ["ROKU_HOST", "ROKU_DEV_PASSWORD"].filter((name) => !env[name]);
  if (missing.length) {
    console.error(
      `Device smoke needs ${missing.join(" and ")} in the environment: the Roku's address ` +
        "and its developer (rokudev) password.\n\n" +
        usage,
    );
    return 2;
  }
  const zip = values.zip ?? positionals[0];
  if (!zip) {
    console.error("Choose the channel ZIP to sideload with --zip=PATH.\n\n" + usage);
    return 2;
  }
  const number = (name, fallback) => {
    if (values[name] === undefined) return fallback;
    const value = Number(values[name]);
    if (!Number.isFinite(value) || value < 0)
      throw Error(`--${name} must be a non-negative number`);
    return value;
  };
  const output =
    values.output ??
    resolve(
      import.meta.dirname,
      "../.local/device-smoke",
      new Date().toISOString().replaceAll(":", "-"),
    );
  let report;
  try {
    report = await runDeviceSmoke({
      host: env.ROKU_HOST,
      password: env.ROKU_DEV_PASSWORD,
      zip,
      output,
      reference: values.reference,
      writeReference: values["write-reference"],
      rollback: values.rollback,
      keys: values.keys
        ? values.keys
            .split(",")
            .map((key) => key.trim())
            .filter(Boolean)
        : undefined,
      expectText: values["expect-text"] ?? [],
      maxDifferentRatio: number("tolerance", defaults.maxDifferentRatio),
      channelTolerance: number("channel-tolerance", defaults.channelTolerance),
      keyDelayMs: number("key-delay-ms", defaults.keyDelayMs),
      settleMs: number("settle-ms", defaults.settleMs),
    });
  } catch (error) {
    console.error(`Device smoke could not run: ${error.message}`);
    return 1;
  }
  console.log(`Device smoke ${report.status}. Report: ${join(resolve(output), "report.json")}`);
  return report.status === "passed" ? 0 : 1;
}

if (import.meta.main) process.exitCode = await main();
