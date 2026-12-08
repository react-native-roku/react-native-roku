// Usage: pnpm compat:docs [--check]
//
// Rewrites the generated parts of the documentation: the status line and the
// "What works on a Roku" block of README.md (between their markers) and
// docs/compatibility-matrix.md. With --check (pnpm check:compat-readme, part of
// check:fast) it writes nothing and fails when either is out of date.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { packageRoot } from "../build/index.mjs";
import { applyReadme, loadDocsData, renderMatrix } from "./rnDocs.mjs";
import { formatMarkdown } from "./rnSurface.mjs";

const check = process.argv.includes("--check");
const data = loadDocsData(packageRoot);
const files = {
  "README.md": await formatMarkdown(
    applyReadme(readFileSync(resolve(packageRoot, "README.md"), "utf8"), data),
  ),
  "docs/compatibility-matrix.md": await formatMarkdown(renderMatrix(data)),
};
const stale = [];
for (const [path, text] of Object.entries(files)) {
  const current = (() => {
    try {
      return readFileSync(resolve(packageRoot, path), "utf8");
    } catch {
      return null;
    }
  })();
  if (current === text) continue;
  stale.push(path);
  if (!check) writeFileSync(resolve(packageRoot, path), text);
}
if (check && stale.length) {
  console.error(
    `${stale.join(" and ")} ${stale.length > 1 ? "are" : "is"} out of date. Run pnpm compat:docs and commit the result.`,
  );
  process.exit(1);
}
console.log(
  JSON.stringify({
    status: "passed",
    mode: check ? "check" : "write",
    updated: check ? [] : stale,
  }),
);
