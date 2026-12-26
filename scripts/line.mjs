import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkLine, setLine } from "./lineManifest.mjs";

const overrides = {
  tvos: "reactNativeTvos",
  react: "react",
  "react-types": "reactTypes",
  reconciler: "reactReconciler",
  scheduler: "scheduler",
  metro: "metro",
  tooling: "reactNativeTooling",
  expo: "expoSdk",
};

export function runLine(args, root = resolve(import.meta.dirname, ".."), log = console) {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: Object.fromEntries(Object.keys(overrides).map((key) => [key, { type: "string" }])),
    });
    const [command, version] = positionals;
    if (command === "check" && positionals.length === 1 && !Object.keys(values).length) {
      const issues = checkLine(root);
      if (issues.length) {
        log.error(issues.join("\n"));
        return 1;
      }
      log.log("Line matches config/line.json.");
    } else if (command === "set" && positionals.length === 2) {
      const pins = Object.fromEntries(
        Object.entries(values).map(([key, value]) => [overrides[key], value]),
      );
      const files = setLine(root, version, pins);
      log.log(files.length ? `Updated ${files.join(", ")}` : "No changes.");
    } else throw Error("Use pnpm line:check or pnpm line:set <react-native version>");
    return 0;
  } catch (error) {
    log.error(error.message);
    return 1;
  }
}

if (import.meta.main) process.exitCode = runLine(process.argv.slice(2));
