// Compare two React Native surfaces (see rnSurface.mjs) and say which ledger
// entries the differences touch.
//
// A difference in spelling is counted and kept apart from the changes: a prop
// that only moved to another declaring interface, a union written in another
// order, an alias that resolves to the same type, a platform tag. Each is listed
// under `quiet`; nothing is dropped.
import { compare, MEMBER_FIELDS, SURFACE_SCHEMA } from "./rnShared.mjs";
import { unionsInOrder } from "./rnTypeText.mjs";

export const DIFF_SCHEMA = "react-native-roku-rn-diff/v2";
const SHAPE_FIELDS = [
  "kind",
  "optional",
  "source",
  "platform",
  "deprecated",
  "stability",
  "tvos",
  "type",
  "typeHash",
  "signatures",
  "signaturesHash",
];

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const brief = (item) =>
  Object.fromEntries(
    SHAPE_FIELDS.filter((field) => item[field] !== undefined).map((field) => [field, item[field]]),
  );

const TYPE_TEXT = ["type", "typeHash", "signatures", "signaturesHash"];
/** What a quiet difference was, in the order the summary prints them. */
export const QUIET = ["moved", "reordered", "alias", "platform"];

/** The same types written with their union members in another order. */
function reordered(before, after) {
  // A capped text hides part of the type, so it cannot be shown to be the same.
  if (before.typeHash || after.typeHash || before.signaturesHash || after.signaturesHash)
    return false;
  const texts = (item) => [item.type ?? "", ...(item.signatures ?? [])].map(unionsInOrder);
  return same(texts(before), texts(after));
}

/**
 * Returns null when nothing differs, `{ quiet, fields }` when only the spelling
 * or a tag does, and the changed fields otherwise. `expanded` is set when both
 * surfaces recorded expanded types; those then decide whether a type changed.
 */
function changedFields(before, after, expanded) {
  let fields = SHAPE_FIELDS.filter((field) => !same(before[field], after[field]));
  const typed = fields.some((field) => TYPE_TEXT.includes(field));
  let spelling = null;
  if (expanded && before.expandedHash && after.expandedHash) {
    if (before.expandedHash === after.expandedHash) spelling = typed ? "alias" : null;
    else if (!typed) fields = [...fields, "expanded"];
  } else if (typed && reordered(before, after)) spelling = "reordered";
  if (spelling) fields = fields.filter((field) => !TYPE_TEXT.includes(field));
  if (!fields.every((field) => field === "source" || field === "platform"))
    return {
      fields,
      from: Object.fromEntries(fields.map((f) => [f, before[f] ?? null])),
      to: Object.fromEntries(fields.map((f) => [f, after[f] ?? null])),
    };
  const quiet = fields.includes("platform")
    ? "platform"
    : (spelling ?? (fields.length ? "moved" : null));
  return quiet ? { quiet, fields: SHAPE_FIELDS.filter((f) => !same(before[f], after[f])) } : null;
}

/**
 * The work a change asks for, as far as the declarations can tell. Anything that
 * is not provably a matter of types asks for a look at the behavior.
 */
function classOf(change, fields = []) {
  if (change === "added") return "new";
  if (change === "removed") return "removed";
  return fields.every((field) => ["deprecated", "stability", "optional"].includes(field))
    ? "types only"
    : "runtime";
}

function diffRecords(before = {}, after = {}, expanded = false) {
  const added = Object.keys(after)
    .filter((name) => !(name in before))
    .sort(compare);
  const removed = Object.keys(before)
    .filter((name) => !(name in after))
    .sort(compare);
  const changed = [];
  const quiet = [];
  for (const name of Object.keys(after).sort(compare))
    if (name in before) {
      const change = changedFields(before[name], after[name], expanded);
      if (change) (change.quiet ? quiet : changed).push({ name, ...change });
    }
  return { added, removed, changed, quiet };
}

/**
 * The status of an item in a ledger, or null when there is no ledger or the
 * item is not in it.
 */
export function ledgerEntry(ledger, id) {
  if (!ledger) return null;
  const [name, field, ...rest] = id.split(".");
  const entry = ledger.exports?.[name];
  if (!field) return entry ?? null;
  return entry?.[field]?.[rest.join(".")] ?? null;
}

function affected(ledger, id, side) {
  const entry = ledgerEntry(ledger, id);
  return entry ? { ledger: side, status: entry.status } : { ledger: side, status: null };
}

/**
 * Differences from `before` to `after`. `ledgers` may hold the ledger of each
 * side: a removed or changed item affects the entry it had in the `from`
 * ledger; an added item lands as unclassified in the `to` ledger.
 */
export function diffSurfaces(before, after, ledgers = {}) {
  const warnings = [];
  for (const host of ["native", "tvos"]) {
    const oldPaths = before.privateImports?.[host];
    const newPaths = after.privateImports?.[host];
    if (!oldPaths || !newPaths) continue;
    for (const name of new Set([...Object.keys(oldPaths), ...Object.keys(newPaths)])) {
      const old = oldPaths[name],
        next = newPaths[name];
      if (old?.sha256 !== next?.sha256 || old?.file !== next?.file)
        warnings.push(
          `Review private ${host} import ${name}: ${old?.file ?? "absent"} → ${next?.file ?? "absent"}. Check its adapter and tests.`,
        );
    }
  }
  const kinds = [before, after].map((surface) => surface.header.reactNative.typesSource.kind);
  if (kinds[0] !== kinds[1])
    warnings.push(
      `The surfaces were read from different declaration sources (${kinds[0]} and ${kinds[1]}); type texts differ for reasons unrelated to React Native's API.`,
    );
  if (!before.header.reactNativeTvos || !after.header.reactNativeTvos)
    warnings.push(
      `No react-native-tvos release was read for ${[before, after]
        .filter((surface) => !surface.header.reactNativeTvos)
        .map((surface) => surface.header.minor)
        .join(" and ")}; its TV-only items are missing from that side.`,
    );
  const tvKinds = [before, after].map(
    (surface) => surface.header.reactNativeTvos?.typesSource?.kind,
  );
  if (tvKinds[0] && tvKinds[1] && tvKinds[0] !== tvKinds[1])
    warnings.push(
      `react-native-tvos was read from ${tvKinds[0]} on one side and ${tvKinds[1]} on the other, so some tvOS-only additions and removals may come from the change of declaration source.`,
    );
  const expanded = [before, after].every((surface) => surface.schema === SURFACE_SCHEMA);
  // A TV item missing on one side may only be missing from its new declarations.
  const tvRewritten = Boolean(tvKinds[0] && tvKinds[1] && tvKinds[0] !== tvKinds[1]);
  const exports = diffRecords(before.exports, after.exports, expanded);
  const changes = [];
  const quiet = [];
  const push = (type, level, id, detail) =>
    changes.push({ change: type, level, id, class: classOf(type, detail.fields), ...detail });
  const hush = (level, id, change) =>
    quiet.push({ level, id, reason: change.quiet, fields: change.fields });
  for (const name of exports.added)
    push("added", "export", name, {
      kind: after.exports[name].kind,
      ...(after.exports[name].tvos ? { tvos: true } : {}),
      affects: { ledger: "to", status: ledgerEntry(ledgers.to, name)?.status ?? "unclassified" },
    });
  for (const name of exports.removed)
    push("removed", "export", name, {
      kind: before.exports[name].kind,
      ...(before.exports[name].tvos ? { tvos: true } : {}),
      ...(tvRewritten && before.exports[name].tvos ? { check: "tv-declarations" } : {}),
      affects: affected(ledgers.from, name, "from"),
    });
  for (const change of exports.quiet) hush("export", change.name, change);
  for (const change of exports.changed)
    push("changed", "export", change.name, {
      fields: change.fields,
      from: change.from,
      to: change.to,
      affects: affected(ledgers.from, change.name, "from"),
    });
  for (const name of Object.keys(after.exports).sort(compare)) {
    if (!(name in before.exports)) continue;
    for (const field of MEMBER_FIELDS) {
      const level = field === "props" ? "props" : "members";
      const diff = diffRecords(
        before.exports[name][field],
        after.exports[name][field],
        expanded,
      );
      for (const child of diff.added)
        push("added", level, `${name}.${field}.${child}`, {
          ...brief(after.exports[name][field][child]),
          affects: {
            ledger: "to",
            status: ledgerEntry(ledgers.to, `${name}.${field}.${child}`)?.status ?? "unclassified",
          },
        });
      for (const child of diff.removed)
        push("removed", level, `${name}.${field}.${child}`, {
          ...brief(before.exports[name][field][child]),
          ...(tvRewritten && (before.exports[name].tvos || before.exports[name][field][child].tvos)
            ? { check: "tv-declarations" }
            : {}),
          affects: affected(ledgers.from, `${name}.${field}.${child}`, "from"),
        });
      for (const change of diff.quiet) hush(level, `${name}.${field}.${change.name}`, change);
      for (const change of diff.changed)
        push("changed", level, `${name}.${field}.${change.name}`, {
          fields: change.fields,
          from: change.from,
          to: change.to,
          affects: affected(ledgers.from, `${name}.${field}.${change.name}`, "from"),
        });
    }
  }
  const types = {
    added: after.typeOnlyExports
      .filter((name) => !before.typeOnlyExports.includes(name))
      .sort(compare),
    removed: before.typeOnlyExports
      .filter((name) => !after.typeOnlyExports.includes(name))
      .sort(compare),
  };
  const count = (type, level) =>
    changes.filter((value) => value.change === type && value.level === level).length;
  const classified = (value) =>
    value.affects.ledger === "from" &&
    value.affects.status &&
    value.affects.status !== "unclassified";
  return {
    schema: DIFF_SCHEMA,
    from: describe(before),
    to: describe(after),
    warnings,
    summary: Object.fromEntries(
      ["export", "props", "members"].map((level) => [
        level === "export" ? "exports" : level,
        {
          added: count("added", level),
          removed: count("removed", level),
          changed: count("changed", level),
          ...(level === "props"
            ? { rehomed: quiet.filter((q) => q.level === level && q.reason === "moved").length }
            : {}),
        },
      ]),
    ),
    note: "rehomed counts props whose only difference is the interface that declares them. They and the other differences of spelling or tags are listed under quiet, not under changes.",
    quietCounts: Object.fromEntries(
      QUIET.map((reason) => [reason, quiet.filter((value) => value.reason === reason).length]),
    ),
    typeOnlyExports: { added: types.added.length, removed: types.removed.length },
    classifiedEntriesAffected: changes.filter(classified).length,
    changes,
    quiet,
    typeOnlyExportChanges: types,
  };
}

function describe(surface) {
  return {
    minor: surface.header.minor,
    reactNative: surface.header.reactNative.version,
    reactNativeTvos: surface.header.reactNativeTvos?.version ?? null,
    typesSource: surface.header.reactNative.typesSource.kind,
  };
}

const cell = (text) => String(text).replace(/\|/g, "\\|").replace(/\n/g, " ");
/** Show the part of two texts that differs, with a little context. */
function windowed(before, after, length = 100) {
  const a = typeof before === "string" ? before : JSON.stringify(before);
  const b = typeof after === "string" ? after : JSON.stringify(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end))
    end++;
  const from = Math.max(0, start - 15);
  const piece = (text) => {
    const middle = text.slice(from, text.length - end + 10);
    return (
      (from > 0 ? "…" : "") + (middle.length > length ? middle.slice(0, length) + "…" : middle)
    );
  };
  return `${piece(a)} → ${piece(b)}`;
}
export const changeText = (row) =>
  cell(
    row.fields
      .filter((field) => !field.endsWith("Hash"))
      .map((field) => {
        const detail = windowed(row.from[field] ?? null, row.to[field] ?? null);
        const beyondCap =
          row.from[field] === row.to[field] ? " (differs beyond the recorded text)" : "";
        return `${field}: ${detail}${beyondCap}`;
      })
      .join("; ") || row.fields.join(", ") + " (differs beyond the recorded text)",
  );
const affectsText = (affects) =>
  affects.ledger === "to"
    ? `new: ${affects.status}`
    : affects.status
      ? `${affects.status}`
      : "not in ledger";

const changeRow = (row) =>
  `| \`${row.id}\` | ${changeText(row)} | ${affectsText(row.affects)} | ${row.class} |`;

/** Markdown for a diff: summary first, then each change by kind and export. */
export function renderDiffMarkdown(diff) {
  const lines = [];
  const { from, to } = diff;
  lines.push(`# React Native ${from.minor} to ${to.minor}: public surface diff`, "");
  lines.push(
    "Generated by `pnpm compat:diff`; do not edit. Compares `surface.json` of each minor.",
    "",
    `| | From | To |`,
    `| --- | --- | --- |`,
    `| react-native | ${from.reactNative} | ${to.reactNative} |`,
    `| react-native-tvos | ${from.reactNativeTvos ?? "none"} | ${to.reactNativeTvos ?? "none"} |`,
    `| declarations | ${from.typesSource} | ${to.typesSource} |`,
    "",
  );
  for (const warning of diff.warnings) lines.push(`> ${warning}`, "");
  lines.push(
    "## Summary",
    "",
    "| Level | Added | Removed | Changed |",
    "| --- | ---: | ---: | ---: |",
  );
  for (const [level, value] of Object.entries(diff.summary))
    lines.push(
      `| ${level} | ${value.added} | ${value.removed} | ${value.changed}${value.rehomed ? ` (+${value.rehomed} moved to another declaring interface)` : ""} |`,
    );
  lines.push(
    `| type-only exports | ${diff.typeOnlyExports.added} | ${diff.typeOnlyExports.removed} | |`,
    "",
    `Removed or changed items that the ${from.minor} ledger had already classified (these need a decision when adopting ${to.minor}): **${diff.classifiedEntriesAffected}**. Items added in ${to.minor} land as unclassified unless the ${to.minor} ledger already classifies them.`,
    "",
  );
  lines.push(
    "Differences of spelling or tags, not listed below (the JSON has them under `quiet`): " +
      `${diff.quietCounts.moved} moved to another declaring interface, ` +
      `${diff.quietCounts.reordered} unions in another order, ` +
      `${diff.quietCounts.alias} aliases of the same type, ` +
      `${diff.quietCounts.platform} platform tags.`,
    "",
  );
  const byType = (type, level) =>
    diff.changes.filter((value) => value.change === type && value.level === level);
  const section = (title, rows, render) => {
    if (!rows.length) return;
    lines.push(`## ${title} (${rows.length})`, "");
    lines.push(...render(rows), "");
  };
  const exportRows = (rows) => [
    "| Export | Kind | Ledger | Class |",
    "| --- | --- | --- | --- |",
    ...rows.map(
      (row) =>
        `| \`${row.id}\`${row.tvos ? " (tvOS)" : ""} | ${row.kind ?? ""} | ${affectsText(row.affects)} | ${row.class} |`,
    ),
  ];
  section("Removed exports", byType("removed", "export"), exportRows);
  section("Added exports", byType("added", "export"), exportRows);
  section("Changed exports", byType("changed", "export"), (rows) => [
    "| Export | What changed | Ledger | Class |",
    "| --- | --- | --- | --- |",
    ...rows.map(changeRow),
  ]);
  // Props and members are listed per export so a reader sees one component at a time.
  const grouped = (rows) => {
    const groups = new Map();
    for (const row of rows) {
      const [name, field, ...rest] = row.id.split(".");
      const key = `${name} ${field}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ ...row, child: rest.join(".") });
    }
    return groups;
  };
  for (const [title, type] of [
    ["Removed", "removed"],
    ["Added", "added"],
  ])
    for (const [level, label] of [
      ["props", "props"],
      ["members", "members"],
    ]) {
      const rows = byType(type, level);
      if (!rows.length) continue;
      lines.push(`## ${title} ${label} (${rows.length})`, "");
      for (const [key, group] of [...grouped(rows)].sort(([a], [b]) => compare(a, b))) {
        const [name, field] = key.split(" ");
        lines.push(
          `- \`${name}\` ${field === "props" ? "" : `(${field}) `}${group
            .map(
              (row) =>
                `\`${row.child}\`${row.tvos ? " (tvOS)" : ""}${type === "removed" && row.affects.status && row.affects.status !== "unclassified" ? ` [${row.affects.status}]` : ""}`,
            )
            .join(", ")}`,
        );
      }
      lines.push("");
    }
  for (const [level, label] of [
    ["props", "props"],
    ["members", "members"],
  ]) {
    const rows = byType("changed", level);
    if (!rows.length) continue;
    lines.push(
      `## Changed ${label} (${rows.length})`,
      "",
      "| Item | What changed | Ledger | Class |",
      "| --- | --- | --- | --- |",
    );
    lines.push(...rows.map(changeRow));
    lines.push("");
  }
  if (diff.typeOnlyExportChanges.removed.length || diff.typeOnlyExportChanges.added.length) {
    lines.push("## Type-only exports", "", "These need no runtime adapter.", "");
    if (diff.typeOnlyExportChanges.removed.length)
      lines.push(
        `- Removed: ${diff.typeOnlyExportChanges.removed.map((name) => `\`${name}\``).join(", ")}`,
      );
    if (diff.typeOnlyExportChanges.added.length)
      lines.push(
        `- Added: ${diff.typeOnlyExportChanges.added.map((name) => `\`${name}\``).join(", ")}`,
      );
    lines.push("");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}
