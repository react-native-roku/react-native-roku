import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const target = fileURLToPath(new URL("../src/services/vendor/intlEnglish/", import.meta.url));
const numberFormat = "@formatjs/intl-numberformat";
const dateTimeFormat = "@formatjs/intl-datetimeformat";
const files = {
  "numberFormat.js": require.resolve(`${numberFormat}/polyfill.js`),
  "numberFormatEnglish.js": require.resolve(`${numberFormat}/locale-data/en.js`),
  "dateTimeFormat.js": require.resolve(`${dateTimeFormat}/polyfill.js`),
  "dateTimeFormatEnglish.js": require.resolve(`${dateTimeFormat}/locale-data/en.js`),
  "goldenTimeZones.js": require.resolve(`${dateTimeFormat}/add-golden-tz.js`),
  "LICENSE.md": join(dirname(require.resolve(dateTimeFormat)), "LICENSE.md"),
};

const [mode, ...rest] = process.argv.slice(2);
if (rest.length || !["--check", "--write"].includes(mode))
  throw Error("Usage: node scripts/vendor-intl-english.mjs --check|--write");

const numberLicense = join(dirname(require.resolve(numberFormat)), "LICENSE.md");
if (readFileSync(numberLicense, "utf8") !== readFileSync(files["LICENSE.md"], "utf8")) {
  throw Error("Review the NumberFormat and DateTimeFormat licenses before updating");
}
if (mode === "--write") mkdirSync(target, { recursive: true });
for (const [name, upstream] of Object.entries(files)) {
  const source = readFileSync(upstream, "utf8").replace(
    /\n\/\/# sourceMappingURL=[^\n]+\n?$/,
    "\n",
  );
  const output = source.endsWith("\n") ? source : source + "\n";
  const destination = join(target, name);
  if (mode === "--write") writeFileSync(destination, output);
  else if (readFileSync(destination, "utf8") !== output)
    throw Error(`Update the vendored FormatJS file ${name} using --write`);
}
