// Dependency-free static server for the video test media.
//
//   node serve.mjs [--port=8099] [--dir=../../.local/media-fixture] [--host=0.0.0.0]
//
// Serves GET/HEAD with HTTP Range support and logs one line per request:
//   ISO-time METHOD /path range=<header|-> status bytes[/expected]
// bytes is what was read for the client; /expected appears only when the client
// closed early (Roku often aborts range requests) or a read failed.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

export const mimeTypes = {
  ".vtt": "text/vtt; charset=utf-8",
  ".m3u8": "application/vnd.apple.mpegurl",
  ".ts": "video/mp2t",
  ".mp4": "video/mp4",
  ".m4s": "video/iso.segment",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".html": "text/html; charset=utf-8",
};

/** Parse a single-range `Range` header. Returns {start,end}, null (no/ignored range) or "invalid". */
export function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === "" && match[2] === "")) return null; // multi-range or junk: serve whole file
  let start, end;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (suffix === 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (start >= size || start > end) return "invalid";
  return { start, end };
}

export function createMediaServer(root, { log = (line) => console.log(line) } = {}) {
  const base = resolve(root);
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const range = request.headers.range;
    let status = 500,
      sent = 0,
      expected = 0;
    const record = () =>
      log(
        `${new Date().toISOString()} ${request.method} ${url.pathname} range=${range ?? "-"} ${status} ${sent}${sent === expected ? "" : `/${expected}`}`,
      );
    response.on("close", record);
    const end = (code, body = "", headers = {}) => {
      status = code;
      sent = expected = Buffer.byteLength(body);
      response.writeHead(code, {
        "Content-Length": sent,
        "Content-Type": "text/plain",
        ...headers,
      });
      response.end(request.method === "HEAD" ? undefined : body);
    };
    try {
      if (request.method !== "GET" && request.method !== "HEAD")
        return end(405, "Method not allowed\n", { Allow: "GET, HEAD" });
      let path;
      try {
        path = decodeURIComponent(url.pathname);
      } catch {
        return end(400, "Bad path\n");
      }
      const file = normalize(join(base, path));
      if (file !== base && !file.startsWith(base + sep)) return end(403, "Forbidden\n");
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) return end(404, "Not found\n");
      const headers = {
        "Content-Type": mimeTypes[extname(file).toLowerCase()] ?? "application/octet-stream",
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
      };
      const requested = parseRange(range, info.size);
      if (requested === "invalid")
        return end(416, "Range not satisfiable\n", { "Content-Range": `bytes */${info.size}` });
      const part = requested ?? { start: 0, end: info.size - 1 };
      status = requested ? 206 : 200;
      expected = info.size === 0 ? 0 : part.end - part.start + 1;
      response.writeHead(status, {
        ...headers,
        "Content-Length": expected,
        ...(requested ? { "Content-Range": `bytes ${part.start}-${part.end}/${info.size}` } : {}),
      });
      if (request.method === "HEAD" || expected === 0) {
        sent = expected;
        return response.end();
      }
      const stream = createReadStream(file, { start: part.start, end: part.end });
      stream.on("data", (chunk) => (sent += chunk.length));
      stream.on("error", () => response.destroy());
      response.on("close", () => stream.destroy());
      stream.pipe(response);
    } catch (error) {
      if (!response.headersSent) end(500, "Server error\n");
      else response.destroy(error);
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = dirname(fileURLToPath(import.meta.url));
  const { values } = parseArgs({
    options: {
      port: { type: "string", default: process.env.PORT ?? "8099" },
      host: { type: "string", default: "0.0.0.0" },
      dir: { type: "string", default: join(here, "../../.local/media-fixture") },
    },
  });
  const server = createMediaServer(values.dir);
  server.listen(Number(values.port), values.host, () =>
    console.log(`serving ${resolve(values.dir)} on http://${values.host}:${values.port}/`),
  );
}
