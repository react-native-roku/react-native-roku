// The status ledger: how react-native-roku handles each item of one React
// Native minor's public surface (see rnSurface.mjs).
//
// Every export, and every prop and member of every export, has an entry with a
// status:
//   supported     implemented and covered by the named tests
//   partial       implemented with the listed limitations
//   no-op         accepted and ignored on purpose (the limitation says why)
//   unsupported   fails with the named error code, only where a made-up answer
//                 would make the app act wrongly (docs/failure-policy.md)
//   unclassified  not reviewed yet
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { compare, sortedObject } from "./rnSurface.mjs";
import { MEMBER_FIELDS } from "./rnShared.mjs";

export const LEDGER_SCHEMA = "react-native-roku-rn-status/v1";
export const STATUSES = ["supported", "partial", "no-op", "unsupported", "unclassified"];
export { MEMBER_FIELDS };
const ERROR_CODE = /^C\d{2}_[A-Z0-9_]+$/;

const REGISTRY_PROP_NOTE =
  "Declared by the adapter's types and listed in compatibility/registry.json. Its behavior has not been reviewed on its own; the export's limitations apply.";
const REGISTRY_EXPORT_NOTE =
  "No export-specific limitation is recorded; the module limitation in compatibility/registry.json applies.";

/** Test files that cover several exports and do not carry an export's name. */
export const TEST_ALIASES = {
  "src/react-native/environment.test.ts": [
    "Platform",
    "Dimensions",
    "PixelRatio",
    "BackHandler",
    "useWindowDimensions",
  ],
  "src/react-native/platformFacts.test.ts": ["Platform", "Appearance", "useColorScheme"],
  "src/react-native/systemModules.test.ts": [
    "I18nManager",
    "LogBox",
    "Vibration",
    "TVEventControl",
    "TVMenuControl",
  ],
  "src/react-native/processColor.test.ts": ["processColor", "PlatformColor"],
  "src/animation/legacyAnimated.test.ts": ["Animated"],
  "src/animation/legacyAnimated.physics.test.ts": ["Animated"],
  "src/animation/legacyAnimated.composition.test.ts": ["Animated"],
  "src/animation/interpolation.test.ts": ["Animated"],
  "src/animation/easing.test.ts": ["Easing"],
  "src/react-native/touchables.test.ts": [
    "TouchableOpacity",
    "TouchableHighlight",
    "TouchableWithoutFeedback",
  ],
  "src/react-native/pressablePurity.test.ts": ["Pressable"],
  "src/react-native/focusEvents.test.ts": ["View", "Pressable"],
  "src/react-native/tvFocusGuide.test.ts": ["TVFocusGuideView"],
};

const TEST_DIRECTORIES = ["src/react-native", "src/animation"];

/** Test files that exist, by directory, as repository-relative paths. */
function testFiles(root) {
  const files = [];
  for (const directory of TEST_DIRECTORIES) {
    const path = resolve(root, directory);
    if (!existsSync(path)) continue;
    for (const name of readdirSync(path))
      if (name.endsWith(".test.ts")) files.push(`${directory}/${name}`);
  }
  return files.sort(compare);
}

/**
 * Map each export name to the test files that are named for it: the file name
 * starts with the export name and continues at a camelCase or dot boundary
 * (`flatListBatching.test.ts` covers FlatList). A file goes to the longest
 * matching name, so `textInput.test.ts` is TextInput's, not Text's.
 */
export function testsByExport(root, names) {
  const result = Object.fromEntries(names.map((name) => [name, new Set()]));
  const ordered = [...names].sort((a, b) => b.length - a.length);
  for (const file of testFiles(root)) {
    const base = file.slice(file.lastIndexOf("/") + 1, -".test.ts".length);
    for (const name of ordered) {
      if (!base.toLowerCase().startsWith(name.toLowerCase())) continue;
      const next = base.slice(name.length)[0];
      if (next === undefined || next === "." || (next >= "A" && next <= "Z")) {
        result[name].add(file);
        break;
      }
    }
  }
  for (const [file, aliased] of Object.entries(TEST_ALIASES))
    if (existsSync(resolve(root, file))) for (const name of aliased) result[name]?.add(file);
  return Object.fromEntries(
    Object.entries(result).map(([name, files]) => [name, [...files].sort(compare)]),
  );
}

const blank = () => ({ status: "unclassified", tests: [] });

/** The error code named in a limitation, e.g. C05_PLATFORM_COLOR. */
const errorCodeIn = (text) => /\bC\d{2}_[A-Z0-9_]+/.exec(text ?? "")?.[0];

/**
 * Build a ledger for `surface`. Entries come from, in order: the previous
 * ledger (an adopted RN minor carries forward what is still the same item),
 * then the reviewed registry (`registryModule`), then `unclassified`.
 */
export function seedLedger({ surface, registryModule, previous, root }) {
  const registryExports = registryModule?.exports ?? {};
  const covering = testsByExport(root, Object.keys(registryExports));
  const exports = [];
  for (const [name, item] of Object.entries(surface.exports)) {
    const old = previous?.exports?.[name];
    const reviewed = registryExports[name];
    let entry;
    if (old) {
      const { props: _p, members: _m, instanceMembers: _i, ...rest } = old;
      entry = structuredClone(rest);
    } else if (reviewed) {
      const limitation = reviewed.limitations ?? REGISTRY_EXPORT_NOTE;
      entry = { status: reviewed.status, tests: covering[name] ?? [] };
      if (reviewed.status === "unsupported") {
        const error = errorCodeIn(reviewed.limitations);
        if (error) {
          entry.error = error;
          // The registry's sentence says what happens and what to use instead.
          entry.alternative = reviewed.limitations;
        } else
          entry = { ...blank(), seedNote: "Registry says unsupported but names no error code." };
      }
      if (reviewed.status === "partial") entry.limitations = [limitation];
      if (reviewed.deviceJourneys?.length) entry.deviceJourneys = reviewed.deviceJourneys;
      if (entry.status !== "unclassified") entry.seed = "registry";
    } else entry = blank();
    for (const field of MEMBER_FIELDS) {
      const names = Object.keys(item[field] ?? {});
      if (!names.length) continue;
      const children = [];
      for (const child of names) {
        const before = old && previous.exports[name][field]?.[child];
        if (before) {
          children.push([child, structuredClone(before)]);
          continue;
        }
        const declared =
          reviewed &&
          (field === "props"
            ? reviewed.props?.includes(child)
            : // The registry lists an adapter's own members without saying which
              // side they are on; a static member wins.
              field === "members"
              ? reviewed.members?.includes(child)
              : reviewed.members?.includes(child) && !item.members?.[child]);
        children.push([
          child,
          declared && entry.status !== "unsupported"
            ? { status: "partial", tests: [], limitations: [REGISTRY_PROP_NOTE], seed: "registry" }
            : blank(),
        ]);
      }
      entry[field] = sortedObject(children);
    }
    exports.push([name, entry]);
  }
  return {
    schema: LEDGER_SCHEMA,
    header: {
      about:
        "How react-native-roku handles each item of React Native's public surface for this minor. Edit the entries; `pnpm check:rn-surface` checks them against surface.json (no missing or unknown item, tests exist, unsupported items name an error code). `pnpm compat:ledger` adds new items as unclassified and drops removed ones.",
      minor: surface.header.minor,
      reactNative: surface.header.reactNative.version,
      reactNativeTvos: surface.header.reactNativeTvos?.version ?? null,
      statuses: {
        supported: "implemented and covered by the named tests",
        partial: "implemented with the listed limitations",
        "no-op":
          "accepted and ignored on purpose, with one development warning where it is an API from another platform; the limitation says why",
        unsupported:
          "fails with the named error code, only where a made-up answer would make the app act wrongly (docs/failure-policy.md)",
        unclassified: "not reviewed yet",
      },
      seeding:
        "Entries marked seed: registry come from compatibility/registry.json (module react-native); nothing is marked supported without a reviewed record.",
    },
    exports: sortedObject(exports),
  };
}

export function ledgerItems(ledger) {
  const items = [];
  for (const [name, entry] of Object.entries(ledger.exports)) {
    items.push({ id: name, level: "export", entry });
    for (const field of MEMBER_FIELDS)
      for (const [child, value] of Object.entries(entry[field] ?? {}))
        items.push({
          id: `${name}.${field}.${child}`,
          level: field === "props" ? "props" : "members",
          entry: value,
        });
  }
  return items;
}

/** Counts by status for exports, props and members (static and instance). */
export function countLedger(ledger) {
  const counts = Object.fromEntries(
    ["exports", "props", "members"].map((level) => [
      level,
      { total: 0, ...Object.fromEntries(STATUSES.map((status) => [status, 0])) },
    ]),
  );
  for (const { level, entry } of ledgerItems(ledger)) {
    const bucket = counts[level === "export" ? "exports" : level];
    bucket.total++;
    bucket[entry.status] = (bucket[entry.status] ?? 0) + 1;
  }
  return counts;
}

function sourceFiles(directory, found = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) sourceFiles(path, found);
    else if (/\.(?:ts|tsx|mjs)$/.test(entry.name) && !/\.test\.|\.d\.ts$/.test(entry.name))
      found.push(path);
  }
  return found;
}

/** Error codes that source files raise, found as quoted literals. */
export function knownErrorCodes(root) {
  const codes = new Set();
  for (const file of sourceFiles(resolve(root, "src")))
    for (const match of readFileSync(file, "utf8").matchAll(/["'`](C\d{2}_[A-Z0-9_]+)["'`]/g))
      codes.add(match[1]);
  return codes;
}

/**
 * Check a ledger against its surface. Returns `{ problems, counts }`; the
 * ledger is valid when `problems` is empty. `requireExports` rejects an
 * unclassified export (the gate); `strict` rejects every unclassified item,
 * props and members included. `registry` (optional) adds agreement checks with the reviewed module.
 */
export function checkLedger({
  surface,
  ledger,
  root,
  errorCodes,
  registryModule,
  strict = false,
  requireExports = false,
  requiredPropComponents = [],
}) {
  const problems = [];
  const expected = new Set();
  for (const [name, item] of Object.entries(surface.exports)) {
    expected.add(name);
    for (const field of MEMBER_FIELDS)
      for (const child of Object.keys(item[field] ?? {})) expected.add(`${name}.${field}.${child}`);
  }
  const seen = new Set();
  const reviewedDeviceJourneys = registryModule?.deviceJourneys;
  for (const { id, entry, level } of ledgerItems(ledger)) {
    seen.add(id);
    if (!expected.has(id)) {
      problems.push(`Unknown item ${id}: the surface has no such export, prop or member`);
      continue;
    }
    if (!STATUSES.includes(entry.status)) {
      problems.push(`${id}: status must be one of ${STATUSES.join(", ")}`);
      continue;
    }
    for (const path of entry.tests ?? [])
      if (!existsSync(resolve(root, path))) problems.push(`${id}: test ${path} does not exist`);
    if (!Array.isArray(entry.tests)) problems.push(`${id}: tests must be an array`);
    if (["partial", "no-op"].includes(entry.status) && !entry.limitations?.length)
      problems.push(`${id}: ${entry.status} needs limitations`);
    if (entry.status === "supported" && !entry.tests?.length)
      problems.push(`${id}: supported needs at least one test`);
    if (entry.status === "unsupported") {
      if (!ERROR_CODE.test(entry.error ?? ""))
        problems.push(`${id}: unsupported needs an error code like C05_PLATFORM_COLOR`);
      else if (errorCodes && !errorCodes.has(entry.error))
        problems.push(`${id}: error code ${entry.error} is not raised anywhere in src`);
      if (level === "export" && !entry.alternative)
        problems.push(`${id}: an unsupported export needs an alternative (what to use on Roku)`);
    } else if (entry.error) problems.push(`${id}: only unsupported items carry an error code`);
    for (const journey of entry.deviceJourneys ?? [])
      if (reviewedDeviceJourneys && !reviewedDeviceJourneys[journey])
        problems.push(`${id}: unknown device journey ${journey}`);
    if (
      (strict ||
        (requireExports && level === "export") ||
        (level === "props" && requiredPropComponents.includes(id.split(".")[0]))) &&
      entry.status === "unclassified"
    )
      problems.push(`${id}: unclassified`);
  }
  for (const id of expected)
    if (!seen.has(id))
      problems.push(`Missing item ${id}: add it to the ledger (pnpm compat:ledger)`);
  // The reviewed registry and the ledger must not contradict each other.
  for (const [name, reviewed] of Object.entries(registryModule?.exports ?? {})) {
    const entry = ledger.exports[name];
    if (!entry) continue;
    if (reviewed.status === "unsupported" && entry.status !== "unsupported")
      problems.push(`${name}: registry says unsupported but the ledger says ${entry.status}`);
    if (reviewed.status !== "unsupported" && ["unsupported", "unclassified"].includes(entry.status))
      problems.push(
        `${name}: registry says ${reviewed.status} but the ledger says ${entry.status}`,
      );
  }
  return { problems: problems.sort(compare), counts: countLedger(ledger) };
}
