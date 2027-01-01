import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { packageRoot } from "./index.mjs";
import { loadBinding } from "react-native-roku/testing/binding";

test("a library owner can test a TypeScript factory and its cleanup with no TV", async (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "test-binding-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(
    resolve(root, "package.json"),
    JSON.stringify({
      name: "@example/session",
      version: "1.0.0",
      "react-native-roku": {
        binding: 1,
        nativeModules: { Session: "./session.ts" },
        nativeComponents: { SessionView: "./view.tsx" },
      },
    }),
  );
  writeFileSync(
    resolve(root, "session.ts"),
    `
    export default (host: {read:()=>string,close:()=>void}) => ({
      current: host.read, dispose: host.close
    });
  `,
  );
  writeFileSync(resolve(root, "view.tsx"), "export default () => () => null;");
  const { modules, components } = loadBinding(root);
  let closed = false;
  const value = modules.Session({
    read: () => "sample",
    close: () => {
      closed = true;
    },
  });
  assert.equal(value.current(), "sample");
  value.dispose();
  assert.equal(closed, true);
  assert.equal(components.SessionView()(), null);
  writeFileSync(resolve(root, "view.tsx"), "export default 42;");
  assert.throws(() => loadBinding(root), /SessionView must export a default factory/);
});

test("testing rejects missing factories and paths outside the library", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "test-binding-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const manifest = (pkg) => writeFileSync(resolve(root, "package.json"), JSON.stringify(pkg));
  manifest({ name: "sample", version: "1.0.0" });
  assert.throws(() => loadBinding(root), /No native factories/);
  manifest({ name: "../outside" });
  assert.throws(() => loadBinding(root), /named package/);
});

test("the binding guide's factory, package fields and Node test work together", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "test-binding-guide-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const guide = readFileSync(resolve(packageRoot, "docs/add-roku-support.md"), "utf8");
  const snippets = Object.fromEntries(
    [...guide.matchAll(/^```(tsx|js|json)\n([\s\S]*?)^```/gm)].map(([, language, text]) => [
      language,
      text,
    ]),
  );
  const manifest = JSON.parse(snippets.json);
  const file = Object.values(manifest["react-native-roku"].nativeComponents)[0];
  mkdirSync(resolve(root, "roku"));
  mkdirSync(resolve(root, "node_modules"));
  symlinkSync(
    resolve(packageRoot, "node_modules/react"),
    resolve(root, "node_modules/react"),
    "junction",
  );
  symlinkSync(packageRoot, resolve(root, "node_modules/react-native-roku"), "junction");
  writeFileSync(
    resolve(root, "package.json"),
    JSON.stringify({ ...manifest, name: "guide", version: "1.0.0" }),
  );
  writeFileSync(resolve(root, file), snippets.tsx);
  writeFileSync(resolve(root, "roku.test.mjs"), snippets.js);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  execFileSync(process.execPath, ["--test", "roku.test.mjs"], { cwd: root, env });
});
