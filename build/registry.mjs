import { existsSync, readFileSync } from "node:fs";
const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
// Only the checkout's explicit regression suite can load historical fixtures.
export const fixtureMode =
  process.env.RNR_LEGACY_FIXTURES === "1" &&
  existsSync(new URL("../legacy/registry.json", import.meta.url));
export const registry = read(
  fixtureMode ? "../legacy/registry.json" : "../compatibility/registry.json",
);
export const fixtureExports = fixtureMode ? read("../legacy/exports.json") : {};
