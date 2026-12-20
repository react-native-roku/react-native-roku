// `react-native-roku audit`: which React Native and adapted-library APIs an
// app uses, and what each one is on a Roku.
//
// The scan is `auditCompatibility`'s: it parses every source file with the
// TypeScript compiler API and reports imports, member reads, JSX attributes and
// spread props of registered modules through `onUse`. Statuses come from the
// status ledger of the package's React Native line (react-native) and from
// `compatibility/registry.json` (every adapted library). Nothing is guessed:
// a name the ledger or registry does not list is "unclassified", and a spread
// prop is reported as spread, not expanded.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import ts from "@typescript/typescript6";
import { auditCompatibility, compatibility } from "./compatibility.mjs";
import { packagedReactNativeMinor, packageRoot } from "./index.mjs";

export const AUDIT_SCHEMA = "react-native-roku-audit/v1";
/** Most severe first. `unclassified` is shown to people as "unknown". */
export const AUDIT_STATUSES = ["unsupported", "unclassified", "partial", "no-op", "supported"];
const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  "dist",
  "build",
  ".roku",
  ".git",
  ".expo",
  ".local",
  "coverage",
  "android",
  "ios",
  "generated",
  "__tests__",
  "__mocks__",
]);
// The Roku build resolves `.roku`, then `.tv`, then the plain file (see build/resolution.mjs).
// Files for another platform, tests and declarations never reach the channel.
const NOT_IN_THE_CHANNEL =
  /\.(?:test|spec|stories)\.|\.(?:android|ios|web|native|windows|macos)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$/;
const SOURCE = /\.[cm]?[jt]sx?$/;
const EXTENSIONS = [
  ".roku.tsx",
  ".roku.ts",
  ".tv.tsx",
  ".tv.ts",
  ".tsx",
  ".ts",
  ".jsx",
  ".js",
  ".mjs",
  ".cjs",
];

const GENERIC_NOTES = [
  "No export-specific limitation is recorded",
  "Declared by the adapter's types and listed in compatibility/registry.json",
];
const generic = (text) => GENERIC_NOTES.some((note) => text.startsWith(note));

/** Source files under `directories`, sorted, without tests, declarations, other platforms or build output. */
export function discoverSources(directories) {
  const found = new Set();
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name) && !entry.name.startsWith(".")) walk(path);
      } else if (SOURCE.test(entry.name) && !NOT_IN_THE_CHANNEL.test(entry.name)) found.add(path);
    }
  };
  for (const directory of directories) {
    if (!existsSync(directory)) throw Error(`${directory} does not exist`);
    if (statSync(directory).isDirectory()) walk(directory);
    else found.add(directory);
  }
  return [...found].sort();
}

/**
 * What a local file re-exports from a registered module, one level deep:
 * `export { View } from "react-native"`, `export { View as Box } from ...`,
 * `import { View } from "react-native"; export { View }` and
 * `export * from "react-native"`. Anything further (a barrel that re-exports
 * another barrel) is not followed.
 */
function barrelExports(file, known) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const imported = new Map(),
    exported = new Map(),
    stars = [];
  for (const node of source.statements) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text,
        clause = node.importClause;
      if (!known[specifier] || clause?.isTypeOnly) continue;
      if (clause?.name) imported.set(clause.name.text, { specifier, name: "default" });
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings))
        for (const item of clause.namedBindings.elements)
          if (!item.isTypeOnly)
            imported.set(item.name.text, {
              specifier,
              name: item.propertyName?.text ?? item.name.text,
            });
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
      const specifier =
        node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)
          ? node.moduleSpecifier.text
          : null;
      if (specifier && known[specifier]) {
        if (!node.exportClause) stars.push(specifier);
        else if (ts.isNamedExports(node.exportClause))
          for (const item of node.exportClause.elements)
            if (!item.isTypeOnly)
              exported.set(item.name.text, {
                specifier,
                name: item.propertyName?.text ?? item.name.text,
              });
      } else if (!specifier && node.exportClause && ts.isNamedExports(node.exportClause))
        for (const item of node.exportClause.elements) {
          const target = imported.get(item.propertyName?.text ?? item.name.text);
          if (target && !item.isTypeOnly) exported.set(item.name.text, target);
        }
    }
  }
  return { exported, stars };
}

function resolveSpecifier(specifier, fromFile) {
  return resolveSourceFile(resolve(dirname(fromFile), specifier));
}

function resolveSourceFile(base) {
  for (const candidate of [
    base,
    ...EXTENSIONS.map((extension) => base + extension),
    ...EXTENSIONS.map((extension) => resolve(base, "index" + extension)),
  ])
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  return null;
}

/** Check aliases against files without loading the application's config as code. */
function localAliasResolver() {
  const configs = new Map();
  const directories = new Map();
  return (specifier, fromFile) => {
    const directory = dirname(fromFile);
    if (!directories.has(directory))
      directories.set(directory, ts.findConfigFile(directory, ts.sys.fileExists));
    const config = directories.get(directory);
    if (!config) return false;
    if (!configs.has(config)) {
      const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} };
      const options = ts.getParsedCommandLineOfConfigFile(config, {}, host)?.options;
      configs.set(config, options ?? {});
    }
    const options = configs.get(config);
    const paths = options.paths ?? {};
    const candidates = [];
    const match = ts.matchPatternOrExact(ts.tryParsePatterns(paths), specifier);
    if (match) {
      const wildcard = typeof match === "string" ? null : ts.matchedText(match, specifier);
      const key = typeof match === "string" ? match : match.prefix + "*" + match.suffix;
      const base = ts.getPathsBasePath(options);
      for (const target of paths[key])
        candidates.push(resolve(base, wildcard === null ? target : target.replace("*", wildcard)));
    }
    if (options.baseUrl) candidates.push(resolve(options.baseUrl, specifier));
    return candidates.some(
      (candidate) => !candidate.split(sep).includes("node_modules") && resolveSourceFile(candidate),
    );
  };
}

// ---------------------------------------------------------------------------
// Status lookups

/** Normalizes a registry or ledger status. `review-required` is unclassified. */
const normalize = (status) =>
  ["supported", "partial", "no-op", "unsupported"].includes(status) ? status : "unclassified";

function ledgerEntry(context, name) {
  return context.ledger.exports[name] ?? null;
}

/** How the Roku adapter handles an export of a registered module. */
export function lookupExport(context, module, name) {
  if (module === "react-native") {
    const entry = ledgerEntry(context, name);
    if (!entry)
      return {
        status: "unclassified",
        limitations: [`${name} is not an export of React Native ${context.reactNative}.`],
      };
    return {
      status: normalize(entry.status),
      limitations: (entry.limitations ?? []).filter((text) => !generic(text)),
      ...(entry.error ? { error: entry.error } : {}),
      ...(entry.alternative ? { alternative: entry.alternative } : {}),
      tests: entry.tests ?? [],
    };
  }
  const api = context.registry.modules[module]?.exports[name];
  if (!api)
    return {
      status: "unclassified",
      limitations: [`The Roku adapter for ${module} does not export ${name}.`],
    };
  const status = normalize(api.status);
  return {
    status,
    limitations: api.limitations && status !== "unsupported" ? [api.limitations] : [],
    ...(status === "unsupported"
      ? { alternative: api.limitations ?? context.registry.modules[module].limitations }
      : {}),
  };
}

function lookupMember(context, module, name, member, base) {
  if (module === "react-native") {
    const entry = ledgerEntry(context, name),
      child = entry?.members?.[member] ?? entry?.instanceMembers?.[member];
    if (!entry) return { status: "unclassified", limitations: [] };
    if (!child)
      return {
        status: "unclassified",
        limitations: [
          `${member} is not a member of ${name} in React Native ${context.reactNative}.`,
        ],
      };
    return {
      status: normalize(child.status),
      limitations: (child.limitations ?? []).filter((text) => !generic(text)),
      ...(child.error ? { error: child.error } : {}),
    };
  }
  const api = context.registry.modules[module]?.exports[name];
  if (!api) return { status: "unclassified", limitations: [] };
  // A library API lists its members and props by name; they carry the API's status.
  return api.members.includes(member) || api.openProps
    ? { status: base.status, limitations: [] }
    : {
        status: "unclassified",
        limitations: [`${member} is not listed for ${name} in the registry.`],
      };
}

function lookupProp(context, module, name, prop, base) {
  if (module === "react-native") {
    const entry = ledgerEntry(context, name),
      child = entry?.props?.[prop];
    if (!entry) return { status: "unclassified", limitations: [] };
    if (!child)
      return {
        status: "unclassified",
        limitations: [
          `${prop} is not a prop of ${name} in React Native ${context.reactNative}${prop === "className" ? " (a styling library such as NativeWind handles it)" : ""}.`,
        ],
      };
    return {
      status: normalize(child.status),
      limitations: (child.limitations ?? []).filter((text) => !generic(text)),
      ...(child.error ? { error: child.error } : {}),
    };
  }
  const api = context.registry.modules[module]?.exports[name];
  if (!api) return { status: "unclassified", limitations: [] };
  return api.props.includes(prop) || api.openProps
    ? { status: base.status, limitations: [] }
    : {
        status: "unclassified",
        limitations: [`${prop} is not listed for ${name} in the registry.`],
      };
}

const severity = (status) => AUDIT_STATUSES.indexOf(status);
const worst = (...statuses) => statuses.sort((a, b) => severity(a) - severity(b))[0];

// ---------------------------------------------------------------------------

/** Loads what the audit compares against; tests pass their own. */
export function auditContext(root = packageRoot) {
  const minor = packagedReactNativeMinor();
  const ledger = JSON.parse(
    readFileSync(resolve(root, "compatibility/react-native", minor, "status.json"), "utf8"),
  );
  return {
    ledger,
    registry: compatibility,
    reactNative: ledger.header.reactNative,
    reactNativeTvos: ledger.header.reactNativeTvos,
  };
}

/**
 * Audit the sources under `root` (and `paths`, for a monorepo). Returns the
 * report object that `--json` prints; `renderAudit` writes it for people.
 */
export function auditApp({ root, paths = [], context = auditContext() }) {
  const base = resolve(root);
  const directories = [
    base,
    ...paths.map((path) => (isAbsolute(path) ? path : resolve(base, path))),
  ];
  const files = discoverSources(directories);
  // Locations are shown relative to the directory that holds every scanned path.
  const ancestor = commonDirectory(
    directories.map((directory) =>
      statSync(directory).isDirectory() ? directory : dirname(directory),
    ),
  );
  const display = (file) => relative(ancestor, resolve(base, file));
  const known = context.registry.modules;
  const barrels = new Map();
  const resolveLocal = (specifier, fromFile) => {
    const target = resolveSpecifier(specifier, fromFile);
    if (!target || !SOURCE.test(target)) return null;
    if (!barrels.has(target)) barrels.set(target, barrelExports(target, known));
    const { exported, stars } = barrels.get(target);
    return {
      get(name) {
        const direct = exported.get(name);
        if (direct) return direct;
        for (const module of stars)
          if (
            module === "react-native" ? context.ledger.exports[name] : known[module]?.exports[name]
          )
            return { specifier: module, name };
        return undefined;
      },
    };
  };
  const items = new Map();
  const item = (module, name) => {
    const key = module + "\0" + name;
    if (!items.has(key))
      items.set(key, {
        module,
        name,
        ...lookupExport(context, module, name),
        files: new Map(),
        members: new Map(),
        props: new Map(),
        spreads: new Map(),
        via: new Set(),
      });
    return items.get(key);
  };
  /** Records `use` under `key` of `map` (file -> lines), once per line. */
  const touch = (map, key, use) => {
    const files = map.get(key) ?? new Map();
    const lines = files.get(use.file) ?? [];
    if (!lines.includes(use.line)) lines.push(use.line);
    files.set(use.file, lines);
    map.set(key, files);
  };
  const result = auditCompatibility({
    root: base,
    files: files.map((file) => relative(base, file)),
    sourceOnly: false,
    resolveLocal,
    onUse(use) {
      if (use.name === "*" || (use.module === "react-native" && use.name === "default")) return;
      const entry = item(use.module, use.name);
      if (use.via) entry.via.add(use.via);
      if (use.kind === "import" || use.kind === "component") touch(entry.files, "uses", use);
      if (use.kind === "member" && use.member) touch(entry.members, use.member, use);
      // `<Animated.View>` is a use of the member View of Animated.
      if (use.kind === "component" && use.member) touch(entry.members, use.member, use);
      // Props of a component reached through a member (`Animated.View`) are not checked.
      if (use.kind === "prop" && !use.member && !["key", "ref"].includes(use.prop))
        touch(entry.props, use.prop, use);
      if (use.kind === "spread") touch(entry.spreads, use.member ?? "", use);
    },
  });
  // Resolve statuses now that every use is known.
  const list = [];
  for (const entry of items.values()) {
    const members = [...entry.members.entries()].map(([name, files]) => ({
      name,
      ...lookupMember(context, entry.module, entry.name, name.split(".")[0], entry),
      locations: locations(files, display),
    }));
    const props = [...entry.props.entries()].map(([key, files]) => {
      return {
        name: key,
        ...lookupProp(context, entry.module, entry.name, key, entry),
        locations: locations(files, display),
      };
    });
    const spreads = [...entry.spreads.values()].reduce(
      (sum, files) => sum + [...files.values()].flat().length,
      0,
    );
    list.push({
      module: entry.module,
      name: entry.name,
      status: worst(entry.status, ...members.map((m) => m.status), ...props.map((p) => p.status)),
      exportStatus: entry.status,
      limitations: entry.limitations,
      ...(entry.error ? { error: entry.error } : {}),
      ...(entry.alternative ? { alternative: entry.alternative } : {}),
      locations: locations(entry.files.get("uses") ?? new Map(), display),
      ...(entry.via.size ? { via: [...entry.via].sort() } : {}),
      members: members.sort((a, b) => a.name.localeCompare(b.name)),
      props: props.sort((a, b) => a.name.localeCompare(b.name)),
      ...(spreads ? { spreadProps: spreads } : {}),
    });
  }
  list.sort(
    (a, b) =>
      severity(a.status) - severity(b.status) ||
      a.module.localeCompare(b.module) ||
      a.name.localeCompare(b.name),
  );
  // The packages of the scanned directories are the app's own code, not libraries.
  const ownPackages = new Set(
    directories.flatMap((directory) => {
      const manifest = resolve(directory, "package.json");
      return existsSync(manifest) ? [JSON.parse(readFileSync(manifest, "utf8")).name] : [];
    }),
  );
  const isLocalAlias = localAliasResolver();
  const other = new Set(),
    privateImports = new Map();
  for (const record of result.imports)
    if (record.kind === "library") {
      const module = record.module;
      if (
        module === "react" ||
        module.startsWith("react/") ||
        isBuiltin(module) ||
        module.startsWith("react-native-roku") ||
        isLocalAlias(module, resolve(base, record.file))
      )
        continue;
      if (module.startsWith("react-native/")) {
        const places = privateImports.get(module) ?? [];
        places.push(`${display(record.file)}:${record.line}`);
        privateImports.set(module, places);
      } else
        other.add(
          module.startsWith("@") ? module.split("/").slice(0, 2).join("/") : module.split("/")[0],
        );
    }
  const counts = Object.fromEntries(AUDIT_STATUSES.map((status) => [status, 0]));
  for (const value of list) counts[value.status]++;
  return {
    schema: AUDIT_SCHEMA,
    root: base,
    paths: directories.slice(1),
    reactNative: context.reactNative,
    reactNativeTvos: context.reactNativeTvos ?? null,
    filesScanned: files.length,
    summary: { apisUsed: list.length, ...counts },
    items: list,
    privateImports: [...privateImports].map(([module, places]) => ({
      module,
      locations: places.slice(0, 5),
      status: "unsupported",
      alternative: "Private React Native imports are unsupported on Roku; use the public export.",
    })),
    otherLibraries: [...other]
      .filter((name) => !context.registry.modules[name] && !ownPackages.has(name))
      .sort(),
    limits: [
      "Only literal imports, member reads and JSX attributes are read; a prop given through a spread is counted as a spread, never expanded.",
      "A local file that re-exports a React Native or adapted-library API is followed one level; names re-exported through a package or a second barrel are not.",
      "Files for another platform (.android, .ios, .web, .native), tests and declarations are skipped.",
      "The audit reads source. It does not run the app and says nothing about layout, focus or performance on a device.",
    ],
  };
}

function commonDirectory(directories) {
  const parts = directories.map((directory) => resolve(directory).split(sep));
  const shared = [];
  for (
    let index = 0;
    parts.every((list) => list[index] === parts[0][index] && index < list.length);
    index++
  )
    shared.push(parts[0][index]);
  return shared.join(sep) || sep;
}

const locations = (files, display = (file) => file) =>
  [...files.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .flatMap(([file, lines]) =>
      [...lines].sort((a, b) => a - b).map((line) => `${display(file)}:${line}`),
    );

/** The exit code for `--strict` (unsupported) and `--strict=unclassified` (also unclassified). */
export function auditExitCode(report, strict) {
  if (!strict) return 0;
  const failing = (status) =>
    status === "unsupported" || (strict === "unclassified" && status === "unclassified");
  const found =
    report.privateImports.length > 0 ||
    report.items.some(
      (item) =>
        failing(item.status) ||
        item.members.some((m) => failing(m.status)) ||
        item.props.some((p) => failing(p.status)),
    );
  return found ? 1 : 0;
}

const titles = {
  unsupported: "UNSUPPORTED: throws on a Roku when used",
  unclassified: "UNKNOWN: not classified yet",
  partial: "PARTIAL: works with limits",
  "no-op": "NO-OP: accepted and ignored",
  supported: "SUPPORTED",
};
const label = (item) => `${item.module === "react-native" ? "" : item.module + " "}${item.name}`;
const where = (list, limit = 3) =>
  list.length
    ? list.slice(0, limit).join(", ") +
      (list.length > limit ? ` (+${list.length - limit} more)` : "")
    : "";

/** The report for a terminal. */
export function renderAudit(report) {
  const lines = [];
  const { summary } = report;
  lines.push(
    `react-native-roku audit: ${report.root}${report.paths.length ? ` (+${report.paths.length} more paths)` : ""}`,
    `${report.filesScanned} source files scanned, against React Native ${report.reactNative}${report.reactNativeTvos ? ` (react-native-tvos ${report.reactNativeTvos})` : ""} and the adapters in compatibility/registry.json.`,
    "",
    `${summary.apisUsed} APIs used: ${summary.unsupported} unsupported, ${summary.unclassified} unknown, ${summary.partial} partial, ${summary["no-op"]} no-op, ${summary.supported} supported.`,
    "",
  );
  const steps = [];
  if (auditExitCode(report, "unsupported"))
    steps.push(
      "Replace unsupported calls before running on Roku. Use a .roku.tsx component when other platforms still need them.",
    );
  if (summary.unclassified)
    steps.push(
      "Check unknown APIs in a small device case. Use audit --strict=unclassified to catch new uses in CI.",
    );
  if (summary["no-op"])
    steps.push("Check that your UI still works when ignored options have no effect.");
  if (summary.partial) {
    steps.push(
      "Partial support describes the API. Check the listed props and limitations against your screen.",
    );
    const uses = (...names) =>
      report.items.some((item) => item.module === "react-native" && names.includes(item.name));
    if (uses("FlatList", "SectionList", "VirtualizedList"))
      steps.push(
        "Scroll past the first window, open a row and press Back. Verify focus returns to the same item.",
      );
    if (uses("Pressable", "Modal", "BackHandler"))
      steps.push(
        "On a Roku, check initial focus, Select and Back. Dismiss dialogs and check focus returns to the opener.",
      );
    if (uses("TextInput"))
      steps.push(
        "Open the device keyboard, submit a value, then cancel an edit. Verify the saved text.",
      );
  }
  if (report.items.some((item) => item.spreadProps))
    steps.push("Review spread props manually or expand them into explicit JSX attributes.");
  if (steps.length) lines.push("Next steps", ...steps.map((step) => "  - " + step), "");
  for (const status of AUDIT_STATUSES) {
    const group = report.items.filter((item) => item.status === status);
    if (status === "unsupported" && report.privateImports.length)
      lines.push(titles.unsupported + ` (${group.length + report.privateImports.length})`);
    else if (group.length) lines.push(`${titles[status]} (${group.length})`);
    else continue;
    if (status === "supported") {
      lines.push("  " + group.map(label).join(", "), "");
      continue;
    }
    for (const item of group) {
      const flagged = [
        ...item.members.map((entry) => ({ ...entry, kind: "member" })),
        ...item.props.map((entry) => ({ ...entry, kind: "prop" })),
      ].filter((entry) => entry.status === status);
      lines.push(
        `  ${label(item)}${item.error ? `  [${item.error}]` : ""}  ${where(item.locations)}`,
      );
      if (item.alternative) lines.push(`      Use instead: ${item.alternative}`);
      for (const limitation of item.limitations) lines.push(`      ${limitation}`);
      // What the app uses that is at this status: names together, then the ones with something to say.
      const plain = flagged.filter((entry) => !entry.limitations.length && !entry.error);
      for (const kind of ["member", "prop"]) {
        const names = plain.filter((entry) => entry.kind === kind).map((entry) => entry.name);
        if (names.length) lines.push(`      ${kind}s used: ${names.join(", ")}`);
      }
      for (const entry of flagged.filter((entry) => entry.limitations.length || entry.error))
        lines.push(
          `      ${entry.kind} ${entry.name}${entry.error ? ` [${entry.error}]` : ""}: ${entry.limitations.join(" ") || entry.status}`,
        );
      if (item.spreadProps)
        lines.push(
          `      ${item.spreadProps} spread prop${item.spreadProps === 1 ? "" : "s"}: the props inside are unknown to the audit`,
        );
    }
    if (status === "unsupported")
      for (const entry of report.privateImports)
        lines.push(
          `  ${entry.module}  ${where(entry.locations)}`,
          `      Use instead: ${entry.alternative}`,
        );
    lines.push("");
  }
  const spreads = report.items.filter(
    (item) =>
      item.spreadProps &&
      item.status !== "partial" &&
      item.status !== "unclassified" &&
      item.status !== "unsupported",
  );
  if (spreads.length)
    lines.push(
      "SPREAD PROPS: " + spreads.map((item) => `${label(item)} (${item.spreadProps})`).join(", "),
      "  Props passed through a spread are not checked.",
      "",
    );
  if (report.otherLibraries.length)
    lines.push(
      `NOT IN THE ROKU REGISTRY (not checked, ${report.otherLibraries.length}): ${report.otherLibraries.join(", ")}`,
      "  JavaScript-only libraries work unchanged; one with Android or iOS code needs a Roku version (the build names it).",
      "",
    );
  lines.push("Limits of this audit:", ...report.limits.map((text) => `  - ${text}`));
  return lines.join("\n");
}
