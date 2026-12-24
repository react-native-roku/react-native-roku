// Usage: pnpm check:rn-surface [--strict]
//
// Checks each status ledger (compatibility/react-native/<minor>/status.json)
// against its generated surface.json: no missing or unknown item, every named
// test exists, every unsupported item names an error code that src raises.
// An unclassified export fails the check: every export of React Native's
// surface has a status. The six reviewed 0.86 core components also require
// a classification for every prop. Other items print counts by status. `--strict` also fails on any unclassified prop or
// member; that becomes the gate once the ledger is complete, component by
// component.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { packageRoot } from "../build/index.mjs";
import { compatibility } from "../build/compatibility.mjs";
import { privateImportAdapters } from "../build/privateImports.mjs";
import { checkLedger, knownErrorCodes } from "./rnLedger.mjs";
import { minorOf, statusPath, surfacePath } from "./rnSurface.mjs";

const strict = process.argv.includes("--strict");
const base = resolve(packageRoot, "compatibility/react-native");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const registryModule = compatibility.modules["react-native"];
const supportedMinor = minorOf(registryModule.reactNativeVersion);
const errorCodes = knownErrorCodes(packageRoot);
const problems = [];
const report = [];
const minors = existsSync(base)
  ? readdirSync(base, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^\d+\.\d+$/.test(entry.name))
      .map((entry) => entry.name)
      .sort()
  : [];
// The registry pins one React Native version; its minor needs a ledger.
if (!minors.includes(supportedMinor) || !existsSync(statusPath(packageRoot, supportedMinor)))
  problems.push(
    `compatibility/registry.json pins react-native ${registryModule.reactNativeVersion} but compatibility/react-native/${supportedMinor}/status.json is missing`,
  );
for (const minor of minors) {
  if (!existsSync(surfacePath(packageRoot, minor))) {
    problems.push(`${minor}: surface.json is missing`);
    continue;
  }
  // A surface without a ledger is an input for compat:diff, not a supported line.
  if (!existsSync(statusPath(packageRoot, minor))) continue;
  const surface = read(surfacePath(packageRoot, minor));
  const ledger = read(statusPath(packageRoot, minor));
  if (minor === supportedMinor) {
    for (const host of ["native", "tvos"]) {
      const inventory = surface.privateImports?.[host] ?? {};
      if (
        JSON.stringify(Object.keys(inventory).sort()) !==
        JSON.stringify(Object.keys(privateImportAdapters).sort())
      )
        problems.push(
          `${minor}: regenerate the ${host} private import inventory with pnpm compat:surface`,
        );
      for (const [name, item] of Object.entries(inventory)) {
        if (item !== null && (!item.file || !/^[0-9a-f]{64}$/.test(item.sha256)))
          problems.push(`${minor}: invalid ${host} private import record for ${name}`);
      }
    }
    if (registryModule.version !== registryModule.reactNativeTvosVersion)
      problems.push(
        `${minor}: the registry package version must match the installed react-native-tvos alias`,
      );
    if (registryModule.reactNativeVersion !== surface.header.reactNative.version)
      problems.push(
        `${minor}: the registry React Native version must match the reviewed upstream surface`,
      );
    if (registryModule.reactNativeTvosVersion !== surface.header.reactNativeTvos?.version)
      problems.push(
        `${minor}: the registry react-native-tvos version must match the reviewed TV additions`,
      );
  }
  if (surface.header.minor !== minor)
    problems.push(`${minor}: surface.json is for ${surface.header.minor}`);
  if (
    ledger.header?.minor !== minor ||
    ledger.header?.reactNative !== surface.header.reactNative.version
  )
    problems.push(
      `${minor}: status.json was written for another surface; run pnpm compat:ledger ${minor}`,
    );
  const result = checkLedger({
    surface,
    ledger,
    root: packageRoot,
    errorCodes,
    registryModule:
      minor === supportedMinor
        ? { ...registryModule, deviceJourneys: compatibility.deviceJourneys }
        : undefined,
    strict,
    requireExports: true,
    requiredPropComponents:
      minor === "0.86" ? ["View", "Text", "Image", "Pressable", "ScrollView", "FlatList"] : [],
  });
  for (const problem of result.problems) problems.push(`${minor}: ${problem}`);
  report.push({ minor, reactNative: surface.header.reactNative.version, counts: result.counts });
}
const shown = problems.slice(0, 40);
if (problems.length) {
  console.error(
    shown.join("\n") +
      (problems.length > shown.length ? `\n… and ${problems.length - shown.length} more` : ""),
  );
  console.error(
    JSON.stringify({
      status: "failed",
      mode: strict ? "strict" : "exports-gated",
      problems: problems.length,
    }),
  );
  process.exit(1);
}
console.log(
  JSON.stringify({ status: "passed", mode: strict ? "strict" : "exports-gated", ledgers: report }),
);
