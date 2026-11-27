// Host timing of text layout under the interpreter (`node --jitless`), with
// synthetic additive widths so only the JavaScript cost shows. It bundles the
// text layout of a checkout, so an older commit can be measured by passing its
// directory (it needs this package's node_modules for esbuild):
//
//   node benchmarks/text-layout/paragraph-cost.mjs [--root=<checkout>]
//
// Prints, as JSON: the median cost of laying out 48 unique one-line row
// titles once each (every layout misses), the cost of laying out the shelf
// benchmark's 212-character title again and again (a hit once cached), and
// the width reads the 48 rows needed.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const rootArg = process.argv.find((arg) => arg.startsWith("--root="));
const root = resolve(rootArg ? rootArg.slice(7) : join(here, "../.."));
const cacheFile = join(root, "src/layout/paragraphCache.ts");

const entry = `
import { layoutText } from ${JSON.stringify(join(root, "src/layout/textLayout.ts"))};
${existsSync(cacheFile) ? `import { ParagraphLayoutCache } from ${JSON.stringify(cacheFile)};` : "const ParagraphLayoutCache = undefined;"}
const long = "Selected Card 2 · " + "A feature-length selection with an extended catalog description. ".repeat(3).trim();
let widthCalls = 0;
// A fresh cache per font, like a newly prepared font.
const fresh = () => ({
  lineHeight: 40,
  paragraphs: ParagraphLayoutCache ? new ParagraphLayoutCache() : undefined,
  width(text) {
    widthCalls++;
    let width = 0;
    for (let index = 0; index < text.length; index++) width += 7 + ((text.charCodeAt(index) * 7) % 11);
    return width;
  },
});
const style = { fontSize: 30 };
const samples = [];
for (let rep = 0; rep < 300; rep++) {
  const metrics = fresh();
  const titles = Array.from({ length: 48 }, (_, row) => "Row " + row + " · title " + rep + " of an image catalog card");
  const start = performance.now();
  for (const title of titles) layoutText(title, style, metrics, 600, 0);
  samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
const metrics = fresh();
for (let index = 0; index < 5; index++) layoutText(long, style, metrics, 1050, 0);
const start = performance.now();
for (let index = 0; index < 2000; index++) layoutText(long, style, metrics, 1050, 0);
const hit = (performance.now() - start) / 2000;
const before = widthCalls;
const rows = fresh();
for (let row = 0; row < 48; row++) layoutText("Row " + row + " · title of an image catalog card", style, rows, 600, 0);
console.log(JSON.stringify({
  missPerTitleMs: +(samples[150] / 48).toFixed(4),
  repeatedLongTitleMs: +hit.toFixed(5),
  widthReadsFor48Rows: widthCalls - before,
}));
`;
const directory = mkdtempSync(join(tmpdir(), "paragraph-cost-"));
const output = join(directory, "bundle.mjs");
await build({
  stdin: { contents: entry, resolveDir: root, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  target: "es2020",
  outfile: output,
  logLevel: "error",
});
writeFileSync(join(directory, "package.json"), '{"type":"module"}');
const result = spawnSync(process.execPath, ["--jitless", output], { stdio: "inherit" });
process.exit(result.status ?? 1);
