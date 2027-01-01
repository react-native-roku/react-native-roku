import { readFileSync, realpathSync } from "node:fs";
import { relative, sep } from "node:path";
import ts from "@typescript/typescript6";
import { bindingMembers, rendererImports } from "./bindingNames.mjs";
import { rangeAllowsEarlier } from "./semverRange.mjs";
import { RokuUserError } from "./errors.mjs";
import api from "./bindingAPI.json" with { type: "json" };
import entries from "./bindingImports.json" with { type: "json" };
import { resolveRokuRelative } from "./resolution.mjs";

// Follow local helpers only. Ordinary dependencies own their imports. Do
// not evaluate the package, or scan unrelated mobile code and test files.
export function bindingImportWarnings(directory, label, files, nativeFirst, peer) {
  const root = realpathSync(directory);
  const seen = new Set();
  const warnings = new Map();
  const sources = new Map();
  const newer = new Map();
  for (const path of files) {
    const file = realpathSync(path);
    const local = relative(root, file);
    if (
      local.startsWith("..") ||
      local.split(sep).includes("node_modules") ||
      seen.has(file) ||
      !/\.[cm]?[jt]sx?$/.test(file)
    )
      continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    if (typeof peer === "string") sources.set(local, source);
    if (typeof peer === "string" && source.includes("react-native-roku")) {
      for (const key of rendererImports(local, source)) {
        const [entry, name] = key.split("#");
        if (!Object.hasOwn(api.entries, entry)) continue;
        const table = api.entries[entry];
        for (const item of name === "*" ? Object.keys(table) : [name]) {
          if (!Object.hasOwn(table, item))
            throw new RokuUserError(
              `${label} (${local}) imports unknown binding name ${item} from ${entry}.`,
            );
          const { since, fields } = table[item];
          for (const [field, version] of Object.entries(fields ?? {}))
            if (rangeAllowsEarlier(peer, version)) newer.set(field, { item, entry, version });
          if (rangeAllowsEarlier(peer, since))
            throw new RokuUserError(
              `${label} (${local}) imports ${item} from ${entry}, first available in ${since}. Its renderer peer "${peer}" allows an earlier version. Raise the lower bound.`,
            );
        }
      }
    }
    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
      if (/^react-native-roku(?:\/|$)/.test(fileName) && !entries.includes(fileName)) {
        if (!warnings.has(fileName))
          warnings.set(
            fileName,
            `${label} (${local}) imports ${fileName} outside the binding level 1 contract. See docs/library-support.md.`,
          );
      } else if (fileName.startsWith(".")) {
        const next = resolveRokuRelative(path, fileName, undefined, nativeFirst);
        if (next) files.add(next);
      }
    }
  }
  if (newer.size) {
    for (const [local, source] of sources) {
      for (const field of bindingMembers(local, source)) {
        const match = newer.get(field);
        if (match)
          throw new RokuUserError(
            `${label} (${local}) uses ${match.item} field ${field} from ${match.entry}, first available in ${match.version}. Its renderer peer "${peer}" allows an earlier version. Raise the lower bound.`,
          );
      }
    }
  }
  return [...warnings.values()];
}

// Omitting the key preserves legacy packages. Writing even level 1 requires
// the first renderer that can parse it. Prefer a specific import error first.
export function checkBindingLevel(name, manifest) {
  const level = manifest["react-native-roku"]?.binding;
  const range = manifest.peerDependencies?.["react-native-roku"];
  if (level === undefined) return;
  const since = api.levels[level];
  if (rangeAllowsEarlier(range, since))
    throw new RokuUserError(
      `${name} declares binding level ${level}, first available in ${since}. Its renderer peer "${range}" allows an earlier version. Raise the lower bound.`,
    );
}
