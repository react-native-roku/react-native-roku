import { createHash, randomBytes } from "node:crypto";
import { createConnection, isIPv4 } from "node:net";
import { StringDecoder } from "node:string_decoder";
import { isRokuDiagnosticError } from "./identity.mjs";
export { parseRokuHostDiagnostics } from "./identity.mjs";
const xmlText = (xml, name) =>
  new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`, "i").exec(xml)?.[1]?.trim() ?? null;
const attribute = (text, name) => new RegExp(`\\b${name}="([^"]*)"`, "i").exec(text)?.[1] ?? null;
/** Remove control characters before printing a device label or console line. */
export function terminalText(value) {
  return String(value)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/[\x00-\x1f\x7f-\x9f]/g, "");
}
export function parseActiveApp(xml) {
  const element = /<app\b[^>]*>([^<]*)<\/app>/.exec(xml);
  return element
    ? { id: attribute(element[0], "id"), name: element[1].trim() }
    : { id: null, name: null };
}
export function parseMediaPlayer(xml) {
  const player = /<player\b[^>]*>/.exec(xml)?.[0] ?? "";
  const seconds = (value) => {
    if (!value) return null;
    const number = parseFloat(value);
    return Number.isFinite(number) ? number / (value.includes("ms") ? 1000 : 1) : null;
  };
  return {
    state: attribute(player, "state"),
    error: attribute(player, "error"),
    positionSeconds: seconds(xmlText(xml, "position")),
    durationSeconds: seconds(xmlText(xml, "duration")),
  };
}
export function parseDeviceFacts(xml) {
  return {
    model: xmlText(xml, "model-number"),
    modelName: xmlText(xml, "model-name"),
    firmware: xmlText(xml, "software-version"),
    firmwareBuild: xmlText(xml, "software-build"),
    developerEnabled: xmlText(xml, "developer-enabled"),
  };
}
/** Whether a value is an IPv4 address or hostname with no URL, credentials, path or port. */
export const isRokuDeviceHost = (host) =>
  typeof host === "string" &&
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?)$/.test(host) &&
  !host.includes("..");
/** Device addresses that a project or discovery can select without explicit user input. */
export function isLocalRokuDeviceAddress(host) {
  if (!isIPv4(host)) return false;
  const [a, b] = host.split(".").map(Number);
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}
/** True for a request that failed because the device closed the connection. */
function closedConnection(error) {
  const cause = error?.cause;
  return (
    error?.name === "TypeError" &&
    (cause?.code === "UND_ERR_SOCKET" ||
      cause?.code === "ECONNRESET" ||
      /other side closed/i.test(String(cause?.message)))
  );
}

export function createRokuDeviceClient({
  host,
  ecpPort = 8060,
  installerPort = 80,
  timeoutMs = 5000,
}) {
  if (!isRokuDeviceHost(host))
    throw Error(
      "Choose a device IPv4 address or hostname without a URL, credentials, path or port",
    );
  const origin = `http://${host}:${ecpPort}`,
    installer = `http://${host}:${installerPort}`;
  const request = async (path, { method = "GET", headers, body, base = origin } = {}) => {
    const send = () =>
      fetch(new URL(path, base), {
        method,
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    let result;
    try {
      result = await send();
    } catch (error) {
      // The Roku closes idle keep-alive connections; a query sent on one fails
      // with "other side closed" before the device saw it. Ask once more. A
      // POST is not repeated, since the device may have acted on it.
      if (method !== "GET" || !closedConnection(error)) throw error;
      result = await send();
    }
    if (!result.ok) throw Error(`Roku ${method} ${path} returned ${result.status}`);
    return result;
  };
  const query = async (name) => {
    if (!/^[a-z0-9/-]+(?:\?[a-z0-9_=&]+)?$/i.test(name) || name.toLowerCase().includes("registry"))
      throw Error("Unsupported diagnostic query");
    return (await request("/query/" + name)).text();
  };
  const keypress = async (key) => {
    // Typing into a keyboard dialog: one printable character per literal key.
    const literal = /^Lit_(.)$/su.exec(key)?.[1];
    if (literal !== undefined && !/\p{C}/u.test(literal)) {
      await request("/keypress/Lit_" + encodeURIComponent(literal), { method: "POST" });
      return;
    }
    if (
      ![
        "Up",
        "Down",
        "Left",
        "Right",
        "Select",
        "Back",
        "Home",
        "Play",
        "Rev",
        "Fwd",
        "Info",
        "Backspace",
      ].includes(key)
    )
      throw Error("Unsupported qualification key");
    await request("/keypress/" + key, { method: "POST" });
  };
  async function digest(path, options, password, timeout = timeoutMs) {
    const url = new URL(path, installer);
    // A Roku may close the connection as soon as it challenges an upload,
    // while fetch is still sending the ZIP. Request the challenge with a GET
    // and send the archive only once, on the authenticated POST.
    const uploading = path === "/plugin_install" && options.method === "POST";
    const challenge = await fetch(url, {
      ...(uploading ? {} : options),
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
    if (challenge.ok && !uploading) return challenge;
    if (challenge.status !== 401)
      throw Error(`Developer installer ${path} returned ${challenge.status}`);
    const header = challenge.headers.get("www-authenticate") ?? "";
    const fields = Object.fromEntries(
      [...header.matchAll(/([a-z]+)=(?:"([^"]*)"|([^, ]+))/gi)].map((match) => [
        match[1].toLowerCase(),
        match[2] ?? match[3],
      ]),
    );
    if (
      !/^Digest /i.test(header) ||
      !fields.realm ||
      !fields.nonce ||
      !["MD5", "SHA-256"].includes(fields.algorithm ?? "MD5") ||
      !fields.qop
        ?.split(",")
        .map((value) => value.trim())
        .includes("auth")
    )
      throw Error("Unsupported developer authentication challenge");
    const algorithm = (fields.algorithm ?? "MD5").toLowerCase().replace("-", ""),
      hash = (value) => createHash(algorithm).update(value).digest("hex"),
      username = "rokudev",
      cnonce = randomBytes(12).toString("hex"),
      nc = "00000001",
      uri = url.pathname + url.search,
      method = options.method ?? "GET";
    const response = hash(
      `${hash(`${username}:${fields.realm}:${password}`)}:${fields.nonce}:${nc}:${cnonce}:auth:${hash(`${method}:${uri}`)}`,
    );
    const quote = (value) =>
      '"' + String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"') + '"';
    const authorization =
      "Digest " +
      Object.entries({
        username,
        realm: fields.realm,
        nonce: fields.nonce,
        uri,
        response,
        algorithm: fields.algorithm ?? "MD5",
        qop: "auth",
        nc,
        cnonce,
        ...(fields.opaque ? { opaque: fields.opaque } : {}),
      })
        .map(
          ([name, value]) =>
            `${name}=${["algorithm", "qop", "nc"].includes(name) ? value : quote(value)}`,
        )
        .join(", ");
    const result = await fetch(url, {
      ...options,
      headers: { ...options.headers, Authorization: authorization },
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
    if (!result.ok)
      throw Error(`Developer installer ${path} authentication/request failed (${result.status})`);
    return result;
  }
  const requirePassword = (password, action) => {
    if (!password) throw Error(`Set ROKU_DEV_PASSWORD in the environment to ${action}`);
  };
  /** Sideload a channel ZIP through the developer installer and return its HTML reply. */
  async function install(archive, password, { timeoutMs: uploadTimeoutMs = 120000 } = {}) {
    requirePassword(password, "sideload a channel");
    const form = new FormData();
    form.append("mysubmit", "Install");
    form.append("archive", new Blob([archive], { type: "application/zip" }), "channel.zip");
    form.append("passwd", "");
    const html = await (
      await digest("/plugin_install", { method: "POST", body: form }, password, uploadTimeoutMs)
    ).text();
    const failure = /Install Failure[^<]*/i.exec(html);
    if (failure) throw Error(`Developer installer refused the channel: ${failure[0].trim()}`);
    return html;
  }
  /** Read the developer installer page, which names the installed ZIP's MD5 and size. */
  async function installerPage(password) {
    requirePassword(password, "read the developer installer");
    return (await digest("/plugin_install", {}, password)).text();
  }
  /**
   * Ask the device to restart through the developer installer's system-update
   * route (the route `rk device reboot` uses; Roku OS 15.0.4 or later). The
   * device may drop the connection as it goes down, so a lost reply is not an
   * error: callers confirm the restart by watching the device.
   */
  async function reboot(password) {
    requirePassword(password, "restart the device");
    const form = new FormData();
    form.append("mysubmit", "Reboot");
    try {
      await digest("/plugin_swup", { method: "POST", body: form }, password);
    } catch (error) {
      if (/^Developer installer/.test(error?.message ?? "")) throw error;
    }
  }
  async function screenshot(password) {
    requirePassword(password, "collect a developer screenshot");
    const form = new FormData();
    form.append("mysubmit", "Screenshot");
    form.append("archive", "");
    form.append("passwd", "");
    const html = await (
      await digest("/plugin_inspect", { method: "POST", body: form }, password)
    ).text();
    const match = /<img\s+src="(pkgs\/dev\.(?:jpg|png)(?:\?[^"<>]*)?)"/i.exec(html);
    if (!match)
      throw Error(
        "Developer installer returned no screenshot; keep the sideloaded app in the foreground",
      );
    const data = Buffer.from(await (await digest("/" + match[1], {}, password)).arrayBuffer());
    const format = data.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71]))
      ? "png"
      : data.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
        ? "jpg"
        : null;
    if (!format) throw Error("Developer installer returned non-image screenshot data");
    return { data, format };
  }
  return {
    query,
    keypress,
    screenshot,
    install,
    installerPage,
    reboot,
    launch: async () => {
      await request("/launch/dev", { method: "POST" });
    },
    terminate: async () => {
      const result = await fetch(new URL("/exit-app/dev/true", origin), {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!result.ok && result.status !== 404)
        throw Error(`Roku cold-start termination returned ${result.status}`);
      return result.status === 404 ? "not-running" : "terminated";
    },
    appInstalled: async (expectedName) => {
      const xml = await query("apps");
      return [...xml.matchAll(/<app\b[^>]*>([^<]*)<\/app>/g)].some(
        (match) => attribute(match[0], "id") === "dev" && match[1].trim() === expectedName,
      );
    },
  };
}
/** Only diagnostic-prefixed lines are retained. Arbitrary application logs are not collected. */
export function captureRokuDiagnostics(
  host,
  { port = 8085, maxLines = 2000, maxLineLength = 8192 } = {},
) {
  if (
    !Number.isInteger(maxLines) ||
    maxLines < 1 ||
    maxLines > 10000 ||
    !Number.isInteger(maxLineLength) ||
    maxLineLength < 256 ||
    maxLineLength > 16384
  )
    throw Error("Choose bounded diagnostic line and buffer limits");
  const lines = [];
  let decoder = new StringDecoder("utf8");
  let pending = "",
    available = false,
    status = "connecting",
    discarded = false,
    droppedLines = 0,
    settle;
  const ready = new Promise((resolve) => {
    settle = resolve;
  });
  const retain = (value) => {
    const line = value.replace(/\r/g, "").replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
    if (!line.includes("RNR_") && !isRokuDiagnosticError(line)) return;
    lines.push(
      line
        .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
        .replace(
          /((?:token|password|authorization|cookie|secret)["']?\s*[=:]\s*)("(?:\\.|[^"])*"|'[^']*'|[^,\s}]+)/gi,
          "$1[redacted]",
        )
        .replace(/https?:\/\/[^\s"']+/gi, "[url omitted]"),
    );
    if (lines.length > maxLines) {
      lines.shift();
      droppedLines++;
    }
  };
  const flush = () => {
    if (!discarded && pending) retain(pending);
    pending = "";
    discarded = false;
  };
  const socket = createConnection({ host, port });
  socket.setTimeout(5000, () => {
    status = "timed-out";
    settle(false);
    socket.destroy();
  });
  socket.on("connect", () => {
    available = true;
    status = "connected";
    settle(true);
    socket.setTimeout(0);
  });
  socket.on("error", () => {
    status = "error";
    settle(false);
  });
  socket.on("close", () => {
    flush();
    if (status === "connected" || status === "connecting") status = "closed";
    settle(false);
  });
  socket.on("data", (data) => {
    const complete = decoder.write(data).split("\n");
    for (let index = 0; index < complete.length; index++) {
      const part = complete[index];
      if (!discarded && pending.length + part.length <= maxLineLength) pending += part;
      else {
        if (!discarded) droppedLines++;
        discarded = true;
        pending = "";
      }
      if (index === complete.length - 1) break;
      const line = pending;
      pending = "";
      if (discarded) {
        discarded = false;
        continue;
      }
      retain(line);
    }
  });
  return {
    ready,
    clear: () => {
      lines.length = 0;
      pending = "";
      discarded = false;
      droppedLines = 0;
      decoder = new StringDecoder("utf8");
    },
    snapshot: () => ({ available, status, droppedLines, lines: [...lines] }),
    close: () => {
      flush();
      settle(false);
      socket.destroy();
    },
  };
}
