// Usage: pnpm line:report <from> <to> [--json] [--out <file>]
//
// <from> and <to> are React Native minors with a committed or generated surface
// (0.86), or paths to a surface.json, which is how two patches of one line are
// compared. Each side's ledger is read from beside its surface. Feature flag
// defaults are compared when compat:surface has both packages in its cache.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { manifestPath, readLine } from "./lineManifest.mjs";
import { buildIntake, FLAG_FILE, renderIntake } from "./rnIntake.mjs";

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const usage = "Use pnpm line:report <from> <to> [--json] [--out <file>], for example 0.86 0.88";

function side(root, name) {
  const surface = /^\d+\.\d+$/.test(name)
    ? resolve(root, "compatibility/react-native", name, "surface.json")
    : resolve(name);
  if (!existsSync(surface))
    throw Error(`No surface at ${surface}; run pnpm compat:surface <react-native version>`);
  const ledger = resolve(dirname(surface), "status.json");
  return { surface: json(surface), ledger: existsSync(ledger) ? json(ledger) : null };
}

/** The flag file of a downloaded react-native, or null. It is only read as text. */
function flagSource(root, surface) {
  const { version } = surface.header.reactNative;
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) return null;
  const file = resolve(
    root,
    ".local/rn-surface-cache",
    `react-native@${version}`,
    "package",
    FLAG_FILE,
  );
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

export function runIntake(args, root = resolve(import.meta.dirname, ".."), log = console) {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { json: { type: "boolean" }, out: { type: "string" } },
    });
    if (positionals.length !== 2) throw Error(usage);
    const [from, to] = positionals.map((name) => side(root, name));
    const [before, after] = [from, to].map(({ surface }) => flagSource(root, surface));
    const report = buildIntake({
      flags: before !== null && after !== null ? { before, after } : null,
      before: from.surface,
      after: to.surface,
      ledgers: { from: from.ledger, to: to.ledger },
      line: existsSync(resolve(root, manifestPath)) ? readLine(root) : null,
    });
    const text = values.json ? JSON.stringify(report, null, 2) + "\n" : renderIntake(report);
    if (values.out) writeFileSync(resolve(values.out), text);
    else log.log(text.trimEnd());
    return 0;
  } catch (error) {
    log.error(error.message);
    return 1;
  }
}

if (import.meta.main) process.exitCode = runIntake(process.argv.slice(2));
