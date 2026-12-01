// Usage: pnpm compat:diff <from minor> <to minor>
//
// Compares compatibility/react-native/<from>/surface.json with <to>/surface.json
// and writes compatibility/react-native/diffs/<from>-to-<to>.{json,md}. Removed
// and changed items name the status the <from> ledger gave them; added items
// land as unclassified. Generate a missing surface first with
// `pnpm compat:surface <react-native version>`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { packageRoot } from "../build/index.mjs";
import { diffSurfaces, renderDiffMarkdown } from "./rnDiff.mjs";
import { formatJson, formatMarkdown, readSurface, statusPath, surfacePath } from "./rnSurface.mjs";

const [from, to] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
if (!/^\d+\.\d+$/.test(from ?? "") || !/^\d+\.\d+$/.test(to ?? ""))
  throw Error("Usage: compat:diff <from minor> <to minor>, for example compat:diff 0.85 0.86");
for (const minor of [from, to])
  if (!existsSync(surfacePath(packageRoot, minor)))
    throw Error(
      `No surface for ${minor}; run pnpm compat:surface <react-native ${minor}.x version>`,
    );
const ledger = (minor) =>
  existsSync(statusPath(packageRoot, minor))
    ? JSON.parse(readFileSync(statusPath(packageRoot, minor), "utf8"))
    : null;
const diff = diffSurfaces(readSurface(packageRoot, from), readSurface(packageRoot, to), {
  from: ledger(from),
  to: ledger(to),
});
const directory = resolve(packageRoot, "compatibility/react-native/diffs");
mkdirSync(directory, { recursive: true });
writeFileSync(resolve(directory, `${from}-to-${to}.json`), await formatJson(diff));
writeFileSync(
  resolve(directory, `${from}-to-${to}.md`),
  await formatMarkdown(renderDiffMarkdown(diff)),
);
console.log(
  JSON.stringify({
    from,
    to,
    summary: diff.summary,
    typeOnlyExports: diff.typeOnlyExports,
    classifiedEntriesAffected: diff.classifiedEntriesAffected,
    warnings: diff.warnings,
  }),
);
