// A console capture that stamps each kept line with the host clock. It keeps
// what captureRokuDiagnostics keeps (lines with RNR_ and error lines), with the
// same redaction, and answers the same calls, so it can stand in for it.
import { createConnection } from "node:net";
import { StringDecoder } from "node:string_decoder";
import { isRokuDiagnosticError } from "../../build/identity.mjs";

export function redactConsoleLine(value) {
  return value
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(
      /((?:token|password|authorization|cookie|secret)["']?\s*[=:]\s*)("(?:\\.|[^"])*"|'[^']*'|[^,\s}]+)/gi,
      "$1[redacted]",
    )
    .replace(/https?:\/\/[^\s"']+/gi, "[url omitted]");
}

/** Split a chunk stream into kept, redacted lines. Exposed for tests. */
export function createLineKeeper({ maxLines = 10000, now = () => Date.now(), onLine } = {}) {
  const lines = [];
  let dropped = 0,
    pending = "";
  const decoder = new StringDecoder("utf8");
  const keep = (raw) => {
    const line = raw.replace(/\r/g, "").replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
    if (!line.includes("RNR_") && !isRokuDiagnosticError(line)) return;
    const entry = { t: now(), text: redactConsoleLine(line) };
    lines.push(entry);
    onLine?.(entry);
    if (lines.length > maxLines) {
      lines.shift();
      dropped++;
    }
  };
  return {
    write(chunk) {
      const parts = (pending + decoder.write(chunk)).split("\n");
      pending = parts.pop() ?? "";
      for (const part of parts) keep(part);
    },
    end() {
      if (pending) keep(pending);
      pending = "";
    },
    lines,
    get dropped() {
      return dropped;
    },
  };
}

/**
 * Connect to the BrightScript console. `snapshot().lines` are the kept texts
 * (as captureRokuDiagnostics returns them) and `snapshot().timed` the same lines
 * with `t`, host milliseconds since the epoch.
 */
export function captureTimedConsole(host, { port = 8085, maxLines = 10000, now } = {}) {
  const keeper = createLineKeeper({ maxLines, now });
  let available = false,
    status = "connecting",
    settle;
  const ready = new Promise((resolve) => {
    settle = resolve;
  });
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
    keeper.end();
    if (status === "connected" || status === "connecting") status = "closed";
    settle(false);
  });
  socket.on("data", (data) => keeper.write(data));
  return {
    ready,
    clear() {
      keeper.lines.length = 0;
    },
    snapshot() {
      return {
        available,
        status,
        droppedLines: keeper.dropped,
        lines: keeper.lines.map((entry) => entry.text),
        timed: keeper.lines.map((entry) => ({ ...entry })),
      };
    },
    close() {
      socket.destroy();
    },
  };
}
