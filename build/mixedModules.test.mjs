import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { rokuPlugin } from "./esbuild.mjs";
import { isMixedModule } from "./mixedModules.mjs";

test("a file is mixed when it has export statements and assigns module.exports", () => {
  const assign = "module.exports = QuickCrypto;\nmodule.exports.default = QuickCrypto;\n";
  assert.equal(isMixedModule(`import a from "a";\nexport default a;\n${assign}`), true);
  assert.equal(isMixedModule(`export const x = 1;\nexports.x = 1;\n`), true);
  assert.equal(isMixedModule(`import a from "a";\n${assign}`), false);
  assert.equal(isMixedModule(`import a from "a";\nexport default a;\n`), false);
  assert.equal(isMixedModule(`const a = require("a");\n${assign}`), false);
  assert.equal(isMixedModule(`// module.exports = a;\nexport default 1;\n`), false);
  assert.equal(isMixedModule(`export default 1;\nif (module.exports === 1) x();\n`), false);
  assert.equal(
    isMixedModule(`export const module = 1;\nconst exports = {};\nexports.a = 1;\n`),
    false,
  );
});

async function run(files, entry) {
  const root = mkdtempSync(join(tmpdir(), "roku-mixed-"));
  try {
    writeFileSync(join(root, "package.json"), '{"name":"consumer","type":"module"}');
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), contents);
    }
    const result = await build({
      stdin: { contents: entry, resolveDir: root },
      bundle: true,
      write: false,
      format: "esm",
      platform: "neutral",
      plugins: [rokuPlugin({ root })],
      logLevel: "silent",
    });
    const output = join(root, "out.mjs");
    writeFileSync(output, result.outputFiles[0].text);
    return { module: await import(pathToFileURL(output).href), text: result.outputFiles[0].text };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const library = (main) => ({
  "node_modules/mixed/package.json": '{"name":"mixed","version":"1.0.0","main":"src/index.ts"}',
  "node_modules/mixed/src/index.ts": main,
  "node_modules/mixed/src/helper.ts": "export const double = (n: number): number => n * 2;\n",
});

test("a library entry with export statements and module.exports loads, as under Metro", async () => {
  // The shape of react-native-quick-crypto 1.1.10 src/index.ts.
  const { module, text } = await run(
    library(`import { double } from "./helper";
const Quick = { double, name: "quick" };
export const install = () => "installed";
export default Quick;
export * from "./helper";
module.exports = Quick;
module.exports.default = Quick;
module.exports.install = install;
`),
    `import Quick, { install, double } from "mixed";
export const result = [Quick.name, Quick.default === Quick, install(), double(2), Quick.install === install];
`,
  );
  assert.deepEqual(module.result, ["quick", true, "installed", 4, true]);
  assert.match(text, /var module\d* = typeof module\d* === "undefined"/);
});

test("a library file that imports and assigns module.exports still exports what it assigns", async () => {
  const { module } = await run(
    {
      ...library(`import { double } from "./helper";
module.exports = { twice: double, extra: 7 };
`),
    },
    `import lib, { twice, extra } from "mixed";
export const result = [twice(4), extra, typeof lib];
`,
  );
  assert.deepEqual(module.result, [8, 7, "object"]);
});

test("files that are not mixed, and application files, are left as they were", async () => {
  const { module, text } = await run(
    {
      ...library(`import { double } from "./helper";\nexport default double(21);\n`),
    },
    `import answer from "mixed";\nexport const result = answer;\n`,
  );
  assert.equal(module.result, 42);
  assert.doesNotMatch(text, /exports: \{\}/);
});

test("a CommonJS file that only mentions export syntax in a string keeps its own module", async () => {
  const { module } = await run(
    {
      "node_modules/plain/package.json": '{"name":"plain","version":"1.0.0","main":"index.js"}',
      "node_modules/plain/index.js":
        "const doc = `\nexport default 1;\n`;\nmodule.exports = { doc };\nexports.ignored = 1;\n",
    },
    `import plain from "plain";\nexport const result = plain.doc.trim();\n`,
  );
  assert.equal(module.result, "export default 1;");
});

test("published stream generators retain iteration, captured values and finally before SDK loop hoisting", async () => {
  const { module, text } = await run(
    {
      "node_modules/streams/package.json": '{"name":"streams","main":"index.js"}',
      "node_modules/streams/index.js": `
      exports.closed = [];
      exports.values = async function* (input) {
        try {
          for await (const value of input) {
            const read = () => value;
            yield await Promise.resolve(read());
          }
        } finally { exports.closed.push("closed"); }
      };
    `,
    },
    'export {values, closed} from "streams"',
  );
  assert.doesNotMatch(text, /\byield\s+await\b/);
  const stream = module.values([Promise.resolve(7), 8]);
  assert.deepEqual(await stream.next(), { value: 7, done: false });
  assert.deepEqual(await stream.return(), { value: undefined, done: true });
  assert.deepEqual(module.closed, ["closed"]);
});

test("application and workspace TypeScript generators lower before SDK loop hoisting", async () => {
  const fixture = (name) => `
    export const closed: string[] = [];
    export async function* ${name}(input: Iterable<number | Promise<number>>) {
      try {
        for await (const value of input) {
          const read = () => value;
          yield await Promise.resolve(read());
        }
      } finally {
        closed.push("closed");
      }
    }
  `;
  const { module, text } = await run(
    {
      "src/pages.ts": fixture("pages"),
      "packages/library/src/rows.ts": fixture("rows"),
    },
    'export {pages, closed as pagesClosed} from "./src/pages";\n' +
      'export {rows, closed as rowsClosed} from "./packages/library/src/rows";',
  );
  assert.doesNotMatch(text, /async function\*|\byield\s+await\b/);
  for (const [read, closed] of [
    [module.pages, module.pagesClosed],
    [module.rows, module.rowsClosed],
  ]) {
    const stream = read([Promise.resolve(7), 8]);
    assert.deepEqual(await stream.next(), { value: 7, done: false });
    assert.deepEqual(await stream.return(), { value: undefined, done: true });
    assert.deepEqual(closed, ["closed"]);
  }
});
