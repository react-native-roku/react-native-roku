// All targets are local text. Keep npm, the build and the compiler out of this path.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const manifestPath = "config/line.json";
const version =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*))?$/;
const lineOf = (value) => value.split(".").slice(0, 2).join(".");

function validate(name, value) {
  if (typeof value !== "string" || !version.test(value))
    throw Error(`${manifestPath}: expected an exact ${name} version, found ${value}`);
}

function validated(pins) {
  for (const key of [
    "reactNative",
    "reactNativeTvos",
    "react",
    "reactTypes",
    "reactReconciler",
    "scheduler",
    "metro",
    "reactNativeTooling",
  ])
    validate(key, pins[key]);
  if (typeof pins.expoSdk !== "string" || !/^[1-9]\d*$/.test(pins.expoSdk))
    throw Error(`${manifestPath}: expected an Expo SDK number`);
  // Warnings and their tests read React as three numbers, so a suffix written
  // there could not be read back.
  for (const key of ["react", "reactTypes"])
    if (pins[key].includes("-"))
      throw Error(`${manifestPath}: expected a stable ${key} version, found ${pins[key]}`);
  for (const key of ["reactNative", "reactNativeTvos", "reactNativeTooling"])
    if (lineOf(pins[key]) !== pins.line)
      throw Error(`${manifestPath}: ${key} ${pins[key]} does not belong to line ${pins.line}`);
  if (!pins.reactNativeTvos.includes("-") || pins.reactNativeTvos === pins.reactNative)
    throw Error(`${manifestPath}: expected a distinct TV fork revision`);
  return pins;
}

export function readLine(root) {
  return validated(JSON.parse(readFileSync(resolve(root, manifestPath), "utf8")));
}

function nextLine(current, reactNative, overrides) {
  validate("reactNative", reactNative);
  const line = lineOf(reactNative);
  const pins = { ...current, line, reactNative };
  if (reactNative !== current.reactNative) {
    pins.reactNativeTooling = reactNative;
    if (!reactNative.includes("-")) pins.reactNativeTvos = reactNative + "-0";
    else if (current.line !== line && !overrides.reactNativeTvos)
      throw Error("Supply --tvos with the matching TV prerelease for a new line");
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(current, key) || ["line", "reactNative"].includes(key))
      throw Error(`Unknown version override: ${key}`);
    pins[key] = value;
  }
  return validated(pins);
}

// The first capture marks the exact text owned by the line. Count repeated
// targets so a missing or ambiguous marker stops the whole edit before writing.
const field = (key, name, count = 1) => [key, new RegExp(`"${name}"\\s*:\\s*"([^"]*)"`), count];
const react = [
  field("react", "react"),
  field("reactReconciler", "react-reconciler"),
  field("scheduler", "scheduler"),
];
const platform = [
  ["major", /major: (\d+),/],
  ["minor", /minor: (\d+),/],
  ["patch", /patch: (\d+),/],
  ["prerelease", /prerelease: (null|"[^"]*")/],
];
const reactTypes = field("reactTypes", "@types/react");
const renderer = ["line", /"react-native-roku": "(\d+\.\d+)\./];
const reactWarning = ["react", /will use the renderer's React ([\d.]+\d)\./];
const targets = {
  "package.json": [
    ["line", /"version": "(\d+\.\d+)\./],
    field("publishTag", "tag"),
    ["line", /"compatibility\/react-native\/([^/]+)\/status.json"/],
    ...react,
    field("reactNativeTooling", "@react-native/normalize-colors"),
    reactTypes,
  ],
  "config/toolchain.json": [
    ...react,
    field("metro", "metro"),
    field("metro", "metro-config"),
    field("reactNativeTooling", "@react-native/metro-config"),
    field("reactNativeTooling", "@react-native/metro-babel-transformer"),
    field("reactNativeTooling", "@react-native/babel-preset"),
    ["reactNativeTvos", /"react-native": "npm:react-native-tvos@([^"]+)"/],
  ],
  "config/release.json": [
    field("distTag", "distTag"),
    ["line", /The ([\d.]+)\.x line supports React Native/],
    ["line", /The [\d.]+\.x line supports React Native ([\d.]+) and/],
  ],
  "compatibility/registry.json": [
    field("reactNativeTvos", "version"),
    field("reactNative", "reactNativeVersion"),
    field("reactNativeTvos", "reactNativeTvosVersion"),
    field("reactNative", "reactNativeReference", 2),
    ["reactNative", /Reports (\S+) through Platform.constants.reactNativeVersion/],
    ["line", /The (\S+) status ledger records/],
    ["line", /See compatibility\/react-native\/([^/]+)\/status.json/],
  ],
  "examples/hello-roku/package.template.json": [renderer, field("react", "react"), reactTypes],
  "benchmarks/shelf/react/package.json": [field("react", "react"), reactTypes],
  "src/react-native/environment.ts": platform,
  "src/react-native/platformFacts.test.ts": platform,
  "src/react-native/utilities.test.ts": [
    ["reactNative", /ReactNativeVersion\.getVersionString\(\)\)\.toBe\("([^"]+)"\)/],
    ["versionExpression", /ReactNativeVersion\.getVersionString\(\)\)\.toBe\((`.*`)\)/],
  ],
  "src/react-native/privateImports/privateImports.test.ts": [
    ["reactNative", /expect\(version\)\.toBe\("([^"]+)"\)/],
  ],
  "src/node/react-dom.cjs": [["react", /version: "([^"]+)"/]],
  "scripts/qualify-consumer.mjs": [["react", /react: "([^"]+)"/], reactTypes],
  "scripts/check-starter.mjs": [
    ["line", /archive \|\| \["rn-([^"]+)"/],
    ["line", /Supply rn-([^,]+), next/],
  ],
  ".github/workflows/nightly.yml": [["line", /channel: \[rn-([^,]+), next\]/]],
  "build/metroFrontend.test.mjs": [
    ["reactNative", /^  check\("react-native", "([^"]+)"\);/m],
    ["reactNativeTvos", /^  check\("react-native-tvos", "([^"]+)"\);/m],
    ["reactNativeTvos", /=> check\("another-package", "([^"]+)"\)/],
    ["reactNative", /=> check\("react-native-tvos", "([^"]+)"\)/],
    ["reactNativeTvos", /=> check\("react-native", "([^"]+-[^"]+)"\)/],
    ["nextPatch", /=> check\("react-native", "([\d.]+)"\)/],
  ],
  "build/release.test.mjs": [["line", /\? \["next"\] : \["rn-([^"]+)"\]/]],
  "build/dependencies.test.mjs": [
    reactWarning,
    ["react", /JSON.stringify\(\{ name: "react", version \}\)\);\s+set\("([^"]+)"\)/],
    ["reactPatch", /set\("([^"]+)"\);\s+assert.deepEqual\(appReactSelection.*\s+set\("19\.2\.12"/],
    ["reactPattern", /React 19\\.2\\.3\.\*React ([\d\\.]+)\.\*rendererReact/],
  ],
  "build/project.test.mjs": [reactWarning, ["react", /built for React ([^,]+), so update/]],
  "build/add.test.mjs": [
    ["reactPattern", /React ([\d\\.]+); this app uses/],
    ["reactTypes", /devDependencies\["@types\/react"\], "([^"]+)"/],
  ],
  "docs/maintenance.md": [
    ["line", /and `([\d.]+)\.x` supports React Native/],
    ["line", /and `[\d.]+\.x` supports React Native ([\d.]+)\. The/],
    ["line", /`rn-([\d.]+)`\. Published prereleases/],
  ],
  "docs/examples.md": [
    ["line", /For React Native ([\d.]+) run/],
    ["line", /react-native-roku@rn-([\d.]+) add/],
  ],
  "docs/stable-release.md": [
    ["line", /entire release\. The (\S+) line/],
    ["reactNative", /targets React Native (\S+) and/],
    ["reactNativeTvos", /and react-native-tvos (\S+)\. A stable/],
    ["line", /For a stable (\S+) patch/],
    ["line", /default channel is `rn-([\d.]+)`/],
  ],
  "docs/api-stability.md": [
    ["line", /The (\S+) renderer is pinned/],
    ["react", /renderer is pinned to React (\S+)\./],
    ["line", /\(`rn-0\.86` or `rn-([\d.]+)`\)/],
  ],
  "docs/compatibility.md": [
    ["line", /compatibility\/react-native\/([^/]+)\/status.json/],
    ["line", /Native (\S+) has a status/],
    ["line", /Every reviewed export of React Native (\S+) resolves/],
    ["reactNative", /`reactNativeVersion` \(([^)]+)\)/],
    ["reactNative", /reports ([^,]+), `RootTagContext`/],
  ],
  "docs/getting-started.md": [
    ["line", /The (\S+) cohort uses React/],
    ["react", /cohort uses React ([^,]+),/],
    ["reactReconciler", /reconciler ([^,]+), Yoga/],
    ["reactNative", /keep `react-native@([^`]+)`/],
    ["reactNativeTvos", /install `react-native-tvos@([^`]+)`/],
    ["line", /@rn-([\d.]+)` for stable React Native/],
    ["line", /for stable React Native (\S+) projects/],
    ["expoSdk", /An Expo SDK (\d+) app with React Native/],
    ["line", /app with React Native\s+([\d.]+) and React/],
    ["reactLine", /and React ([\d.]+) uses `react-native-roku@rn-/],
    ["line", /uses `react-native-roku@rn-([\d.]+)`\. The Expo SDK/],
    ["reactLine", /its bundled React ([\d.]+) and reports/],
  ],
  "docs/upgrading.md": [
    ["line", /^## React Native ([\d.]+)\n\nInstall/m],
    ["line", /Install `react-native-roku@rn-([\d.]+)` for a/],
    ["line", /for a React Native ([\d.]+) app\. The/],
    ["reactNative", /reviewed sources are React Native (\S+) and/],
    ["reactNativeTvos", /and react-native-tvos (\S+)\. The/],
    ["reactLine", /renderer uses React ([\d.]+)\. If/],
    ["line", /([\d.]+) builds use `rn-/],
    ["line", /builds use `rn-([\d.]+)`/],
    ["line", /Use `pnpm add react-native-roku@rn-([\d.]+)`/],
    ["line", /add react-native-roku@rn-[\d.]+` for React Native ([\d.]+)\. Use/],
  ],
  "README.md": [
    ["line", /Build with React Native ([\d.]+)/],
    ["line", /Use `rn-([\d.]+)` to stay/],
    ["line", /to stay on the ([\d.]+) line/],
    ["line", /For React Native ([\d.]+) apps, install/],
    ["line", /@rn-([\d.]+)`\. The 0.86 line/],
    ["react", /pinned React (\S+) for/],
    ["line", /version\. Use `react-native-roku@rn-([\d.]+)` for/],
    ["line", /React Native ([\d.]+) and React [\d.]+\. Use/],
    ["reactLine", /React Native [\d.]+ and React ([\d.]+)\. Use/],
    ["line", /Runs React Native ([\d.]+) apps on Roku/],
  ],
};

// Never retarget a release, an observation, or another line's ledger. The
// generated compatibility block in README.md belongs to compat:docs.
const history = [
  "benchmarks/navigation/results",
  "compatibility/device-records",
  "compatibility/react-native",
  "docs/releases",
];
export const lineFiles = Object.keys(targets);

// A new example or test app with its own pin is the usual forgotten number, so
// every package manifest follows the line or is listed here with the reason.
export const otherLines = {
  "examples/focus-scroll/package.template.json": "still an example of the 0.86 line",
  "examples/native-stack/package.template.json": "still an example of the 0.86 line",
  "examples/router-stack/package.template.json": "still an example of the 0.86 line",
};
const manifestNames = ["package.json", "package.template.json"];
const packageKeys = {
  react: "react",
  "@types/react": "reactTypes",
  "react-reconciler": "reactReconciler",
  scheduler: "scheduler",
  metro: "metro",
  "metro-config": "metro",
};

function manifests(root, folder = "") {
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.name.startsWith(".") || ["node_modules", "dist"].includes(entry.name)) return [];
    if (history.includes(file)) return [];
    if (entry.isDirectory()) return manifests(root, file);
    return manifestNames.includes(entry.name) ? [file] : [];
  });
}

function pinKey(name, value) {
  if (name === "react-native")
    return value.startsWith("npm:react-native-tvos@") ? "reactNativeTvos" : "reactNative";
  if (name === "react-native-tvos") return "reactNativeTvos";
  if (name.startsWith("@react-native/")) return "reactNativeTooling";
  return Object.hasOwn(packageKeys, name) ? packageKeys[name] : null;
}

// Exact versions, with or without a range mark. Paths, tags and wider ranges are
// not copies of a version.
const pinned = /^(?:npm:react-native-tvos@)?[~^]?(\d+\.\d+\.\d+(?:-[\w.-]+)?)$/;

function strayPins(root, pins) {
  return manifests(root)
    .filter((file) => !Object.hasOwn(otherLines, file))
    .flatMap((file) => {
      const source = readFileSync(resolve(root, file), "utf8");
      const manifest = JSON.parse(source);
      const sections = ["dependencies", "devDependencies", "peerDependencies", "overrides"];
      return sections.flatMap((section) =>
        Object.entries(manifest[section] ?? {}).flatMap(([name, value]) => {
          const key = pinKey(name, String(value));
          const found = pinned.exec(value)?.[1];
          if (!key || !found || found === pins[key]) return [];
          const at = source.indexOf(`"${name}"`, source.indexOf(`"${section}"`));
          const line = source.slice(0, at).split("\n").length;
          return [`${file}:${line}: ${key} expected ${pins[key]}, found ${found}`];
        }),
      );
    });
}

function values(pins) {
  const [, major, minor, patch, suffix] = version.exec(pins.reactNative);
  const [, reactMajor, reactMinor, reactPatch] = version.exec(pins.react);
  return {
    ...pins,
    major,
    minor,
    patch,
    prerelease: JSON.stringify(suffix ?? null),
    versionExpression: suffix
      ? "`${major}.${minor}.${patch}-${prerelease}`"
      : "`${major}.${minor}.${patch}`",
    distTag: `rn-${pins.line}`,
    publishTag: `rn-${pins.line}`,
    nextPatch: `${pins.line}.${Number(patch) + 1}`,
    reactLine: lineOf(pins.react),
    reactPattern: pins.react.replaceAll(".", "\\."),
    reactPatch: `${reactMajor}.${reactMinor}.${Number(reactPatch) + 1}`,
  };
}

// Work from the original offsets so adjacent targets and different-length
// replacements cannot affect each other. Do not reformat unrelated content.
function plan(root, pins) {
  const expected = values(pins);
  const issues = [];
  const edits = new Map();
  const mismatches = [];
  for (const file of lineFiles) {
    try {
      const source = readFileSync(resolve(root, file), "utf8");
      const changes = [];
      for (const [key, pattern, count = 1] of targets[file]) {
        const matches = [...source.matchAll(new RegExp(pattern, pattern.flags + "gd"))];
        if (matches.length !== count) {
          issues.push(`${file}:1: expected ${count} marker(s) for ${key}, found ${matches.length}`);
          continue;
        }
        for (const match of matches) {
          const [start, end] = match.indices[1];
          // The owner can choose latest. The prerelease channel belongs to release:stable.
          if (key === "publishTag" && ["next", "latest"].includes(match[1])) continue;
          if (key === "distTag" && match[1] === "latest") continue;
          if (match[1] === expected[key]) continue;
          const line = source.slice(0, start).split("\n").length;
          mismatches.push(`${file}:${line}: ${key} expected ${expected[key]}, found ${match[1]}`);
          changes.push({ start, end, value: expected[key] });
        }
      }
      let text = source;
      for (const { start, end, value } of changes.sort((a, b) => b.start - a.start))
        text = text.slice(0, start) + value + text.slice(end);
      if (file.endsWith(".json")) JSON.parse(text);
      if (text !== source) edits.set(file, text);
    } catch (error) {
      issues.push(`${file}:1: ${error.message}`);
    }
  }
  return { issues, edits, mismatches };
}

export function checkLine(root) {
  const pins = readLine(root);
  const { issues, mismatches } = plan(root, pins);
  // A marked copy is already reported above; a stray one is any other.
  const found = [...issues, ...mismatches];
  const places = new Set(found.map((issue) => issue.split(" ")[0]));
  return [...found, ...strayPins(root, pins).filter((pin) => !places.has(pin.split(" ")[0]))];
}

export function setLine(root, reactNative, overrides = {}) {
  const current = readLine(root);
  const pins = nextLine(current, reactNative, overrides);
  const { issues, edits } = plan(root, pins);
  if (issues.length) throw Error(issues.join("\n"));
  if (JSON.stringify(current) !== JSON.stringify(pins))
    edits.set(manifestPath, JSON.stringify(pins, null, 2) + "\n");
  for (const [file, text] of edits) writeFileSync(resolve(root, file), text);
  return [...edits.keys()];
}
