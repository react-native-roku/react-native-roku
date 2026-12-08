// Finds Rokus on the local network: Roku answers SSDP searches for "roku:ecp" with its
// ECP address, and /query/device-info says what it is and whether developer mode is on.
import { createSocket } from "node:dgram";
import { isLocalRokuDeviceAddress, terminalText } from "./device.mjs";

const searchTarget = "roku:ecp";
const search = [
  "M-SEARCH * HTTP/1.1",
  "HOST: 239.255.255.250:1900",
  'MAN: "ssdp:discover"',
  `ST: ${searchTarget}`,
  "MX: 1",
  "",
  "",
].join("\r\n");

/** Use the sender of a Roku ECP reply as the discovery address. */
export function ssdpRokuHost(response, address) {
  if (!isLocalRokuDeviceAddress(address)) return undefined;
  const headers = Object.fromEntries(
    response
      .split(/\r?\n/)
      .map((line) => /^([^:]+):\s*(.*)$/.exec(line))
      .filter(Boolean)
      .map(([, name, value]) => [name.trim().toLowerCase(), value.trim()]),
  );
  if (headers.st !== searchTarget && !/roku/i.test(headers.server ?? "")) return undefined;
  try {
    const url = new URL(headers.location);
    return url.protocol === "http:" && url.port === "8060" ? address : undefined;
  } catch {
    return undefined;
  }
}

const field = (xml, name) =>
  new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1]?.trim() || undefined;

/** The facts `devices` prints, from /query/device-info. */
export function parseDeviceInfo(host, xml) {
  return {
    host,
    name: field(xml, "user-device-name") ?? field(xml, "friendly-device-name"),
    model: [field(xml, "model-name"), field(xml, "model-number")].filter(Boolean).join(" "),
    os: field(xml, "software-version"),
    developer: field(xml, "developer-enabled") === "true",
  };
}

/** Rokus that answer within `timeoutMs`, with their device facts, sorted by address. */
export async function discoverRokus({ timeoutMs = 2000, fetchImpl = fetch } = {}) {
  const hosts = new Set();
  await new Promise((resolve) => {
    const socket = createSocket({ type: "udp4", reuseAddr: true });
    const finish = () => {
      clearTimeout(timer);
      socket.close();
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    socket.on("message", (message, peer) => {
      const host = ssdpRokuHost(message.toString("utf8"), peer.address);
      if (host) hosts.add(host);
    });
    socket.on("error", finish);
    socket.bind(0, () => {
      const payload = Buffer.from(search);
      // A second search covers a dropped datagram.
      for (const delay of [0, 300])
        setTimeout(() => socket.send(payload, 1900, "239.255.255.250", () => {}), delay);
    });
  });
  const devices = await Promise.all(
    [...hosts].map(async (host) => {
      try {
        const response = await fetchImpl(`http://${host}:8060/query/device-info`, {
          signal: AbortSignal.timeout(3000),
        });
        return parseDeviceInfo(host, await response.text());
      } catch {
        return { host, developer: false };
      }
    }),
  );
  return devices.sort((a, b) => a.host.localeCompare(b.host, undefined, { numeric: true }));
}

/** Turning on developer mode, from Roku's documentation. */
export const developerModeKeys = "Home ×3, Up ×2, Right, Left, Right, Left, Right";

/** What `devices` prints in a terminal. */
export function describeDevices(devices) {
  if (!devices.length)
    return "No Roku answered on this network. Check that it is on and on the same network as this computer, or pass --device <ip> (Settings > Network > About on the Roku shows its address).";
  const lines = [`Found ${devices.length} Roku${devices.length === 1 ? "" : "s"}:`];
  for (const device of devices) {
    const singleLine = (value) => terminalText(value.replace(/[\r\n\t]+/g, " "));
    const details = [device.model, device.os && `Roku OS ${device.os}`]
      .filter(Boolean)
      .map(singleLine)
      .join(", ");
    lines.push(
      `  ${device.host.padEnd(15)}  ${singleLine(device.name ?? "Roku")}${details ? ` (${details})` : ""}  ${device.developer ? "developer mode on" : "developer mode off"}`,
    );
  }
  const ready = devices.filter((device) => device.developer);
  if (ready.length) lines.push("", `Run on it: react-native-roku run --device ${ready[0].host}`);
  if (ready.length < devices.length)
    lines.push("", `To turn on developer mode, press ${developerModeKeys} on the remote.`);
  return lines.join("\n");
}
