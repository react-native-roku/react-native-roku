/**
 * Whether a version satisfies a semver range, for the one place the build checks a
 * companion package's peer range (build/libraryNativeModules.mjs). It follows
 * node-semver with `includePrerelease`: a prerelease of a matching version matches
 * (2.2.0-rc.1 satisfies ^2.1.0), and an upper bound such as the 3.0.0 in ^2.1.0
 * excludes 3.0.0-rc.1. Returns undefined when the version or the range cannot be
 * read, so a caller can say nothing instead of guessing.
 */

const part = "(0|[1-9]\\d*)";
const versionPattern = new RegExp(
  `^[v=]*${part}\\.${part}\\.${part}(?:-([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?(?:\\+[0-9A-Za-z.-]+)?$`,
);

function parseVersion(text) {
  const match = versionPattern.exec(text.trim());
  if (!match) return undefined;
  return {
    numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

function compareIdentifiers(a, b) {
  const aNumber = /^\d+$/.test(a),
    bNumber = /^\d+$/.test(b);
  if (aNumber && bNumber) return Math.sign(Number(a) - Number(b));
  if (aNumber) return -1;
  if (bNumber) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareVersions(a, b) {
  for (let index = 0; index < 3; index++)
    if (a.numbers[index] !== b.numbers[index]) return a.numbers[index] < b.numbers[index] ? -1 : 1;
  if (!a.prerelease.length || !b.prerelease.length)
    return a.prerelease.length === b.prerelease.length ? 0 : a.prerelease.length ? -1 : 1;
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index++) {
    const x = a.prerelease[index],
      y = b.prerelease[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const order = compareIdentifiers(x, y);
    if (order) return order;
  }
  return 0;
}

const isWild = (text) => text === undefined || text === "" || /^[xX*]$/.test(text);
const partialPattern =
  /^[v=]*([0-9xX*]+)(?:\.([0-9xX*]+))?(?:\.([0-9xX*]+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** A partial version such as `1.2`, `1.x` or `1.2.3-rc.1`: its numbers (undefined where open) and prerelease. */
function parsePartial(text) {
  const match = partialPattern.exec(text);
  if (!match) return undefined;
  const numbers = [];
  let open = false;
  for (let index = 1; index <= 3; index++) {
    const value = match[index];
    if (open || isWild(value)) {
      open = true;
      numbers.push(undefined);
    } else if (/^(0|[1-9]\d*)$/.test(value)) numbers.push(Number(value));
    else return undefined;
  }
  return { numbers, prerelease: open ? "" : (match[4] ?? "") };
}

const make = (major, minor, patch, prerelease = "") => ({
  numbers: [major, minor, patch],
  prerelease: prerelease ? prerelease.split(".") : [],
});
const lower = (op, version) => ({ op, version });

/** The comparators for one operator and partial version, or undefined when unreadable. */
function expand(operator, text, hyphen) {
  const partial = parsePartial(text);
  if (!partial) return undefined;
  const [major, minor, patch] = partial.numbers;
  const tag = partial.prerelease;
  const zero = (value) => value ?? 0;
  const partialVersion = minor === undefined || patch === undefined;
  // With prereleases included, the lowest bound a partial version stands for is its
  // lowest prerelease, and so is the start of a hyphen range.
  const low = tag || (partialVersion || hyphen === "from" ? "0" : "");
  const floor = make(zero(major), zero(minor), zero(patch), low);
  if (major === undefined) {
    // Any version. `<*` and `>*` match nothing.
    return operator === "<" || operator === ">" ? [lower("<", make(0, 0, 0, "0"))] : [];
  }
  if (operator === "^") {
    const ceiling =
      major > 0 || minor === undefined
        ? make(major + 1, 0, 0, "0")
        : minor > 0 || patch === undefined
          ? make(0, minor + 1, 0, "0")
          : make(0, 0, patch + 1, "0");
    return [lower(">=", floor), lower("<", ceiling)];
  }
  if (operator === "~")
    return [
      lower(">=", floor),
      lower("<", minor === undefined ? make(major + 1, 0, 0, "0") : make(major, minor + 1, 0, "0")),
    ];
  const next = () =>
    minor === undefined ? make(major + 1, 0, 0, "0") : make(major, minor + 1, 0, "0");
  if (operator === "" || operator === "=")
    return partialVersion ? [lower(">=", floor), lower("<", next())] : [lower("=", floor)];
  if (operator === ">") return partialVersion ? [lower(">=", next())] : [lower(">", floor)];
  if (operator === ">=") return [lower(">=", floor)];
  if (operator === "<") return [lower("<", partialVersion ? make(...floor.numbers, "0") : floor)];
  if (operator === "<=") {
    if (partialVersion) return [lower("<", next())];
    // The end of a hyphen range takes in the prereleases of its last version.
    return hyphen === "to" && !tag
      ? [lower("<", make(major, minor, patch + 1, "0"))]
      : [lower("<=", floor)];
  }
  return undefined;
}

function parseComparatorSet(text) {
  // An empty set matches any version, as in node-semver.
  if (!text.trim()) return [];
  const tokens = text
    .replace(/\s*-\s+/g, " - ")
    .replace(/([<>=^~]+)\s+/g, "$1")
    .trim()
    .split(/\s+/);
  const comparators = [];
  for (let index = 0; index < tokens.length; index++) {
    let found;
    if (tokens[index + 1] === "-" && tokens[index + 2] !== undefined) {
      const from = expand(">=", tokens[index], "from");
      const to = expand("<=", tokens[index + 2], "to");
      if (!from || !to) return undefined;
      found = [...from, ...to];
      index += 2;
    } else {
      const match = /^(\^|~>?|[<>]=?|=)?(.*)$/.exec(tokens[index]);
      found = expand(match[1] === "~>" ? "~" : (match[1] ?? ""), match[2]);
    }
    if (!found) return undefined;
    comparators.push(...found);
  }
  return comparators;
}

const holds = (version, { op, version: bound }) => {
  const order = compareVersions(version, bound);
  return op === "="
    ? order === 0
    : op === ">"
      ? order > 0
      : op === ">="
        ? order >= 0
        : op === "<"
          ? order < 0
          : order <= 0;
};

/** True or false, or undefined when `version` or `range` is not valid semver. */
export function satisfiesRange(version, range) {
  const parsed = typeof version === "string" ? parseVersion(version) : undefined;
  if (!parsed || typeof range !== "string") return undefined;
  const sets = range.split("||").map(parseComparatorSet);
  if (sets.some((set) => !set)) return undefined;
  return sets.some((set) => set.every((comparator) => holds(parsed, comparator)));
}

// A lower bound must hold in every alternative. Keep malformed peers on
// the existing diagnostic path instead of guessing their meaning.
export function rangeAllowsEarlier(range, version) {
  if (typeof range !== "string") return undefined;
  const target = parseVersion(version);
  const sets = range.split("||").map(parseComparatorSet);
  if (!target || sets.some((set) => !set)) return undefined;
  return sets.some((set) => {
    let first = make(0, 0, 0, "0");
    for (const { op, version: bound } of set) {
      if (op === "<" || op === "<=") continue;
      let candidate = bound;
      if (op === ">") {
        const [major, minor, patch] = bound.numbers;
        candidate = bound.prerelease.length
          ? { ...bound, prerelease: [...bound.prerelease, "0"] }
          : make(major, minor, patch + 1, "0");
      }
      if (compareVersions(candidate, first) > 0) first = candidate;
    }
    return (
      compareVersions(first, target) < 0 && set.every((comparator) => holds(first, comparator))
    );
  });
}
