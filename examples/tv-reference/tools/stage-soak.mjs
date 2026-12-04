import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const source = resolve(import.meta.dirname, "..");
const local = resolve(source, "../..", ".local");
const destination = process.argv[2] && resolve(process.argv[2]);
if (
  !destination ||
  dirname(destination) !== local ||
  !/^tv-reference-soak-[a-z0-9-]+$/.test(destination.slice(local.length + 1))
)
  throw Error("Pass a fresh .local/tv-reference-soak-NAME staging path");
mkdirSync(destination);
cpSync(join(source, "src"), join(destination, "src"), { recursive: true });
cpSync(join(source, "journeys.json"), join(destination, "journeys.json"));
for (const name of ["tsconfig.json", "tsconfig.react.json"])
  cpSync(join(source, name), join(destination, name));
const config = JSON.parse(readFileSync(join(source, "roku.config.json"), "utf8"));
config.entry = "src/SoakEntry.tsx";
writeFileSync(join(destination, "roku.config.json"), JSON.stringify(config, null, 2) + "\n");
console.log(destination);
