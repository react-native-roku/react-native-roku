import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { ensureAppLinks } from "../scripts/lab/app.mjs";
import { checkLibrary } from "./checkLibrary.mjs";
import { packageRoot } from "./index.mjs";
import { prepareRokuProject } from "./project.mjs";

// Exercise the code readers copy. The two library manifests are alternatives.
const guide = readFileSync(resolve(packageRoot, "docs/porting-a-library.md"), "utf8");
function example(path, variant = 0) {
  const snippets = [...guide.matchAll(/\*\*`([^`]+)`[^\n]*\*\*\n\n```\w+\n([\s\S]*?)\n```/g)];
  const section = snippets.filter(([, file]) => file === path)[variant];
  assert.ok(section, "Missing example for " + path);
  return section[2];
}

for (const companion of [false, true]) {
  test(
    "caption preference guide with " + (companion ? "a companion" : "a library factory"),
    async (t) => {
      const root = realpathSync(mkdtempSync(resolve(tmpdir(), "roku-guide-")));
      t.after(() => rmSync(root, { recursive: true, force: true }));
      const write = (name, data) => {
        const file = resolve(root, name);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, data);
      };
      const dependencies = {};
      function install(manifest) {
        const { name, version } = JSON.parse(manifest);
        dependencies[name] = version;
        write("node_modules/" + name + "/package.json", manifest);
        return "node_modules/" + name;
      }
      const library = install(example("library/package.json", Number(companion)));
      write(library + "/index.ts", example("library/index.ts"));
      const provider = companion ? install(example("companion/package.json")) : library;
      const file = "roku/RNCaptionPreference.ts";
      assert.throws(() => checkLibrary(resolve(root, provider)), /not a file inside/);
      write(provider + "/" + file, example(file));
      const report = checkLibrary(resolve(root, library));
      assert.deepEqual(report.nativeModules, ["RNCaptionPreference"]);
      assert.deepEqual(report.review.nativeModules, companion ? ["RNCaptionPreference"] : []);
      assert.deepEqual(checkLibrary(resolve(root, provider)).declarations, [
        { library: report.name, kind: "nativeModules", name: "RNCaptionPreference", absent: false },
      ]);
      write("package.json", JSON.stringify({ name: "guide", private: true, dependencies }));
      write("roku.config.json", JSON.stringify({ name: "Guide", entry: "src/Preference.tsx" }));
      write("src/Preference.tsx", example("app/src/Preference.tsx"));
      ensureAppLinks(root);
      const { generated } = await prepareRokuProject(root);
      await exercise(root, generated, true);
      await exercise(root, generated, false);
    },
  );
}

async function exercise(root, generated, withStorage) {
  const outfile = resolve(root, "host.mjs");
  await build({
    stdin: {
      resolveDir: root,
      contents: `export {RecordingSceneGraph} from "react-native-roku/testing";
        export {NativeSystemState} from "react-native-roku/system";`,
    },
    outfile,
    platform: "node",
    bundle: true,
    format: "esm",
    define: { __DEV__: "false" },
  });
  const { RecordingSceneGraph, NativeSystemState } = await import(pathToFileURL(outfile));
  const { mountApplication } = await import(pathToFileURL(resolve(generated, "application.mjs")));
  const scene = new RecordingSceneGraph();
  let saved,
    fail = false;
  const app = mountApplication({
    scene,
    system: new NativeSystemState({ appState: "active" }),
    viewport: { width: 1280, height: 720 },
    services: withStorage
      ? {
          storage: {
            async write(section, key, value) {
              if (fail) throw Error("No space");
              saved = { section, key, value };
            },
            async read(section, key) {
              return saved?.section === section && saved.key === key ? saved.value : null;
            },
          },
        }
      : undefined,
    text: { prepare() {}, metrics: () => ({ lineHeight: 40, width: (text) => text.length * 16 }) },
    requestExit() {},
  });
  const labels = () => [...scene.nodes.values()].map((n) => n.fields.text).filter(Boolean);
  try {
    await app.whenCommitted();
    const button = [...scene.nodes.values()].find((node) => node.fields.id === "save-language");
    assert.ok(button?.fields.focusable);
    // The recording host needs the focus notification a device would send.
    scene.emit(button, "focusedChild", button.fields.id);
    assert.equal(app.inputSnapshot().focusedID, button.fields.id);
    assert.ok(labels().includes("Press OK to save Spanish"));
    const expectedLabels = withStorage
      ? ["Saved es", "Storage unavailable"]
      : ["Storage unavailable"];
    for (const expected of expectedLabels) {
      app.remote({ key: "select", phase: "down" });
      app.remote({ key: "select", phase: "up" });
      for (let i = 0; i < 100 && !labels().includes(expected); i++) await wait(10);
      assert.ok(labels().includes(expected), JSON.stringify(labels()));
      if (withStorage)
        assert.deepEqual(saved, { section: "rn-caption-preference", key: "language", value: "es" });
      fail = true;
    }
  } finally {
    await app.dispose();
  }
}
