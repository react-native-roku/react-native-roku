import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { relative } from "node:path";
import { rokuBuildProfile } from "./environment.mjs";
import {
  createRokuDeviceClient,
  isRokuDeviceHost,
  parseActiveApp,
  parseDeviceFacts,
} from "./device.mjs";
import { RokuUserError } from "./errors.mjs";
import { buildRokuProject, readRokuConfig, rokuConfigWarnings, rokuZipPath } from "./project.mjs";

import { runUsage } from "./runUsage.mjs";
export { runUsage };

const consolePort = 8085;
const drawnPattern = /<(?:RenderableNode|Scene|Label|Rectangle|Poster)\b/;
const defaultTiming = {
  pollMs: 500,
  launchMs: 45000,
  installConfirmMs: 30000,
  installerReadyMs: 60000,
  rebootDownMs: 30000,
  rebootUpMs: 240000,
  settleMs: 1500,
  installerLaunchMs: 10000,
};

/** Parse `run`'s arguments. Throws a usage error for anything unrecognized. */
export function parseRunArguments(args) {
  const fail = (message) => new RokuUserError(message, { usage: runUsage });
  const options = {
    device: undefined,
    profile: "production",
    build: true,
    reboot: false,
    logs: false,
  };
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    const name = argument.split("=")[0];
    if (!["--device", "--profile", "--no-build", "--reboot", "--logs"].includes(name))
      throw fail(`Unknown option "${argument}".`);
    if (seen.has(name)) throw fail("Each option may be given only once.");
    seen.add(name);
    if (name === "--no-build") options.build = false;
    else if (name === "--reboot") options.reboot = true;
    else if (name === "--logs") options.logs = true;
    else {
      const value = argument.includes("=") ? argument.slice(name.length + 1) : args[++index];
      if (name === "--device") {
        if (!value || value.startsWith("--")) throw fail("--device needs the Roku's address.");
        options.device = value;
      } else {
        try {
          options.profile = rokuBuildProfile(value).name;
        } catch {
          throw fail(`Choose Roku profile production or development; got "${value}".`);
        }
      }
    }
  }
  return options;
}

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
async function waitUntil(check, timeoutMs, pollMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      if (await check()) return true;
    } catch {
      // The device may be restarting or busy; keep waiting until the deadline.
    }
    if (Date.now() + pollMs > deadline) return false;
    await sleep(pollMs);
  }
}
const decodeEntities = (text) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, "&");

/**
 * Whether the installer page names this ZIP as the installed channel. Newer
 * firmware prints "Currently Installed Application: <md5> zip file (<n> bytes)";
 * other firmware shows the values in adjacent table cells.
 */
export function installerPageNames(html, { md5, bytes }) {
  const plain = html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ");
  const explicit =
    /Currently Installed Application:\s*([a-f\d]{32})\s+zip file[^()]*\(([\d,]+) bytes\)/i.exec(
      plain,
    );
  if (explicit)
    return explicit[1].toLowerCase() === md5 && Number(explicit[2].replaceAll(",", "")) === bytes;
  const digests = plain.match(/\b[a-f\d]{32}\b/gi) ?? [];
  if (new Set(digests.map((value) => value.toLowerCase())).size !== 1) return false;
  if (digests[0].toLowerCase() !== md5) return false;
  const normalized = plain.replace(/\d[\d,]*/g, (value) => value.replaceAll(",", ""));
  return new RegExp("\\b" + bytes + "\\b").test(normalized);
}

/** Print the device console to `stdout` until the device closes it or `signal` aborts. */
function streamConsole(host, port, { stdout, stderr, signal }) {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port });
    let connected = false;
    const finish = () => {
      signal?.removeEventListener("abort", finish);
      socket.removeAllListeners("close");
      socket.destroy();
      resolve();
    };
    signal?.addEventListener("abort", finish, { once: true });
    if (signal?.aborted) return finish();
    socket.on("connect", () => {
      connected = true;
    });
    socket.on("data", (chunk) => stdout.write(chunk));
    socket.on("error", (error) => {
      if (!connected)
        stderr.write(
          `Warning: could not open the device console on ${host}:${port} (${error.code ?? error.message}). It allows one connection at a time; close other console sessions and try again.\n`,
        );
      finish();
    });
    socket.on("close", () => {
      if (connected) stderr.write("The device closed the console connection.\n");
      finish();
    });
  });
}

/**
 * Build, sideload, launch and confirm the app on a Roku, then optionally stream
 * its console. Prints progress (sentences when `human`, one JSON object
 * otherwise) and returns the result. User-fixable problems throw RokuUserError.
 */
export async function runRokuDeviceCommand(
  args,
  {
    root = process.cwd(),
    env = process.env,
    human = false,
    stdout = process.stdout,
    stderr = process.stderr,
    signal,
    build = buildRokuProject,
    transport = {},
    timing = {},
  } = {},
) {
  const options = parseRunArguments(args);
  const time = { ...defaultTiming, ...timing };
  const say = (line) => {
    if (human) stdout.write(line + "\n");
  };
  for (const warning of rokuConfigWarnings(root)) stderr.write(`Warning: ${warning}\n`);
  const config = readRokuConfig(root);
  const source = options.device
    ? "--device"
    : env.ROKU_HOST
      ? "ROKU_HOST"
      : config.device?.host
        ? "device.host in roku.config.json"
        : undefined;
  const host = options.device || env.ROKU_HOST || config.device?.host;
  if (!host)
    throw new RokuUserError(
      'There is no device address. Pass --device <ip>, set ROKU_HOST, or add "device": {"host": "<ip>"} to roku.config.json.',
    );
  if (!isRokuDeviceHost(host))
    throw new RokuUserError(
      `${source} is "${host}", which is not a device address. Use the Roku's IPv4 address or hostname without a URL, credentials, path or port.`,
    );
  const password = env.ROKU_DEV_PASSWORD;
  if (!password)
    throw new RokuUserError(
      "Set ROKU_DEV_PASSWORD in the environment to the developer password you chose on the Roku; run needs it to sideload.",
    );
  const zipPath = rokuZipPath(root, options.profile);
  if (!options.build && !existsSync(zipPath))
    throw new RokuUserError(
      `${relative(root, zipPath)} does not exist, so --no-build has nothing to install. Run without --no-build, or build first.`,
    );
  const client = createRokuDeviceClient({
    host,
    ecpPort: transport.ecpPort,
    installerPort: transport.installerPort,
    timeoutMs: transport.timeoutMs,
  });
  const title = config.displayName;

  // Check the device before spending time on a build.
  let facts;
  try {
    facts = parseDeviceFacts(await client.query("device-info"));
  } catch (error) {
    throw new RokuUserError(
      `Cannot reach a Roku at ${host}:${transport.ecpPort ?? 8060} (${error.message}). Check the address, that it is on the same network, and that Settings > System > Advanced system settings > Control by mobile apps is not Disabled.`,
    );
  }
  if (facts.developerEnabled === "false")
    throw new RokuUserError(
      `Developer mode is off on ${host}. Turn on the Development Application Installer first (https://developer.roku.com/dev/docs/developer-setup).`,
    );

  let zip = zipPath;
  if (options.build) {
    const built = await build(root, {
      profile: options.profile,
      sdkOutput: human ? "inherit" : "stderr",
    });
    zip = built.zip;
    say(`Built ${relative(root, zip)} (${built.profile} profile).`);
  } else say(`Using ${relative(root, zip)} (${options.profile} profile).`);
  const archive = readFileSync(zip);
  const expected = {
    md5: createHash("md5").update(archive).digest("hex"),
    bytes: archive.length,
  };

  if (options.reboot) {
    say(`Restarting ${host}...`);
    try {
      await client.reboot(password);
    } catch (error) {
      throw new RokuUserError(rebootFailure(host, error));
    }
    const wentDown = await waitUntil(
      async () => {
        try {
          await client.query("active-app");
        } catch {
          return true;
        }
        return false;
      },
      time.rebootDownMs,
      time.pollMs,
    );
    if (!wentDown)
      throw new RokuUserError(
        `${host} did not restart. Restart it from Settings > System > Power > System restart and run again.`,
      );
    const home = await waitUntil(
      async () => /<app\b[^>]*\btype="home"/i.test(await client.query("active-app")),
      time.rebootUpMs,
      time.pollMs,
    );
    if (!home)
      throw new RokuUserError(
        `${host} did not return to the Home screen after restarting. Check the device, then run again.`,
      );
    const ready = await waitUntil(
      () => client.installerPage(password),
      time.installerReadyMs,
      time.pollMs,
    );
    if (!ready)
      throw new RokuUserError(
        `${host} is at Home but the developer installer is not answering. Wait a moment and run again.`,
      );
    say("Device is back at Home.");
  }

  // The installer launches the channel itself; never close and relaunch it.
  let replyLost = false,
    installerReply = "";
  try {
    installerReply = await client.install(archive, password);
  } catch (error) {
    const message = error?.message ?? String(error);
    if (/^Developer installer refused/.test(message)) throw new RokuUserError(message);
    if (/\((?:401|403)\)/.test(message))
      throw new RokuUserError(
        `The developer installer on ${host} rejected ROKU_DEV_PASSWORD for the user rokudev.`,
      );
    // The installer sometimes loses its reply although the install worked, so
    // read the installer page, which names the installed ZIP's MD5.
    replyLost = true;
    const confirmed = await waitUntil(
      async () => installerPageNames(await client.installerPage(password), expected),
      time.installConfirmMs,
      time.pollMs,
    );
    if (!confirmed)
      throw new RokuUserError(
        `The install on ${host} could not be confirmed (${message}). Check the installer page at http://${host}/ and run again.`,
      );
  }
  // The installer neither replaces nor launches a ZIP identical to the installed one. Start
  // it, restarting a running copy: close it only once it is running, and wait for it to
  // leave the foreground before launching (a launch that overlaps a starting or closing
  // channel can leave the device unable to start any channel until a reboot).
  const identical = /Identical to previous version/i.test(installerReply ?? "");
  const isTitle = async () => {
    const active = parseActiveApp(await client.query("active-app"));
    return active.id === "dev" && decodeEntities(active.name ?? "") === title;
  };
  // With the reply lost, an identical ZIP looks like a confirmed install that never
  // launches. Launch it only once the installer has clearly not started anything.
  if (
    replyLost &&
    !(await waitUntil(isTitle, time.installerLaunchMs, time.pollMs)) &&
    !(await isTitle())
  )
    await client.launch();
  if (identical) {
    if (await isTitle()) {
      say(`The same build is already on ${host}; restarting it.`);
      await client.terminate().catch(() => {});
      await waitUntil(async () => !(await isTitle()), time.launchMs, time.pollMs);
      await new Promise((done) => setTimeout(done, time.settleMs));
    } else say(`The same build is already on ${host}; starting it.`);
    await client.launch();
  }
  const launched = performance.now();
  say(`Installed on ${host} (md5 ${expected.md5}).`);

  let last = { foreground: null };
  const running = await waitUntil(
    async () => {
      const active = parseActiveApp(await client.query("active-app"));
      last = {
        foreground: active.id === "dev" && decodeEntities(active.name ?? "") === title,
        active,
      };
      return last.foreground && drawnPattern.test(await client.query("app-ui"));
    },
    time.launchMs,
    time.pollMs,
  );
  if (!running) {
    const seconds = Math.round(time.launchMs / 1000);
    const state = last.foreground
      ? `it is in the foreground but drew nothing after ${seconds} s`
      : `it did not become the active app within ${seconds} s${last.active?.name ? ` (active: ${last.active.name})` : ""}`;
    throw new RokuUserError(
      `The app did not start on ${host}: ${state}. The device sometimes needs a restart after repeated sideloads; run again with --reboot or restart it from Settings > System > Power > System restart. The device console is on port ${consolePort}.`,
    );
  }
  const seconds = Math.round((performance.now() - launched) / 100) / 10;
  const result = {
    status: "running",
    device: host,
    app: title,
    profile: options.profile,
    zip,
    md5: expected.md5,
    bytes: expected.bytes,
    rebooted: options.reboot,
    installerReplyLost: replyLost,
    identical,
    seconds,
  };
  if (human) say(`Running in ${seconds.toFixed(1)} s.`);
  else stdout.write(JSON.stringify(result) + "\n");

  if (options.logs) {
    say(`Streaming the device console (port ${consolePort}); press Ctrl+C to stop.`);
    const controller = new AbortController();
    const stop = () => controller.abort();
    if (!signal) process.once("SIGINT", stop);
    try {
      await streamConsole(host, transport.consolePort ?? consolePort, {
        stdout,
        stderr,
        signal: signal ?? controller.signal,
      });
    } finally {
      process.removeListener("SIGINT", stop);
    }
  }
  return result;
}

function rebootFailure(host, error) {
  const message = error?.message ?? String(error);
  return /returned 404/.test(message)
    ? `${host} does not support restarting through the developer installer (Roku OS 15.0.4 or later is needed). Restart it from Settings > System > Power > System restart.`
    : /\((?:401|403)\)/.test(message)
      ? `The developer installer on ${host} rejected ROKU_DEV_PASSWORD for the user rokudev.`
      : message;
}
