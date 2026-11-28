// Whether a Roku can still start a developer channel, and recovery when it cannot.
//
// A Roku sometimes stops starting developer channels after a launch, a close or a
// sideload: the channel comes to the foreground, but Main never runs, and nothing starts
// again until a reboot (results/2026-11-28-stability). Its ECP still answers and Home
// still works, so neither proves the device healthy. A launch whose scene appears does.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const drawnPattern = /<(?:[A-Za-z]*Scene|Label|Rectangle|Poster|RenderableNode)\b/;

async function ecp(host, path, method = "GET") {
  const response = await fetch(`http://${host}:8060${path}`, {
    method,
    signal: AbortSignal.timeout(5000),
  });
  return response.text();
}

async function until(check, ms, step = 250) {
  const begin = Date.now();
  while (Date.now() - begin < ms) {
    if (await check().catch(() => false)) return true;
    await sleep(step);
  }
  return false;
}

const running = async (host) =>
  !/<(?:state|channel-state)>\s*inactive\s*</i.test(await ecp(host, "/query/app-state/dev"));

/** Closes the developer channel with Back, falling back to exit-app and its teardown. */
export async function closeChannel(host) {
  if (!(await running(host).catch(() => false))) return;
  for (let press = 0; press < 3 && (await running(host)); press++) {
    await ecp(host, "/keypress/Back", "POST").catch(() => "");
    await until(async () => !(await running(host)), 3000);
  }
  if (await running(host)) {
    await ecp(host, "/exit-app/dev/true", "POST").catch(() => "");
    await until(async () => !(await running(host)), 20000);
    await sleep(6000);
  }
  await sleep(4000);
}

/** Launches the installed developer channel and reports whether its scene appeared. */
export async function canStartChannels(host, { timeoutMs = 15000 } = {}) {
  await closeChannel(host);
  await ecp(host, "/launch/dev", "POST").catch(() => "");
  const drawn = await until(
    async () => drawnPattern.test(await ecp(host, "/query/app-ui")),
    timeoutMs,
  );
  // A channel is not closed before it can have finished starting.
  await sleep(8000);
  await closeChannel(host);
  return drawn;
}

export async function reboot(host) {
  const uptime = async () =>
    Number(/<uptime>(\d+)</.exec(await ecp(host, "/query/device-info"))?.[1]);
  const before = await uptime().catch(() => Infinity);
  execFileSync(
    resolve(import.meta.dirname, "../../node_modules/.bin/rk"),
    ["device", "reboot", host, "--local", "--json"],
    { stdio: "pipe", timeout: 25000 },
  );
  const back = await until(
    async () => {
      const value = await uptime();
      return value < before && value > 30;
    },
    240000,
    5000,
  );
  if (back) await sleep(8000);
  return back;
}

/**
 * Makes sure the Roku can start channels: checks, and if it cannot, reboots once and
 * checks again. Returns { healthy, rebooted }.
 */
export async function ensureHealthy(host, log = () => {}) {
  if (await canStartChannels(host)) return { healthy: true, rebooted: false };
  log("The Roku stopped starting channels; rebooting");
  if (!(await reboot(host))) return { healthy: false, rebooted: true };
  return { healthy: await canStartChannels(host), rebooted: true };
}
