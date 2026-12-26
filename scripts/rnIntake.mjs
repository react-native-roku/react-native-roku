// What a new React Native version asks of the renderer: one work list in which
// every item has one of the classes of docs/keeping-up-with-react-native.md and
// says what to do. It reads two surfaces and their ledgers, so it needs no
// network and no install.
import { changeText, diffSurfaces, ledgerEntry, QUIET } from "./rnDiff.mjs";
import { compare } from "./rnShared.mjs";
import { compareVersions } from "./upstreamWatch.mjs";

export const INTAKE_SCHEMA = "react-native-roku-rn-intake/v1";
/** In the order to work through them. */
export const CLASSES = [
  "Toolchain",
  "Removed upstream",
  "Runtime work",
  "New upstream",
  "Behavior",
  "Types only",
];
/** From this many missing TV items of one export, the export is the question. */
const BULK = 10;

// What Roku does with an item today decides what a change to it asks for.
const standing = (status) =>
  status === "supported" || status === "partial"
    ? "implemented"
    : status === "no-op" || status === "unsupported"
      ? "not implemented"
      : "not reviewed";

const ACTIONS = {
  "Removed upstream": {
    check:
      "The TV declarations changed their source. Look in the fork's source; if it still has this, keep Roku's behavior and note it, since compat:ledger drops the entry.",
    implemented:
      "The owner decides: applications may use it. Keep it as deprecated, or remove it with a changelog entry.",
    "not implemented": "Nothing worked on Roku. Remove the stub if there is one.",
    "not reviewed": "Check whether the adapter has it, then remove it.",
  },
  "Runtime work": {
    implemented: "Compare Roku's behavior with the new declaration; change the adapter and tests.",
    "not implemented":
      "Roku ignores or refuses this today. See whether the new form can work; if not, carry the status forward.",
    "not reviewed": "Review what Roku does, classify it, then compare with the new declaration.",
  },
  "Types only": {
    implemented: "Update the declared types. No behavior to change.",
    "not implemented": "Update the declared types. No behavior to change.",
    "not reviewed": "Update the declared types and classify the item.",
  },
  "New upstream": {
    "not reviewed": "Classify it: supported, partial, no-op or unsupported.",
  },
};

function workClass(change) {
  if (change.class === "new") return "New upstream";
  if (change.class === "removed") return "Removed upstream";
  return change.class === "types only" ? "Types only" : "Runtime work";
}

/** `View.props.onPress` is the export View, the level props and the name onPress. */
function parts(change) {
  if (change.level === "export") return { owner: change.id, name: change.id };
  const [owner, , ...rest] = change.id.split(".");
  return { owner, name: rest.join(".") };
}

// One fix usually serves every component that shares the prop, so changes to the
// same name in the same way are one item.
function groupChanges(changes, fromLedger, toLedger) {
  const missing = new Map();
  for (const change of changes)
    if (change.check) {
      const { owner } = parts(change);
      missing.set(owner, (missing.get(owner) ?? 0) + 1);
    }
  const groups = new Map();
  const done = [];
  for (const change of changes) {
    const { owner, name } = parts(change);
    const work = workClass(change);
    if (work === "New upstream") {
      const status = ledgerEntry(toLedger, change.id)?.status;
      if (status && status !== "unclassified") {
        done.push({ id: change.id, status });
        continue;
      }
    }
    const before = work === "New upstream" ? null : ledgerEntry(fromLedger, change.id);
    const stand = change.check ? "check" : standing(before?.status);
    const bulk = change.check && missing.get(owner) >= BULK;
    // The interface that declares it is no part of the work, and would split items.
    const what =
      work === "Runtime work" || work === "Types only"
        ? changeText({ ...change, fields: change.fields.filter((field) => field !== "source") })
        : "";
    const key = JSON.stringify([work, change.level, bulk ? ["export", owner] : name, stand, what]);
    if (!groups.has(key))
      groups.set(key, {
        class: work,
        level: change.level,
        name: bulk ? null : name,
        exports: new Set(),
        ids: [],
        statuses: {},
        tests: new Set(),
        ...(what ? { change: what } : {}),
        ...(work === "Removed upstream" && stand === "implemented" ? { owner: true } : {}),
        ...(change.check ? { check: change.check } : {}),
        action: ACTIONS[work][stand],
      });
    const group = groups.get(key);
    group.exports.add(owner);
    group.ids.push(change.id);
    const status = before?.status ?? "unclassified";
    group.statuses[status] = (group.statuses[status] ?? 0) + 1;
    for (const test of before?.tests ?? []) group.tests.add(test);
  }
  const items = [...groups.values()].map((group) => ({
    ...group,
    exports: [...group.exports].sort(compare),
    tests: [...group.tests].sort(compare),
  }));
  return { items, done };
}

/** Where react-native keeps the switches whose defaults change behavior without a type. */
export const FLAG_FILE = "src/private/featureflags/ReactNativeFeatureFlags.js";
const FLAG_LINE = /^export const (\w+).*FlagGetter\('\1', (.*)\);$/;
// Any sign of a flag, in whatever shape it is declared.
const FLAG_NAMES = [/^export const (\w+)\s*: Getter</gm, /FlagGetter\(\s*'(\w+)'/g];

/** Each flag's default, read as text. `unread` names declarations of another shape. */
export function flagDefaults(source) {
  const defaults = {};
  for (const line of source.split(/\r?\n/)) {
    const match = FLAG_LINE.exec(line);
    if (match) defaults[match[1]] = match[2];
  }
  const named = FLAG_NAMES.flatMap((pattern) => [...source.matchAll(pattern)].map((m) => m[1]));
  const unread = [...new Set(named)].filter((name) => !Object.hasOwn(defaults, name));
  return { defaults, unread };
}

/** False when a side holds no flag this can read: the file has moved on. */
const readable = (source) => Object.keys(flagDefaults(source).defaults).length > 0;

function flagItems(before, after) {
  const [old, next] = [before, after].map(flagDefaults);
  // A side with no sign of any flag would make every flag of the other look new or gone.
  if ([old, next].some((side) => !Object.keys(side.defaults).length && !side.unread.length))
    return [];
  const item = (ids, action) => ({ class: "Behavior", ids, action });
  const known = (name) => Object.hasOwn(old.defaults, name) && Object.hasOwn(next.defaults, name);
  const changed = Object.keys(next.defaults)
    .filter((name) => known(name) && old.defaults[name] !== next.defaults[name])
    .sort(compare)
    .map((name) =>
      item(
        [`${name}: ${old.defaults[name]} → ${next.defaults[name]}`],
        "A default changed. Read what it switches and decide whether Roku behaves the same.",
      ),
    );
  const unread = [...new Set([...old.unread, ...next.unread])];
  const present = (side, name) => Object.hasOwn(side.defaults, name) || side.unread.includes(name);
  const only = (one, other) =>
    Object.keys(one.defaults)
      .filter((name) => !present(other, name))
      .sort(compare);
  return [
    ...changed,
    ...[
      item(
        only(next, old).filter((name) => next.defaults[name] !== "false"),
        "New flags that are not off by default. Read what each switches on.",
      ),
      item(
        only(old, next).map((name) => `${name} (was ${old.defaults[name]})`),
        "Flags that are gone, so their behavior is fixed now. Check which way it went.",
      ),
      item(unread, "These flags are declared in a new shape. Read their defaults by hand."),
    ].filter((value) => value.ids.length),
  ];
}

const added = (before = [], after = []) => after.filter((name) => !before.includes(name));

/** Changes no declaration shows as a prop or a member. */
function behaviorItems(before, after, warnings) {
  const item = (ids, action) => ({ class: "Behavior", ids, action });
  const list = (field) => added(before.runtime?.[field], after.runtime?.[field]);
  return [
    item(
      list("removedStubs"),
      "Reading these now throws in React Native. Decide what Roku's import does.",
    ),
    item(
      [...list("runtimeOnly"), ...list("declaredOnly")],
      "Runtime and declarations disagree about these names. Read index.js.",
    ),
    item(
      added(before.legacyOnlyExports, after.legacyOnlyExports),
      "No longer public in the strict declarations. Older libraries may still import them.",
    ),
    item(
      warnings.filter((warning) => warning.startsWith("Review private ")),
      "A file libraries import from React Native changed. Check the adapter and its tests.",
    ),
  ].filter((value) => value.ids.length);
}

/** The line manifest has to name the version the new surface was read from. */
function toolchainItems(line, to) {
  if (!line || compareVersions(line.reactNative, to.reactNative) >= 0) return [];
  const tvos = to.reactNativeTvos ? ` --tvos ${to.reactNativeTvos}` : "";
  return [
    {
      class: "Toolchain",
      ids: [`config/line.json follows ${line.reactNative}`],
      action: `Run pnpm line:set ${to.reactNative}${tvos}, and pnpm line:watch to see whether React and Metro move too.`,
    },
  ];
}

/**
 * The intake from `before` to `after`. `ledgers.from` says what Roku does today;
 * `ledgers.to`, if there is one, which new items are already classified. `line`
 * is the manifest of the checkout. `flags` holds the text of react-native's
 * feature flag file on each side, when both packages are at hand.
 */
export function buildIntake({ before, after, ledgers = {}, line = null, flags = null }) {
  const diff = diffSurfaces(before, after, ledgers);
  const { items, done } = groupChanges(diff.changes, ledgers.from, ledgers.to);
  const flagsCompared = Boolean(flags) && readable(flags.before) && readable(flags.after);
  const all = [
    ...toolchainItems(line, diff.to),
    ...items,
    ...behaviorItems(before, after, diff.warnings),
    ...(flags ? flagItems(flags.before, flags.after) : []),
  ].sort(
    (a, b) =>
      CLASSES.indexOf(a.class) - CLASSES.indexOf(b.class) ||
      Boolean(b.owner) - Boolean(a.owner) ||
      b.ids.length - a.ids.length ||
      compare(a.ids[0], b.ids[0]),
  );
  return {
    schema: INTAKE_SCHEMA,
    from: diff.from,
    to: diff.to,
    warnings: diff.warnings,
    hasLedger: Boolean(ledgers.from),
    flagsCompared,
    counts: Object.fromEntries(
      CLASSES.map((name) => {
        const own = all.filter((value) => value.class === name);
        return [name, { items: own.length, entries: own.flatMap((value) => value.ids).length }];
      }),
    ),
    noChange: { ...diff.quietCounts },
    classified: done,
    typeOnlyExports: diff.typeOnlyExportChanges,
    items: all,
  };
}

const code = (names, limit) =>
  names
    .slice(0, limit)
    .map((name) => `\`${name}\``)
    .join(", ") + (names.length > limit ? ` and ${names.length - limit} more` : "");

function itemLine(item) {
  if (!item.exports) return `- [ ] ${item.action} ${code(item.ids, 40)}`;
  let title;
  if (item.name === null) title = `${item.ids.length} items of \`${item.exports[0]}\``;
  else if (item.level === "export") title = `\`${item.name}\``;
  else title = `\`${item.name}\` on ${code(item.exports, 4)}`;
  const statuses = Object.keys(item.statuses).sort(compare).join(", ");
  return [
    `- [ ] ${item.owner ? "**Owner.** " : ""}${title}`,
    item.class === "New upstream" ? "" : ` (${statuses})`,
    item.change ? `: ${item.change}` : "",
    `. ${item.action}`,
    item.tests.length ? ` Tests: ${code(item.tests, 3)}.` : "",
  ].join("");
}

export function renderIntake(report) {
  const { from, to, counts } = report;
  const lines = [
    `# React Native ${from.reactNative} to ${to.reactNative}: what the renderer has to do`,
    "",
    "Generated by `pnpm line:report`. An item covers one change that several components may share.",
    "",
  ];
  for (const warning of report.warnings) lines.push(`> ${warning}`, "");
  if (!report.flagsCompared)
    lines.push(
      "> Feature flag defaults were not compared. Both react-native packages must be in the download cache that compat:surface fills, with a flag file in the shape this reads.",
      "",
    );
  if (!report.hasLedger)
    lines.push("> No ledger for the old version: nothing below knows what Roku does today.", "");
  lines.push("| Class | Items | API entries |", "| --- | ---: | ---: |");
  for (const [name, value] of Object.entries(counts))
    lines.push(`| ${name} | ${value.items} | ${value.entries} |`);
  for (const name of CLASSES) {
    const own = report.items.filter((value) => value.class === name);
    if (own.length) lines.push("", `## ${name}`, "", ...own.map(itemLine));
  }
  lines.push(
    "",
    "## No change",
    "",
    `${QUIET.reduce((sum, reason) => sum + report.noChange[reason], 0)} differences of spelling or tags: ${report.noChange.moved} moved to another declaring interface, ${report.noChange.reordered} unions in another order, ${report.noChange.alias} aliases of the same type, ${report.noChange.platform} platform tags. \`pnpm compat:diff\` lists them under \`quiet\`.`,
    "",
    `${report.classified.length} new items are already classified in the ${to.minor} ledger.`,
    `${report.typeOnlyExports.added.length} type-only exports are new and ${report.typeOnlyExports.removed.length} are gone; they need no adapter.`,
    "",
  );
  return lines.join("\n");
}
