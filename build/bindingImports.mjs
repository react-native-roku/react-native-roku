import { readFileSync, realpathSync } from "node:fs";
import { relative, sep } from "node:path";
import ts from "@typescript/typescript6";
import { rendererImports } from "./bindingNames.mjs";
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
    if (peer && source.includes("react-native-roku")) {
      for (const key of rendererImports(local, source)) {
        const [entry, name] = key.split("#");
        if (!Object.hasOwn(api.entries, entry)) continue;
        const table = api.entries[entry];
        for (const item of name === "*" ? Object.keys(table) : [name]) {
          if (!Object.hasOwn(table, item))
            throw new RokuUserError(
              `${label} (${local}) imports unknown binding name ${item} from ${entry}.`,
            );
          const { since } = table[item];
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
  return [...warnings.values()];
}
