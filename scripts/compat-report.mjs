// Usage: pnpm compat:report <minor>
// Writes compatibility/react-native/<minor>/REPORT.md.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { packageRoot } from "../build/index.mjs";
import { compatibility } from "../build/compatibility.mjs";
import { renderReport } from "./rnReport.mjs";
import { formatMarkdown, readSurface, statusPath } from "./rnSurface.mjs";

const minor = process.argv[2];
if (!/^\d+\.\d+$/.test(minor ?? "")) throw Error("Usage: compat:report <minor>");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const report = renderReport({
  surface: readSurface(packageRoot, minor),
  ledger: read(statusPath(packageRoot, minor)),
  registryModule: compatibility.modules["react-native"],
  priorities: read(resolve(packageRoot, "compatibility/react-native/priorities.json")),
});
writeFileSync(
  resolve(packageRoot, "compatibility/react-native", minor, "REPORT.md"),
  await formatMarkdown(report),
);
console.log(`Wrote compatibility/react-native/${minor}/REPORT.md`);
