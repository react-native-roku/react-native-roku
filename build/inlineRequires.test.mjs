import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { buildRokuReactModules } from "./frontend.mjs";

function project(t, files) {
  const directory = mkdtempSync(join(tmpdir(), "roku-inline-requires-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files)) writeFileSync(join(directory, name), source);
  return {
    absWorkingDir: directory,
    entryPoints: ["entry.tsx"],
    outfile: join(directory, "bundle.js"),
    bundle: true,
    write: false,
    format: "cjs",
    jsx: "automatic",
    external: ["react/jsx-runtime"],
  };
}

async function load(configuration, inlineRequires) {
  const result = await buildRokuReactModules(configuration, { partition: false, inlineRequires });
  const context = { effects: [], require: () => ({ jsx: (tag) => tag }) };
  runInNewContext(result.outputFiles[0].text, context);
  return { context, inputs: Object.keys(result.metafile.inputs) };
}

test("bound imports wait for a read while bare imports run in source order", async (t) => {
  const configuration = project(t, {
    "entry.tsx": `
      import "./before";
      import first, { read, Panel } from "./bound";
      import * as same from "./bound";
      import { fromOther } from "./other";
      import "./after";
      const {flag} = require("./dependency.cjs");
      require("./bare.cjs");
      globalThis.effects.push("entry");
      globalThis.display = () => [first, read(), <Panel></Panel>, same.Panel, fromOther(), flag];
    `,
    "before.ts": 'globalThis.effects.push("before");',
    "bound.ts": `
      globalThis.effects.push("bound");
      export default 42;
      export const Panel = "panel";
      export function read() { "use strict"; return this === undefined; }
    `,
    "after.ts": 'globalThis.effects.push("after");',
    "other.ts": 'import {Panel} from "./bound"; export function fromOther() { return Panel; }',
    "dependency.cjs": 'globalThis.effects.push("binding require"); exports.flag = true;',
    "bare.cjs": 'globalThis.effects.push("bare require");',
  });
  const control = await load(configuration, false);
  const trial = await load(configuration, true);
  assert.deepEqual(
    [...control.context.effects],
    ["before", "bound", "after", "binding require", "bare require", "entry"],
  );
  assert.deepEqual([...trial.context.effects], ["before", "after", "bare require", "entry"]);
  assert.deepEqual([...trial.context.display()], [42, true, "panel", "panel", "panel", true]);
  assert.deepEqual([...trial.context.display()], [...control.context.display()]);
  assert.deepEqual(
    [...trial.context.effects],
    ["before", "after", "bare require", "entry", "bound", "binding require"],
  );
  assert.equal(trial.inputs.filter((path) => path.startsWith("roku-inline-require:")).length, 2);
});

test("an inline require cycle can read an initialized export and then a live binding", async (t) => {
  const configuration = project(t, {
    "entry.tsx": `
      import { inspect, advance } from "./a";
      globalThis.display = () => inspect();
      globalThis.step = () => advance();
    `,
    "a.ts": `
      import { read, deferred } from "./b";
      globalThis.effects.push("a");
      export let token = "first";
      export function inspect() { return [firstRead, deferred()]; }
      export function advance() { token = "second"; }
      const firstRead = read();
    `,
    "b.ts": `
      import { token } from "./a";
      globalThis.effects.push("b");
      export function read() { return token; }
      export function deferred() { return token; }
    `,
  });
  const { context } = await load(configuration, true);
  assert.deepEqual([...context.effects], []);
  assert.deepEqual([...context.display()], ["first", "first"]);
  assert.deepEqual([...context.effects], ["a", "b"]);
  context.step();
  assert.deepEqual([...context.display()], ["first", "second"]);
});

test("esbuild still validates a named import on a deferred module", async (t) => {
  const configuration = project(t, {
    "entry.tsx": 'import {missing} from "./target"; globalThis.read = () => missing;',
    "target.ts": "export const available = true;",
  });
  await assert.rejects(load(configuration, true), /No matching export.*missing/);
});

test("deferred module names are stable when the same app moves", async (t) => {
  const files = {
    "entry.tsx": 'import { label } from "./target"; globalThis.read = () => label;',
    "target.ts": 'globalThis.effects.push("target"); export const label = "first";',
  };
  const first = await buildRokuReactModules(project(t, files), {
    partition: false,
    inlineRequires: true,
  });
  const second = await buildRokuReactModules(project(t, files), {
    partition: false,
    inlineRequires: true,
  });
  assert.equal(first.outputFiles[0].text, second.outputFiles[0].text);
});

test("the optional pass uses the frontend plugin's loader for JSX in JavaScript", async (t) => {
  const configuration = project(t, {
    "entry.tsx": 'import { Piece } from "./component.js"; globalThis.display = () => Piece();',
    "component.js": 'import { Panel } from "./panel.js"; export const Piece = () => <Panel />;',
    "panel.js": 'export const Panel = "panel";',
  });
  configuration.plugins = [
    {
      name: "jsx-in-javascript",
      setup({ initialOptions }) {
        initialOptions.loader = { ".js": "jsx" };
      },
    },
  ];
  const control = await load(configuration, false);
  const trial = await load(configuration, true);
  assert.equal(control.context.display(), "panel");
  assert.equal(trial.context.display(), "panel");
  assert.equal(trial.inputs.filter((path) => path.startsWith("roku-inline-require:")).length, 2);
});

test("a deferred .mjs import keeps Node default interop for a CommonJS package proxy", async (t) => {
  const configuration = project(t, {
    "entry.tsx": `
      import activate from "./proxy.mjs";
      import middleware from "./core.cjs";
      globalThis.display = () => [activate(), middleware()];
    `,
    "proxy.mjs": 'import namespace from "./core.cjs"; export default namespace.default;',
    "core.cjs": `
      globalThis.effects.push("middleware");
      Object.defineProperty(exports, "__esModule", { value: true });
      exports.default = () => "middleware";
    `,
  });
  const control = await load(configuration, false);
  const trial = await load(configuration, true);
  assert.deepEqual([...trial.context.effects], []);
  assert.deepEqual([...control.context.display()], ["middleware", "middleware"]);
  assert.deepEqual([...trial.context.display()], ["middleware", "middleware"]);
  assert.deepEqual([...trial.context.effects], ["middleware"]);
});
