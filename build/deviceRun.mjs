import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { existsSync, readFileSync } from "node:fs";
import { createConnection, isIP } from "node:net";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { relative } from "node:path";
import { rokuBuildProfile } from "./environment.mjs";
import {
  createRokuDeviceClient,
  isLocalRokuDeviceAddress,
  isRokuDeviceHost,
  parseActiveApp,
  parseDeviceFacts,
  terminalText,
} from "./device.mjs";
import { RokuUserError } from "./errors.mjs";
import { readInstallerConfig, rokuConfigWarnings, rokuZipPath } from "./project.mjs";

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
  consoleConnectMs: 2000,
  consoleBacklogMs: 300,
  hostReadyMs: 30000,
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
    watch: false,
  };
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    const name = argument.split("=")[0];
    if (!["--device", "--profile", "--no-build", "--reboot", "--logs", "--watch"].includes(name))
      throw fail(`Unknown option "${argument}".`);
    if (seen.has(name)) throw fail("Each option may be given only once.");
    seen.add(name);
    if (name === "--no-build") options.build = false;
    else if (name === "--reboot") options.reboot = true;
    else if (name === "--logs") options.logs = true;
    else if (name === "--watch") options.watch = true;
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
  if (options.watch && options.logs)
    throw fail("--watch and --logs cannot be combined; stream the console from another terminal.");
  if (options.watch && !options.build)
    throw fail("--watch builds after each change; drop --no-build.");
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

/**
 * One connection to the device console (port 8085), which accepts a single client. It
 * keeps the lines it receives so run can confirm the React host started and, with
 * --logs, print them. `connected` resolves to false when the console is unavailable.
 */
function openConsole(host, port, { connectMs = 2000 } = {}) {
  const socket = createConnection({ host, port });
  const lines = [];
  const listeners = new Set();
  let buffer = "",
    closed = false,
    onClose = () => {};
  const connected = new Promise((resolve) => {
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, connectMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(true);
    });
    socket.once("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
  socket.on("error", () => {});
  const decoder = new StringDecoder("utf8");
  function emit(line) {
    const text = terminalText(line);
    lines.push(text);
    for (const listener of listeners) listener(text + "\n");
  }
  socket.on("data", (chunk) => {
    buffer += decoder.write(chunk);
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      emit(buffer.slice(0, index));
      buffer = buffer.slice(index + 1);
    }
  });
  socket.on("close", () => {
    buffer += decoder.end();
    if (buffer) emit(buffer);
    closed = true;
    onClose();
  });
  return {
    connected,
    lines,
    /** Wait for a line after `from` matching `pattern`, or undefined after `ms`. */
    async waitFor(pattern, from, ms, pollMs) {
      const end = performance.now() + ms;
      for (;;) {
        const hit = lines.slice(from).find((line) => pattern.test(line));
        if (hit || closed || performance.now() >= end) return hit;
        await new Promise((done) => setTimeout(done, pollMs));
      }
    },
    /** Write everything after `from`, then new data, to `stdout` until `signal` aborts. */
    stream(from, { stdout, stderr, signal }) {
      return new Promise((resolve) => {
        for (const line of lines.slice(from)) stdout.write(line + "\n");
        const forward = (chunk) => stdout.write(chunk);
        const finish = () => {
          signal?.removeEventListener("abort", finish);
          listeners.delete(forward);
          resolve();
        };
        if (closed || signal?.aborted) return finish();
        listeners.add(forward);
        signal?.addEventListener("abort", finish, { once: true });
        onClose = () => {
          stderr.write("The device closed the console connection.\n");
          finish();
        };
      });
    },
    close() {
      onClose = () => {};
      socket.destroy();
    },
  };
}

/** Build plugins run in a process that never receives the installer password. */
function buildForDevice(root, { profile, env }) {
  const cli = fileURLToPath(new URL("../bin/react-native-roku.mjs", import.meta.url));
  const child = spawnSync(process.execPath, [cli, "build", `--profile=${profile}`], {
    cwd: root,
    env: { ...env, ROKU_JSON: "1" },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (child.error) throw child.error;
  if (child.status !== 0)
    throw new RokuUserError(`Roku build exited ${child.status ?? child.signal}.`);
  return JSON.parse(child.stdout.trim());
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
    build = buildForDevice,
    transport = {},
    timing = {},
    discover,
  } = {},
) {
  const options = parseRunArguments(args);
  const time = { ...defaultTiming, ...timing };
  const say = (line) => {
    if (human) stdout.write(line + "\n");
  };
  for (const warning of rokuConfigWarnings(root)) stderr.write(`Warning: ${warning}\n`);
  const config = readInstallerConfig(root);
  let source = options.device
    ? "--device"
    : env.ROKU_HOST
      ? "ROKU_HOST"
      : config.device?.host
        ? "device.host in roku.config.json"
        : undefined;
  let host = options.device || env.ROKU_HOST || config.device?.host;
  let discovered;
  // In a terminal, a single Roku in developer mode on the network needs no address.
  if (!host && human && discover) {
    const found = (await discover()).filter((device) => device.developer);
    if (found.length === 1) {
      [discovered] = found;
      host = discovered.host;
      source = "network discovery";
    } else if (found.length > 1)
      throw new RokuUserError(
        `${found.length} Rokus in developer mode are on this network (${found.map((device) => device.host).join(", ")}). Pass --device <ip> to choose one.`,
      );
  }
  if (!host)
    throw new RokuUserError(
      'There is no device address. Pass --device <ip>, set ROKU_HOST, or add "device": {"host": "<ip>"} to roku.config.json. react-native-roku devices lists the Rokus on this network.',
    );
  if (!isRokuDeviceHost(host))
    throw new RokuUserError(
      `${source} is "${host}", which is not a device address. Use the Roku's IPv4 address or hostname without a URL, credentials, path or port.`,
    );
  if (source === "device.host in roku.config.json" || discovered) {
    const addresses = isIP(host)
      ? [{ address: host }]
      : await lookup(host, { family: 4, all: true }).catch(() => []);
    const local = addresses.find(({ address }) => isLocalRokuDeviceAddress(address));
    if (!local)
      throw new RokuUserError(
        `${source} must select a private or link-local Roku address or a loopback relay. Pass --device <address> or set ROKU_HOST to select an address explicitly.`,
      );
    // Use the checked address for the subsequent connection, without resolving it again.
    host = local.address;
  }
  if (discovered)
    say(
      `Using the Roku at ${host} (${terminalText(discovered.name ?? "found on this network")}); pass --device to choose another.`,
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
    const buildEnv = { ...process.env, ...env };
    delete buildEnv.ROKU_DEV_PASSWORD;
    const built = await build(root, {
      env: buildEnv,
      profile: options.profile,
      sdkOutput: human ? "inherit" : "stderr",
    });
    zip = built.zip;
    for (const warning of built.warnings ?? []) stderr.write(`Warning: ${warning}\n`);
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

  // Open the console before installing so the new host's first lines are kept. It takes
  // one client; when another session holds it, run cannot confirm the React host.
  const deviceConsole = openConsole(host, transport.consolePort ?? consolePort, {
    connectMs: time.consoleConnectMs,
  });
  let streaming = false;
  try {
    const consoleOpen = await deviceConsole.connected;
    if (consoleOpen) await new Promise((done) => setTimeout(done, time.consoleBacklogMs));
    const consoleFrom = deviceConsole.lines.length;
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
        `The app did not start on ${host}: ${state}. A Roku stops starting apps until it restarts, for example after Perfetto tracing (\`rk perfetto enable\`) that nothing reads; run again with --reboot or restart it from Settings > System > Power > System restart. The device console is on port ${consolePort}.`,
      );
    }
    // The SceneGraph tree exists before React has rendered; the host logs when it is ready.
    let hostReady = null;
    if (consoleOpen) {
      const line = await deviceConsole.waitFor(
        /RNR_HOST_READY|ROKU_HOST_ERROR|ROKU_RENDER_ERROR/,
        consoleFrom,
        time.hostReadyMs,
        time.pollMs,
      );
      if (line && /ROKU_(?:HOST|RENDER)_ERROR/.test(line))
        throw new RokuUserError(
          `The app started on ${host}, but its React host failed: ${line.replace(/^\[TS\]:\s*/, "")}. The device console (port ${consolePort}) has the details.`,
        );
      hostReady = Boolean(line);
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
      hostReady,
      seconds,
    };
    if (human) {
      say(`Running in ${seconds.toFixed(1)} s.`);
      if (hostReady === false)
        say(
          `The React host has not reported ready after ${Math.round(time.hostReadyMs / 1000)} s; check the device console (port ${consolePort}).`,
        );
      if (hostReady === null)
        say(
          "The device console was busy (it allows one connection), so run could not confirm the React host started.",
        );
    } else stdout.write(JSON.stringify(result) + "\n");

    if (options.logs) {
      if (!consoleOpen) {
        stderr.write(
          `Warning: could not open the device console on ${host}:${transport.consolePort ?? consolePort}. It allows one connection at a time; close other console sessions and try again.\n`,
        );
        return result;
      }
      say(`Streaming the device console (port ${consolePort}); press Ctrl+C to stop.`);
      const controller = new AbortController();
      const stop = () => controller.abort();
      if (!signal) process.once("SIGINT", stop);
      streaming = true;
      try {
        await deviceConsole.stream(consoleFrom, {
          stdout,
          stderr,
          signal: signal ?? controller.signal,
        });
      } finally {
        process.removeListener("SIGINT", stop);
        deviceConsole.close();
      }
    }
    return result;
  } finally {
    if (!streaming) deviceConsole.close();
  }
}

function rebootFailure(host, error) {
  const message = error?.message ?? String(error);
  return /returned 404/.test(message)
    ? `${host} does not support restarting through the developer installer (Roku OS 15.0.4 or later is needed). Restart it from Settings > System > Power > System restart.`
    : /\((?:401|403)\)/.test(message)
      ? `The developer installer on ${host} rejected ROKU_DEV_PASSWORD for the user rokudev.`
      : message;
}
