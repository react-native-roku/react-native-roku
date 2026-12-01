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
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { holdDeviceLock } from "../benchmarks/navigation/deviceLock.mjs";
import { createDeviceSession, escapeXml } from "./lib/deviceSession.mjs";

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

/**
 * Run the device smoke and return its report. Writes report.json, the
 * screenshot, a difference mask and the console lines into `output`, which
 * must not exist yet. The install, launch and restore steps are shared with
 * the lab runner (scripts/lib/deviceSession.mjs).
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
  quietMs,
  pollMs = defaults.pollMs,
  timeoutMs = defaults.timeoutMs,
  leaseDirectory,
  ecpPort,
  installerPort,
  consolePort,
  readyMarker,
  log = (line) => console.log(line),
}) {
  const referenceImage = reference ? decodeImage(readFileSync(reference)) : null;
  const report = {
    schema: "react-native-roku-device-smoke/v1",
    status: "running",
    startedAt: new Date().toISOString(),
    channel: null,
    device: null,
    steps: [],
    keys,
    expectText,
    screenshot: null,
    console: null,
    restoration: null,
    failures: [],
  };
  const session = createDeviceSession({
    host,
    password,
    zip,
    rollback,
    report,
    log,
    pollMs,
    timeoutMs,
    settleMs,
    quietMs,
    leaseDirectory,
    ecpPort,
    installerPort,
    consolePort,
    readyMarker,
  });
  const { client, channel, step, wait } = session;
  report.channel = { title: channel.title, sha256: channel.sha256, bytes: channel.bytes.length };
  const folder = resolve(output);
  mkdirSync(dirname(folder), { recursive: true });
  mkdirSync(folder);
  const save = (name, content) => writeFileSync(join(folder, name), content, { flag: "wx" });
  try {
    await session.checkDevice();
    await session.connectConsole();
    await session.sideload();
    await session.launch();

    await step("send keys", async () => {
      for (const key of keys) {
        await client.keypress(key);
        await sleep(keyDelayMs);
      }
      if (!(await session.foreground(channel)))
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
    const capture = await session.finish();
    if (capture) save("console.json", JSON.stringify(capture, null, 2) + "\n");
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

if (import.meta.main) {
  const locked = await holdDeviceLock();
  process.exitCode = locked ?? (await main());
}
