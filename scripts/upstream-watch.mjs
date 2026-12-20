// Usage: pnpm line:watch [--root <checkout>] [--json] [--markdown <file>] [--github-output]
//
// Prints what is new upstream for the React Native line this checkout follows:
// a new patch, a release candidate, a new stable minor, and whether React or
// Metro move with it. It reads npm only and changes nothing in the checkout.
//
//   --root <checkout>   read the followed versions from another checkout
//   --json              print the whole report as JSON, not as Markdown
//   --markdown <file>   also write the Markdown report to a file
//   --github-output     append `news`, `key` and `headline` to $GITHUB_OUTPUT
import { appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildReport, fetchUpstream, readPinned, renderReport } from "./upstreamWatch.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
};

const root = resolve(flag("--root") ?? resolve(import.meta.dirname, ".."));
const pinned = readPinned(root);
const upstream = await fetchUpstream({ pinned });
const report = buildReport({ pinned, upstream });
const markdown = renderReport(report);

const file = flag("--markdown");
if (file) writeFileSync(file, markdown);
if (args.includes("--github-output")) {
  if (!process.env.GITHUB_OUTPUT) throw Error("--github-output needs GITHUB_OUTPUT");
  // The key and headline are built from checked versions, so they hold no line breaks.
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `news=${report.news}\nkey=${report.key}\nheadline=${report.headline}\n`,
  );
}
console.log(args.includes("--json") ? JSON.stringify(report, null, 2) : markdown);
// A registry that could not be read at all is a failed run, not "nothing new".
if (!upstream.reactNative.latest) {
  console.error("npm gave no latest react-native version.");
  process.exitCode = 1;
}
