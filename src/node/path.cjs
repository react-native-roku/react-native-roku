"use strict";
/** Node's `path` (the POSIX flavour) for libraries that reach it. */
function normalizeParts(path, absolute) {
  const out = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (out.length && out[out.length - 1] !== "..") out.pop();
      else if (!absolute) out.push("..");
    } else out.push(part);
  }
  return out;
}
const path = {
  sep: "/",
  delimiter: ":",
  isAbsolute: (value) => value.startsWith("/"),
  normalize(value) {
    if (!value) return ".";
    const absolute = value.startsWith("/");
    const text = normalizeParts(value, absolute).join("/");
    const trailing = value.endsWith("/") && text ? "/" : "";
    return (absolute ? "/" : "") + (text || (absolute ? "" : ".")) + trailing;
  },
  join: (...parts) => path.normalize(parts.filter(Boolean).join("/") || "."),
  resolve(...parts) {
    let resolved = "";
    for (let i = parts.length - 1; i >= 0 && !resolved.startsWith("/"); i--)
      if (parts[i]) resolved = parts[i] + (resolved ? "/" + resolved : "");
    if (!resolved.startsWith("/")) resolved = "/" + resolved;
    return "/" + normalizeParts(resolved, true).join("/");
  },
  dirname(value) {
    const trimmed = value.replace(/\/+$/, "");
    const index = trimmed.lastIndexOf("/");
    if (index < 0) return value.startsWith("/") ? "/" : ".";
    return index === 0 ? "/" : trimmed.slice(0, index);
  },
  basename(value, suffix) {
    const base = value.replace(/\/+$/, "").split("/").pop() ?? "";
    return suffix && base.endsWith(suffix) && base !== suffix
      ? base.slice(0, -suffix.length)
      : base;
  },
  extname(value) {
    const base = path.basename(value);
    const index = base.lastIndexOf(".");
    return index <= 0 ? "" : base.slice(index);
  },
  relative(from, to) {
    const a = normalizeParts(path.resolve(from), true),
      b = normalizeParts(path.resolve(to), true);
    let shared = 0;
    while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++;
    return [...a.slice(shared).map(() => ".."), ...b.slice(shared)].join("/");
  },
  parse(value) {
    const base = path.basename(value),
      ext = path.extname(value);
    return {
      root: value.startsWith("/") ? "/" : "",
      dir: value.includes("/") ? path.dirname(value) : "",
      base,
      ext,
      name: ext ? base.slice(0, -ext.length) : base,
    };
  },
  format(parts) {
    const root = parts.root ?? "";
    const directory = parts.dir || root;
    const base = parts.base ?? (parts.name ?? "") + (parts.ext ?? "");
    return directory && directory !== root ? directory + "/" + base : directory + base;
  },
};
path.posix = path;
module.exports = path;
