// Compares the upstream versions this package follows with what npm has now.
//
// The versions a line follows are read from config/line.json and
// config/toolchain.json. The upstream facts come from npm's small endpoints:
// dist-tags and single-version manifests. Registry answers are untrusted data.
// They are read as JSON only, every value that is used must look like a version
// or a version range, and nothing is downloaded, installed or run.
//
// This file needs only Node built-ins, so a workflow can run it without
// installing dependencies. See docs/keeping-up-with-react-native.md.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { manifestPath, readLine } from "./lineManifest.mjs";

export const REPORT_SCHEMA = "react-native-roku-upstream-watch/v1";
const REGISTRY = "https://registry.npmjs.org";
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const RANGE = /^[\^~<>= ]{0,3}\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

// ---------------------------------------------------------------------------
// Versions

/**
 * Reads `0.88.1`, a release candidate such as `0.89.0-rc.5`, a react-native-tvos
 * release such as `0.88.1-0` and its prerelease form `0.89.0-0rc2`. A suffix of
 * digits only is the fork's own revision of a stable release.
 */
export function parseVersion(text) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(text));
  if (!match) throw Error(`Not a version: ${text}`);
  const suffix = match[4] ?? "";
  const revision = /^\d+$/.test(suffix) ? Number(suffix) : null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    suffix,
    revision,
    prerelease: suffix !== "" && revision === null,
    line: `${match[1]}.${match[2]}`,
  };
}

/** The `0.88` of `0.88.1`. */
export const lineOf = (version) => parseVersion(version).line;

/** Orders two lines such as `0.88` and `0.89` by their numbers, not as text. */
export function compareLines(a, b) {
  const [aMajor, aMinor] = a.split(".").map(Number);
  const [bMajor, bMinor] = b.split(".").map(Number);
  return Math.sign(aMajor - bMajor || aMinor - bMinor);
}

/** Negative when `a` is older than `b`. A prerelease is older than its release. */
export function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  for (const part of ["major", "minor", "patch"])
    if (x[part] !== y[part]) return x[part] < y[part] ? -1 : 1;
  if (x.prerelease !== y.prerelease) return x.prerelease ? -1 : 1;
  const numbers = (version) => (version.suffix.match(/\d+/g) ?? []).map(Number);
  const p = numbers(x);
  const q = numbers(y);
  for (let index = 0; index < Math.max(p.length, q.length); index++) {
    const difference = (p[index] ?? -1) - (q[index] ?? -1);
    if (difference) return difference < 0 ? -1 : 1;
  }
  return 0;
}

/** The newest of `versions` that belongs to `line`. Missing values are skipped. */
function newestInLine(line, versions, { prereleases = false } = {}) {
  let newest = null;
  for (const version of versions) {
    if (!version || lineOf(version) !== line) continue;
    if (!prereleases && parseVersion(version).prerelease) continue;
    if (!newest || compareVersions(version, newest) > 0) newest = version;
  }
  return newest;
}

/** The version a range such as `^19.3.0` starts from, or null. */
function rangeBase(range) {
  const match = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/.exec(range ?? "");
  return match ? match[0] : null;
}

// ---------------------------------------------------------------------------
// What this checkout follows

/**
 * The upstream versions a checkout is built and reviewed against. Every value
 * must be a plain version, so a damaged file fails here and not in a report.
 */
export function readPinned(root) {
  const read = (path) => JSON.parse(readFileSync(resolve(root, path), "utf8"));
  const toolchain = read("config/toolchain.json");
  // --root can also point at an older release without a manifest.
  const line = existsSync(resolve(root, manifestPath)) ? readLine(root) : null;
  const legacy = line ? null : read("compatibility/registry.json").modules?.["react-native"];
  const pinned = {
    reactNative: line?.reactNative ?? legacy?.reactNativeVersion,
    reactNativeTvos: line?.reactNativeTvos ?? legacy?.reactNativeTvosVersion,
    react: line?.react ?? toolchain.packages?.react,
    metro: line?.metro ?? toolchain.optionalPackages?.metro?.metro,
    rokuSdk: toolchain.packages?.["@roku-sdk/tooling"],
  };
  for (const [name, version] of Object.entries(pinned))
    if (typeof version !== "string" || !VERSION.test(version))
      throw Error(`The checkout names no usable ${name} version (found ${String(version)})`);
  return { line: lineOf(pinned.reactNative), ...pinned };
}

// ---------------------------------------------------------------------------
// What npm has

const packagePath = (name) => name.replace("/", "%2f");

/** A version from the registry, or null when the value is not a plain version. */
const cleanVersion = (value) => (typeof value === "string" && VERSION.test(value) ? value : null);
const cleanRange = (value) => (typeof value === "string" && RANGE.test(value) ? value : null);

/**
 * Reads the dist-tags of React Native, its TV fork, React and the Roku SDK, then the
 * manifests of the few React Native versions that matter for `pinned.line`.
 * `fetchImpl` is injectable so tests never touch the network. A source that
 * cannot be read is named in `notes` and leaves its values null.
 */
export async function fetchUpstream({ pinned, fetchImpl = fetch }) {
  const notes = [];
  const json = async (url, what) => {
    try {
      const response = await fetchImpl(url);
      if (!response.ok) throw Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      notes.push(`Could not read ${what} from npm (${error.message}).`);
      return null;
    }
  };
  const tags = async (name) => {
    const answer = await json(`${REGISTRY}/-/package/${packagePath(name)}/dist-tags`, name);
    const result = {};
    for (const [tag, version] of Object.entries(answer ?? {})) {
      const clean = cleanVersion(version);
      if (clean) result[tag] = clean;
      else notes.push(`npm gave an unusable version for ${name}@${tag}.`);
    }
    return result;
  };
  const [reactNativeTags, tvosTags, reactTags, sdkTags] = await Promise.all([
    tags("react-native"),
    tags("react-native-tvos"),
    tags("react"),
    tags("@roku-sdk/tooling"),
  ]);

  const reactNative = {
    latest: reactNativeTags.latest ?? null,
    next: reactNativeTags.next ?? null,
    lineStable: reactNativeTags[`${pinned.line}-stable`] ?? null,
  };
  // The manifests say which React and which Metro a React Native version needs.
  const wanted = [...new Set([reactNative.latest, reactNative.next].filter(Boolean))];
  const requirements = {};
  await Promise.all(
    wanted.map(async (version) => {
      const [core, metroConfig] = await Promise.all([
        json(`${REGISTRY}/react-native/${version}`, `react-native@${version}`),
        json(
          `${REGISTRY}/${packagePath("@react-native/metro-config")}/${version}`,
          `@react-native/metro-config@${version}`,
        ),
      ]);
      requirements[version] = {
        react: cleanRange(core?.peerDependencies?.react),
        metro: cleanRange(metroConfig?.dependencies?.["metro-config"]),
      };
    }),
  );

  const template = await json(`${REGISTRY}/expo-template-default/latest`, "expo-template-default");
  const templateNeeds = template?.dependencies ?? {};
  const expoTemplate = template
    ? {
        version: cleanVersion(template.version),
        expo: cleanRange(templateNeeds.expo),
        react: cleanRange(templateNeeds.react),
        reactNative: cleanRange(templateNeeds["react-native"]),
      }
    : null;

  return {
    reactNative,
    reactNativeTvos: {
      latest: tvosTags.latest ?? null,
      next: tvosTags.next ?? null,
      tags: tvosTags,
    },
    react: { latest: reactTags.latest ?? null },
    rokuSdk: { latest: sdkTags.latest ?? null },
    requirements,
    expoTemplate,
    notes,
  };
}

// ---------------------------------------------------------------------------
// What changed

/** What a React Native version needs, compared with what this package is built with. */
function needsOf(version, pinned, upstream) {
  const needs = upstream.requirements?.[version] ?? {};
  const sentences = [];
  const reactBase = rangeBase(needs.react);
  if (!reactBase) sentences.push("Its React requirement could not be read.");
  else if (lineOf(reactBase) === lineOf(pinned.react))
    sentences.push(`It stays on React ${lineOf(reactBase)} (\`${needs.react}\`).`);
  else
    sentences.push(
      `It needs React \`${needs.react}\` and this package is built with ${pinned.react}, so expect renderer work.`,
    );
  const metroBase = rangeBase(needs.metro);
  if (!metroBase) sentences.push("Its Metro requirement could not be read.");
  else if (lineOf(metroBase) === lineOf(pinned.metro))
    sentences.push(`It stays on Metro ${lineOf(metroBase)}.`);
  else
    sentences.push(
      `It needs Metro \`${needs.metro}\` and the build uses ${pinned.metro}, so expect build work.`,
    );
  return sentences;
}

/** What react-native-tvos has published for a line. */
function forkFor(line, upstream) {
  const fork = upstream.reactNativeTvos;
  const candidates = [fork.tags?.[`${line}-stable`], fork.latest, fork.next];
  const stable = newestInLine(line, candidates);
  if (stable) return `react-native-tvos has ${stable} for it.`;
  const prerelease = newestInLine(line, candidates, { prereleases: true });
  if (prerelease) return `react-native-tvos has the prerelease ${prerelease} for it.`;
  return `react-native-tvos has nothing for ${line} yet.`;
}

/**
 * Compares what the checkout follows with what npm has and returns one finding
 * for each thing that is new. No finding means the line is in step.
 */
export function findChanges(pinned, upstream) {
  const findings = [];
  const add = (id, kind, title, detail, action) =>
    findings.push({ id, kind, title, detail: detail.join(" "), action });
  const { reactNative, reactNativeTvos: fork, react, rokuSdk } = upstream;
  const line = pinned.line;

  const newestStableLine = reactNative.latest ? lineOf(reactNative.latest) : line;
  if (reactNative.latest && compareLines(newestStableLine, line) > 0)
    add(
      `react-native-${reactNative.latest}`,
      "new-line",
      `React Native ${reactNative.latest} is stable and has no line here`,
      [
        `This checkout follows ${line}.`,
        forkFor(newestStableLine, upstream),
        ...needsOf(reactNative.latest, pinned, upstream),
      ],
      `Start the ${newestStableLine} line: generate its surface, diff it against ${line} and carry the ledger forward.`,
    );

  const candidate = reactNative.next;
  const newestKnownLine = compareLines(newestStableLine, line) > 0 ? newestStableLine : line;
  if (
    candidate &&
    parseVersion(candidate).prerelease &&
    compareLines(lineOf(candidate), newestKnownLine) > 0
  )
    add(
      `react-native-${candidate}`,
      "release-candidate",
      `React Native ${candidate} is a release candidate`,
      [
        `The stable release usually follows about five weeks after the first candidate.`,
        forkFor(lineOf(candidate), upstream),
        ...needsOf(candidate, pinned, upstream),
      ],
      `Cut the ${lineOf(candidate)} line from the newest line and run its checks against ${candidate}.`,
    );

  const patch = newestInLine(line, [reactNative.lineStable, reactNative.latest]);
  if (patch && compareVersions(patch, pinned.reactNative) > 0)
    add(
      `react-native-${patch}`,
      "patch",
      `React Native ${patch} is out`,
      [`The ${line} line follows ${pinned.reactNative}.`],
      `Run the checks of the ${line} line against ${patch}. No release is needed unless one fails.`,
    );

  const forkPatch = newestInLine(line, [fork.tags?.[`${line}-stable`], fork.latest]);
  if (forkPatch && compareVersions(forkPatch, pinned.reactNativeTvos) > 0)
    add(
      `react-native-tvos-${forkPatch}`,
      "fork-patch",
      `react-native-tvos ${forkPatch} is out`,
      [`The ${line} line follows ${pinned.reactNativeTvos}.`],
      `Regenerate the ${line} surface with it and review any TV item that changed.`,
    );

  if (react.latest && compareVersions(react.latest, pinned.react) > 0) {
    const sameLine = lineOf(react.latest) === lineOf(pinned.react);
    add(
      `react-${react.latest}`,
      sameLine ? "react-patch" : "react-line",
      `React ${react.latest} is out`,
      [`This package is built and tested with ${pinned.react}.`],
      sameLine
        ? "Move the React pins to it and run the fast checks."
        : "Nothing to do until a React Native version needs it. Renderer work is likely then.",
    );
  }

  if (rokuSdk.latest && compareVersions(rokuSdk.latest, pinned.rokuSdk) > 0)
    add(
      `roku-sdk-${rokuSdk.latest}`,
      "roku-sdk",
      `Roku SDK ${rokuSdk.latest} is out`,
      [`This package is built and tested with Roku SDK ${pinned.rokuSdk}.`],
      "Qualify the new @roku-sdk package versions together.",
    );

  const template = upstream.expoTemplate;
  const templateBase = rangeBase(template?.reactNative);
  if (templateBase && compareLines(lineOf(templateBase), line) > 0)
    add(
      `expo-template-${templateBase}`,
      "expo",
      `New Expo apps start on React Native ${templateBase}`,
      [
        `The default Expo template (expo \`${template.expo ?? "unknown"}\`) uses React ${template.react ?? "unknown"}.`,
        `Such an app cannot use the ${line} line.`,
      ],
      `Ship the ${lineOf(templateBase)} line.`,
    );

  return findings;
}

// ---------------------------------------------------------------------------
// The report

/**
 * The whole result: what the checkout follows, what npm has, the findings and a
 * `key` that changes only when the findings do. The key lets a scheduled job
 * tell a new event from one it has already reported.
 */
export function buildReport({ pinned, upstream, now = new Date() }) {
  const findings = findChanges(pinned, upstream);
  return {
    schema: REPORT_SCHEMA,
    checked: now.toISOString().slice(0, 10),
    pinned,
    upstream,
    findings,
    news: findings.length > 0,
    key: findings
      .map((finding) => finding.id)
      .sort()
      .join(","),
    headline: findings[0]?.title ?? `In step with upstream on the ${pinned.line} line`,
  };
}

/** The report as Markdown, for a terminal, a job summary or an issue. */
export function renderReport(report) {
  const { pinned, upstream } = report;
  const cell = (pairs) =>
    pairs
      .filter(([, version]) => version)
      .map(([tag, version]) => `${version} (${tag})`)
      .join(", ") || "unknown";
  const lines = [
    `<!-- upstream-key: ${report.key} -->`,
    `# Upstream status of the ${pinned.line} line`,
    "",
    `Checked on ${report.checked}.`,
    "",
    "| Package | This checkout follows | npm has |",
    "| --- | --- | --- |",
    `| react-native | ${pinned.reactNative} | ${cell([
      ["latest", upstream.reactNative.latest],
      ["next", upstream.reactNative.next],
    ])} |`,
    `| react-native-tvos | ${pinned.reactNativeTvos} | ${cell([
      ["latest", upstream.reactNativeTvos.latest],
      ["next", upstream.reactNativeTvos.next],
    ])} |`,
    `| react | ${pinned.react} | ${cell([["latest", upstream.react.latest]])} |`,
    `| metro | ${pinned.metro} | decided by each React Native version |`,
    `| @roku-sdk/tooling | ${pinned.rokuSdk} | ${cell([["latest", upstream.rokuSdk.latest]])} |`,
    "",
  ];
  if (!report.news) lines.push("Nothing is new. The line is in step with upstream.", "");
  for (const finding of report.findings)
    lines.push(`## ${finding.title}`, "", finding.detail, "", `To do: ${finding.action}`, "");
  if (upstream.notes?.length) {
    lines.push("## Could not check", "");
    for (const note of upstream.notes) lines.push(`- ${note}`);
    lines.push("");
  }
  return lines.join("\n");
}
