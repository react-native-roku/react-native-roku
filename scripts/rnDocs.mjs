// The generated parts of the compatibility documentation:
//
//   README.md                   the status line under the title and the
//                               "What works on a Roku" block, between markers
//   docs/compatibility-matrix.md  one section per React Native export and per
//                               adapted library
//
// Both come from the status ledger (compatibility/react-native/<minor>/status.json),
// the registry (compatibility/registry.json) and the device records. Nothing
// here is a claim of its own: a number is a count and a status is copied.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { countLedger, STATUSES } from "./rnLedger.mjs";
import { compare, readSurface } from "./rnSurface.mjs";

export const STATUS_MARKERS = [
  "<!-- compatibility:status:start -->",
  "<!-- compatibility:status:end -->",
];
export const BLOCK_MARKERS = ["<!-- compatibility:start -->", "<!-- compatibility:end -->"];
const REPOSITORY = "https://github.com/react-native-roku/react-native-roku/blob/HEAD/";
/** Marketing names of the models the device records name. */
const MODELS = { "4850X": "Roku Ultra" };
/** The pinned open-source apps on real devices. Update it with each release's app run. */
const APPS = {
  release: "0.88.1",
  passed: 14,
  total: 14,
  devices: "a Roku Ultra and a Roku Streaming Stick",
  os: "16",
};
const WIDTH = 20;

/** Everything the documents are built from, read from `root`. */
export function loadDocsData(root, { minor } = {}) {
  const read = (path) => JSON.parse(readFileSync(resolve(root, path), "utf8"));
  const { name, publishConfig } = read("package.json");
  const registry = read("compatibility/registry.json");
  const core = registry.modules["react-native"];
  const version = core.reactNativeVersion ?? core.version;
  const line = minor ?? /^(\d+\.\d+)\./.exec(version)[1];
  const records = new Map();
  for (const module of Object.values(registry.modules))
    if (module.device?.record && !records.has(module.device.record))
      records.set(module.device.record, read(module.device.record));
  let surface;
  try {
    surface = readSurface(root, line);
  } catch {
    surface = null;
  }
  return {
    registry,
    ledger: read(`compatibility/react-native/${line}/status.json`),
    surface,
    records,
    apps: APPS,
    minor: line,
    packageSpec: publishConfig.tag === "latest" ? name : `${name}@${publishConfig.tag}`,
  };
}

/** "3 supported, 6 partial": the statuses that have APIs, in reading order. */
const apiCounts = (counts) =>
  ["supported", "partial", "no-op", "unsupported", "unclassified"]
    .filter((status) => counts[status])
    .map((status) => `${counts[status]} ${status}`)
    .join(", ");

const bar = (count, total) => {
  const filled = count === 0 ? 0 : Math.max(1, Math.round((count / total) * WIDTH));
  return "█".repeat(filled) + "░".repeat(WIDTH - filled);
};
const pad = (value, width) => String(value).padStart(width);
const link = (text, target) => `[${text}](${target})`;
const test = (path) => link(path.split("/").at(-1), REPOSITORY + path);
const list = (names) => names.map((name) => `\`${name}\``).join(", ");

/**
 * One readable word for a set of API statuses: "works" when every API is
 * supported, "works, with limits" when they are supported, partial or no-op,
 * "partly unavailable" when some APIs are unsupported and others are not, and
 * "unavailable" when all are.
 */
export function overallStatus(counts) {
  const unsupported = counts.unsupported ?? 0,
    rest = Object.entries(counts).reduce(
      (sum, [status, count]) => sum + (status === "unsupported" ? 0 : count),
      0,
    );
  if (unsupported && !rest) return "unavailable";
  if (unsupported) return "partly unavailable";
  return rest && rest === (counts.supported ?? 0) ? "works" : "works, with limits";
}

/** The library modules (everything in the registry except react-native itself). */
function libraries(data) {
  return Object.entries(data.registry.modules)
    .filter(([name]) => name !== "react-native")
    .map(([name, module]) => {
      const counts = { supported: 0, partial: 0, "no-op": 0, unsupported: 0, unclassified: 0 };
      for (const api of Object.values(module.exports))
        counts[Object.hasOwn(counts, api.status) ? api.status : "unclassified"]++;
      const status = overallStatus(counts);
      const record = module.device?.record;
      return { name, module, counts, status, record, release: module.device?.release };
    })
    .sort((a, b) => compare(a.name, b.name));
}

function device(data) {
  const records = [...data.records.values()].sort((a, b) => compare(b.version, a.version));
  const record = records[0];
  if (!record) return null;
  const [path] = [...data.records.entries()].find(([, value]) => value === record);
  const model = record.device.model;
  return {
    path,
    release: record.version,
    name: `${MODELS[model] ?? "Roku"} ${model}`.trim(),
    short: MODELS[model] ?? "Roku",
    firmware: record.device.firmware,
    os: record.device.firmware.split(".")[0],
  };
}

function summary(data) {
  const counts = countLedger(data.ledger);
  const libs = libraries(data);
  const verified = libs.filter((lib) => lib.record).length;
  // The core row: the status of React Native's exports from the ledger.
  const core = {
    counts: counts.exports,
    status: overallStatus(counts.exports),
    journeys: !data.registry.modules["react-native"]?.device?.record,
  };
  return { counts, libs, verified, core, device: device(data) };
}

/** The sentences under the title. */
export function renderStatusLine(data) {
  const { counts, libs, verified, device: roku } = summary(data);
  const { exports } = counts;
  const react = data.ledger.header.reactNative.split(".").slice(0, 2).join(".");
  if (!libs.length)
    return `Runs React Native ${react} apps on Roku. Third-party packages supply their own Roku integrations.`;
  const working = libs.filter((lib) => lib.status.startsWith("works")).length;
  const partlyAvailable = libs.filter((lib) => lib.status === "partly unavailable").length;
  const unavailable = libs.filter((lib) => lib.status === "unavailable").length;
  const { passed, total, devices } = data.apps;
  const apps = REPOSITORY + "compatibility/north-star/README.md";
  const appPasses =
    passed === total
      ? `All ${total} of our ${link("open-source test apps", apps)}`
      : `${passed} of our ${link(`${total} open-source test apps`, apps)}`;
  return (
    `Runs React Native ${react} apps on Roku. Release ${data.apps.release} results. ${appPasses} passed on ${devices}. ` +
    `${exports.supported + exports.partial} of ${exports.total} core React Native APIs work, most with limits; ` +
    `${exports["no-op"]} are accepted and do nothing, and ${exports.unsupported} throw a clear error` +
    `${exports.unclassified ? ` (${exports.unclassified} not reviewed yet)` : ""}. ` +
    `All ${libs.length} covered libraries import and build. ${working} ${working === 1 ? "works" : "work"}, most with limits; ` +
    `${partlyAvailable} ${partlyAvailable === 1 ? "works" : "work"} except for APIs that throw a clear error when used; ` +
    `${unavailable} ${unavailable === 1 ? "is" : "are"} unavailable. ` +
    `${verified} of the ${libs.length} have been checked on a ` +
    `${roku ? roku.short : "Roku"}, the others only in host tests. ${link("See what works", "#what-works-on-a-roku")}.`
  );
}

/** The "What works on a Roku" section (without its markers). */
export function renderReadmeBlock(data) {
  const { counts, libs, verified, core, device: roku } = summary(data);
  const { exports, props, members } = counts;
  const rn = data.ledger.header;
  const lines = [
    "## What works on a Roku",
    "",
    `Generated from [\`compatibility/registry.json\`](compatibility/registry.json) and the ${rn.reactNative.split(".").slice(0, 2).join(".")} status ledger (\`compatibility/react-native/${data.minor}/status.json\`); \`pnpm compat:docs\` rewrites it.`,
    "",
    `- **React Native** ${rn.reactNative}${rn.reactNativeTvos ? `, with the TV additions of react-native-tvos ${rn.reactNativeTvos}` : ""}.`,
    roku
      ? `- **Verified on a Roku** means the library check ran on a ${roku.name} with Roku OS ${roku.firmware}, from release ${roku.release} (${link("device record", roku.path)}). The other libraries have host tests only.`
      : "- **Verified on a Roku**: no device record yet.",
    `- **Test apps (release ${data.apps.release})** ${data.apps.passed} of ${data.apps.total} open-source apps passed on ${data.apps.devices} with Roku OS ${data.apps.os}.`,
    "",
    `**Core React Native APIs: ${exports.total} exports**`,
    "",
    "```text",
    ...STATUSES.map((status) => {
      const note =
        status === "unsupported"
          ? "  throws a clear error when used"
          : status === "no-op"
            ? "  accepted and ignored"
            : status === "partial"
              ? "  works, with limits"
              : status === "supported"
                ? "  works, no known limits"
                : "";
      return `${status.padEnd(12)} ${bar(exports[status], exports.total)} ${pad(exports[status], 4)}${note}`;
    }),
    "```",
    "",
    `**Props: ${props.total - props.unclassified} of ${props.total} classified, ${props.unclassified} not yet**`,
    "",
    "```text",
    `classified   ${bar(props.total - props.unclassified, props.total)} ${pad(props.total - props.unclassified, 4)}  supported ${props.supported}, partial ${props.partial}, no-op ${props["no-op"]}, unsupported ${props.unsupported}`,
    `unclassified ${bar(props.unclassified, props.total)} ${pad(props.unclassified, 4)}  not reviewed yet; that is not the same as unsupported`,
    "```",
    "",
    `Members (the methods and values of APIs such as \`Platform\` or \`Animated\`): ${members.total - members.unclassified} of ${members.total} classified.`,
    "",
    !libs.length
      ? "Third-party libraries document support in their own packages."
      : `**Libraries: ${libs.length}** (${verified} verified on a Roku, ${libs.length - verified} pending). Status comes from the mix of a library's APIs: *works* when every API is supported, *works, with limits* when they are supported, partial or no-op, *partly unavailable* when some APIs throw.`,
    "",
    "| Library | Version | Status | APIs | On a Roku |",
    "| --- | --- | --- | --- | --- |",
    `| \`react-native\` (core) | ${rn.reactNative} | ${core.status} | ${apiCounts(core.counts)} | ${
      core.journeys
        ? `device journeys ran on earlier builds (${link("device evidence", "docs/compatibility.md#device-evidence")}); no module record for a release yet`
        : "verified"
    } |`,
    ...libs.map((lib) => {
      const onRoku = lib.record
        ? `verified, ${link(lib.release ?? "record", lib.record)}`
        : "pending (host tests only)";
      return `| \`${lib.name}\` | ${lib.module.version} | ${lib.status} | ${apiCounts(lib.counts)} | ${onRoku} |`;
    }),
    "",
    `Every API with its limits, what to use instead where it throws, its tests and its device evidence: the ${link("compatibility matrix", "docs/compatibility-matrix.md")}. To see how your own app fares, run \`npx ${data.packageSpec} audit\` in it (see ${link("will my app work?", "docs/getting-started.md#will-my-app-work")}).`,
  ];
  return lines.join("\n");
}

/** Replaces what lies between two markers; the markers must exist exactly once. */
export function replaceBetween(text, [start, end], body) {
  const from = text.indexOf(start),
    to = text.indexOf(end);
  if (from < 0 || to < from || text.indexOf(start, from + 1) >= 0)
    throw Error(`README.md needs exactly one ${start} ... ${end} pair`);
  return text.slice(0, from + start.length) + "\n" + body + "\n" + text.slice(to);
}

/** The README with both generated blocks rewritten. */
export function applyReadme(readme, data) {
  let result = replaceBetween(readme, STATUS_MARKERS, renderStatusLine(data));
  return replaceBetween(result, BLOCK_MARKERS, renderReadmeBlock(data));
}

// ---------------------------------------------------------------------------
// The matrix

const statusWords = {
  supported: "supported",
  partial: "partial: works with limits",
  "no-op": "no-op: accepted and ignored",
  unsupported: "unsupported: throws when used",
  unclassified: "not classified yet",
};

function propSummary(entry, surface, name, field) {
  const children = entry[field];
  if (!children) return [];
  const names = (status) =>
    Object.entries(children)
      .filter(([, value]) => value.status === status)
      .map(([child]) => child);
  const lines = [];
  const label = field === "props" ? "Props" : field === "members" ? "Members" : "Instance members";
  const works = [...names("supported"), ...names("partial")].sort(compare);
  if (works.length) lines.push(`- ${label} supported or partial (${works.length}): ${list(works)}`);
  for (const status of ["no-op", "unsupported"]) {
    const found = names(status).sort(compare);
    if (found.length) {
      const errors = new Set(found.map((child) => children[child].error).filter(Boolean));
      lines.push(
        `- ${label} ${status} (${found.length}): ${list(found.slice(0, 25))}${found.length > 25 ? `, and ${found.length - 25} more` : ""}${errors.size ? ` (${[...errors].join(", ")})` : ""}`,
      );
    }
  }
  const open = names("unclassified").sort(compare);
  if (open.length) {
    // Notable: leave out props that belong to another platform (@platform ios or android).
    const details = surface?.exports?.[name]?.[field] ?? {};
    const notable = open.filter((child) => !["ios", "android"].includes(details[child]?.platform));
    const shown = notable.slice(0, 20);
    lines.push(
      `- ${label} not classified yet (${open.length}): ${shown.length ? list(shown) : "none that apply to Roku"}${notable.length > shown.length ? `, and ${notable.length - shown.length} more` : ""}${open.length > notable.length ? `; ${open.length - notable.length} ${open.length - notable.length === 1 ? "is" : "are"} iOS or Android only` : ""}`,
    );
  }
  return lines;
}

export function renderMatrix(data) {
  const { counts, libs, device: roku } = summary(data);
  const lines = [
    "# Compatibility matrix",
    "",
    `Generated by \`pnpm compat:docs\` from the status ledger of React Native ${data.ledger.header.reactNative} (\`compatibility/react-native/${data.minor}/status.json\`), \`compatibility/registry.json\` and the device records. Do not edit it. The summary is in the ${link("README", "../README.md#what-works-on-a-roku")}; the support boundary is described in ${link("compatibility", "compatibility.md")}.`,
    "",
    "| Status | Meaning |",
    "| --- | --- |",
    "| supported | Implemented and covered by the tests named in its section |",
    "| partial | Works, with the limits written in its section |",
    "| no-op | Accepted and ignored on purpose; nothing happens |",
    "| unsupported | Importing works; using it throws an error that names the API, with the code shown and what to use instead |",
    "| not classified yet | Not reviewed; says nothing about whether it works |",
    "",
    "A library's status is read from the mix of its APIs: **works** when every API is supported, **works, with limits** when they are supported, partial or no-op, **partly unavailable** when some APIs are unsupported.",
    "",
    "A prop or member that is not listed is not classified. `npx react-native-roku audit` reports which of these an app uses.",
    "",
    `- ${link("React Native exports", "#react-native-exports")}: ${counts.exports.total} (${STATUSES.filter(
      (status) => counts.exports[status],
    )
      .map((status) => `${counts.exports[status]} ${status}`)
      .join(", ")})`,
    `- ${link("Libraries", "#libraries")}: ${libs.length}`,
    "",
    "## React Native exports",
    "",
    `Core status: **${summary(data).core.status}** (${apiCounts(summary(data).core.counts)}).`,
    "",
    `General limits of the React Native adapter: ${data.registry.modules["react-native"].limitations}`,
    "",
  ];
  for (const [name, entry] of Object.entries(data.ledger.exports).sort(([a], [b]) =>
    compare(a, b),
  )) {
    const item = data.surface?.exports?.[name];
    lines.push(`### \`${name}\``, "");
    lines.push(
      `- Status: **${statusWords[entry.status]}**${item ? ` (${item.kind}${item.tvos ? ", react-native-tvos only" : ""})` : ""}`,
    );
    if (entry.error) lines.push(`- Fails with \`${entry.error}\`.`);
    if (entry.alternative) lines.push(`- Use instead: ${entry.alternative}`);
    for (const limitation of entry.limitations ?? [])
      lines.push(
        `- ${
          limitation.startsWith("No export-specific limitation") ||
          limitation.startsWith("Declared by the adapter's types")
            ? "No limit specific to this API is recorded; the general limits above apply."
            : limitation
        }`,
      );
    if (entry.tests?.length)
      lines.push(
        `- Tests: ${entry.tests.slice(0, 6).map(test).join(", ")}${entry.tests.length > 6 ? `, and ${entry.tests.length - 6} more` : ""}`,
      );
    if (entry.deviceJourneys?.length)
      lines.push(
        `- Device journeys: ${entry.deviceJourneys.map((id) => `\`${id}\``).join(", ")} (${link("device evidence", "compatibility.md#device-evidence")})`,
      );
    for (const field of ["props", "members", "instanceMembers"])
      lines.push(...propSummary(entry, data.surface, name, field));
    lines.push("");
  }
  lines.push("## Libraries", "");
  for (const lib of libs) {
    const { module } = lib;
    lines.push(`### \`${lib.name}\` ${module.version}`, "");
    lines.push(`- Status: **${lib.status}** (${apiCounts(lib.counts)})`);
    lines.push(
      lib.record
        ? `- On a Roku: verified${roku ? ` on a ${roku.name}, Roku OS ${roku.firmware}` : ""}, release ${lib.release}, ${link("device record", "../" + lib.record)}`
        : "- On a Roku: pending; host tests only.",
    );
    if (module.limitations) lines.push(`- ${module.limitations}`);
    const tests = [
      ...new Set(module.contracts.flatMap((id) => data.registry.contracts[id]?.tests ?? [])),
    ].filter((path) => path.startsWith("src/") || path.startsWith("build/"));
    if (tests.length)
      lines.push(
        `- Tests: ${tests.slice(0, 6).map(test).join(", ")}${tests.length > 6 ? `, and ${tests.length - 6} more` : ""}`,
      );
    const apis = Object.entries(module.exports).sort(([a], [b]) => compare(a, b));
    const named = (status) => apis.filter(([, api]) => api.status === status);
    for (const [status, label] of [
      ["supported", "Supported"],
      ["partial", "Partial"],
      ["no-op", "No-op"],
    ]) {
      const found = named(status);
      const plain = found.filter(([, api]) => !api.limitations);
      if (found.length)
        lines.push(`- ${label} APIs (${found.length}): ${list(found.map(([name]) => name))}`);
      for (const [name, api] of found.filter(
        ([, api]) => api.limitations && plain.length !== found.length,
      ))
        lines.push(`  - \`${name}\`: ${api.limitations}`);
    }
    const unsupported = named("unsupported");
    if (unsupported.length) {
      lines.push(
        `- Unsupported APIs (${unsupported.length}): ${list(unsupported.map(([name]) => name).slice(0, 60))}${unsupported.length > 60 ? `, and ${unsupported.length - 60} more` : ""}. Using one throws an error that says what to use on Roku.`,
      );
      for (const [name, api] of unsupported.filter(([, api]) => api.limitations).slice(0, 12))
        lines.push(`  - \`${name}\`: ${api.limitations}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
