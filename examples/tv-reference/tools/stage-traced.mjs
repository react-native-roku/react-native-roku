import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const source = resolve(import.meta.dirname, "..");
const local = resolve(source, "../..", ".local");
const destination = process.argv[2] && resolve(process.argv[2]);
if (
  !destination ||
  dirname(destination) !== local ||
  !/^tv-reference-traced-[a-z0-9-]+$/.test(destination.slice(local.length + 1))
)
  throw Error("Pass a fresh .local/tv-reference-traced-NAME staging path");
mkdirSync(destination);
for (const name of ["src", "journeys.json", "tsconfig.json", "tsconfig.react.json"])
  cpSync(join(source, name), join(destination, name), { recursive: true });
const config = JSON.parse(readFileSync(join(source, "roku.config.json"), "utf8"));
config.entry = "src/TracedEntry.tsx";
writeFileSync(join(destination, "roku.config.json"), JSON.stringify(config, null, 2) + "\n");
console.log(destination);
