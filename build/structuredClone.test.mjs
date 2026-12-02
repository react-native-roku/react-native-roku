import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { packageRoot } from "./index.mjs";
import { prepareRokuProject } from "./project.mjs";
import { buildRenderHarness, renderApplication } from "../scripts/hostRender.mjs";

test("the Roku production bundle installs structuredClone before evaluating the app entry", async (t) => {
  const parent = join(packageRoot, ".local");
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, "structured-clone-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "node_modules"));
  symlinkSync(packageRoot, join(root, "node_modules/react-native-roku"), "dir");
  writeFileSync(join(root, "roku.config.json"), JSON.stringify({ name: "App", entry: "App.tsx" }));
  writeFileSync(
    join(root, "App.tsx"),
    `
    import {Text} from "react-native";
    const item = { label: "ready" };
    const copy = structuredClone(new Map([[item, item]]));
    const key = [...copy.keys()][0];
    if (key === item || copy.get(key) !== key) throw Error("incorrect startup clone");
    export default function App() { return <Text>{key.label}</Text>; }
  `,
  );
  const { generated } = await prepareRokuProject(root, { profile: "production" });
  const application = join(generated, "device-environment.mjs");
  writeFileSync(
    application,
    'delete globalThis.structuredClone; export {mountApplication} from "./application.mjs";',
  );
  const harness = join(root, "harness.mjs");
  await buildRenderHarness(root, harness);
  const result = renderApplication(root, { application, harness }, [root]);
  assert.equal(result.status, "ok", JSON.stringify(result));
  assert.equal(result.appText, true);
});
