"use strict";
/** Node's `url` for libraries that reach it, over the URL classes the app already has. */
const path = require("./path.cjs");
const parse = (value) => {
  const url = new URL(value, "http://placeholder.invalid");
  const relative = !/^[a-z][a-z0-9+.-]*:/i.test(value);
  const query = url.search.slice(1);
  return {
    protocol: relative ? null : url.protocol,
    auth: url.username ? url.username + (url.password ? ":" + url.password : "") : null,
    host: relative ? null : url.host,
    hostname: relative ? null : url.hostname,
    port: relative || !url.port ? null : url.port,
    pathname: url.pathname,
    search: url.search || null,
    query,
    hash: url.hash || null,
    path: url.pathname + url.search,
    href: relative ? value : url.href,
  };
};
module.exports = {
  URL: globalThis.URL,
  URLSearchParams: globalThis.URLSearchParams,
  parse,
  resolve: (from, to) => new URL(to, new URL(from, "http://placeholder.invalid")).href,
  format: (value) =>
    typeof value === "string"
      ? value
      : value instanceof URL
        ? value.href
        : (value.protocol ? value.protocol.replace(/:?$/, ":") + "//" : "") +
          (value.auth ? value.auth + "@" : "") +
          (value.host ?? (value.hostname ?? "") + (value.port ? ":" + value.port : "")) +
          (value.pathname ?? "") +
          (value.search ?? (value.query ? "?" + value.query : "")) +
          (value.hash ?? ""),
  fileURLToPath: (value) => decodeURIComponent(new URL(String(value)).pathname),
  pathToFileURL(value) {
    let absolute = path.resolve(value);
    if (value.endsWith("/") && !absolute.endsWith("/")) absolute += "/";
    const encoded = encodeURI(absolute).replaceAll("#", "%23").replaceAll("?", "%3F");
    return new URL("file://" + encoded);
  },
};
