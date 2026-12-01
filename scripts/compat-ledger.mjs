// Usage: pnpm compat:ledger <minor> [--from <minor>]
//
// Writes compatibility/react-native/<minor>/status.json from that minor's
// surface.json. An existing ledger is kept item by item: items that are still
// in the surface keep their entry, new items arrive as unclassified (or from
// the reviewed registry when the registry is pinned to this minor), removed
// items are dropped. `--from` carries entries over from another minor's ledger
// when adopting a new React Native minor.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { packageRoot } from "../build/index.mjs";
import { compatibility } from "../build/compatibility.mjs";
import { countLedger, seedLedger } from "./rnLedger.mjs";
import { formatJson, minorOf, readSurface, statusPath } from "./rnSurface.mjs";

const args = process.argv.slice(2);
const minor = args.find((arg, index) => !arg.startsWith("--") && args[index - 1] !== "--from");
if (!minor || !/^\d+\.\d+$/.test(minor))
  throw Error("Usage: compat:ledger <minor> [--from <minor>]");
const fromIndex = args.indexOf("--from");
const from = fromIndex < 0 ? null : args[fromIndex + 1];

const surface = readSurface(packageRoot, minor);
const readLedger = (name) =>
  existsSync(statusPath(packageRoot, name))
    ? JSON.parse(readFileSync(statusPath(packageRoot, name), "utf8"))
    : null;
const previous = readLedger(minor) ?? (from ? readLedger(from) : null);
if (from && !previous) throw Error(`No ledger for ${from}`);
const module = compatibility.modules["react-native"];
const registryModule = minorOf(module.reactNativeVersion) === minor ? module : undefined;
const ledger = seedLedger({ surface, registryModule, previous, root: packageRoot });
writeFileSync(statusPath(packageRoot, minor), await formatJson(ledger));
console.log(JSON.stringify({ minor, counts: countLedger(ledger) }));
