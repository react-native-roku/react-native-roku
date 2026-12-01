import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildRenderHarness, renderApplication } from "./hostRender.mjs";

test("the recording host resolves packaged inline fonts and replays the same named focus journey", async () => {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const consumer = realpathSync(mkdtempSync(join(tmpdir(), "north-star-journey-")));
  try {
    mkdirSync(join(consumer, "node_modules"));
    symlinkSync(repo, join(consumer, "node_modules/react-native-roku"), "dir");
    const dir = join(consumer, ".roku/src/generated");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "font.ttf"), "fixture");
    writeFileSync(
      join(dir, "fontAssets.ts"),
      'import font from "./font.ttf"; export const fontAssets={Inter:font};',
    );
    const application = join(dir, "application.mjs"),
      harness = join(dir, "harness.mjs");
    writeFileSync(
      application,
      `export function mountApplication({scene,viewport,labFocus,text}) {
      if(viewport.width!==1920 || labFocus!=="native" || text.fontAsset({})!=="pkg:/fonts/font.ttf") throw Error("incorrect host context");
      const card=scene.create("group"), detail=scene.create("group");
      for(const [id,node] of [["native-card",card],["native-detail",detail]]) { scene.set(node,"id",id); scene.insert(scene.root,node); }
      const focus=(node,selector)=>{scene.set(node,"gainFocus",true); console.log("RNR_LAB_FOCUS",JSON.stringify({mode:"native",focus:{id:node.fields.id,selector}}));};
      focus(card,"Poster");
      return {whenCommitted:()=>Promise.resolve(),async dispose(){},remote({key,phase}){
        if(phase==="down" && key==="select") focus(detail,"Play");
        if(phase==="down" && key==="back") focus(card,"Poster");
        return true;
      }};
    }`,
    );
    const journeys = {
      schema: "react-native-roku-journeys/v1",
      journeys: {
        open: {
          start: "Poster",
          steps: [
            { key: "Select", expect: "Play" },
            { key: "Back", expect: "Poster" },
          ],
        },
        guarded: { start: "Unrelated", steps: [{ key: "Select", expect: "Play" }] },
      },
    };
    await buildRenderHarness(consumer, harness, {
      config: {
        viewport: { width: 1920, height: 1080 },
        fonts: { defaultFamily: "Inter" },
        labFocus: "native",
      },
      journeys,
    });
    const result = renderApplication(consumer, { application, harness }, [consumer]);
    assert.equal(result.status, "ok", JSON.stringify(result));
    assert.deepEqual(
      result.journeys.map((j) => j.status),
      ["passed", "failed"],
    );
    assert.deepEqual(
      result.journeys[0].steps.map((s) => [s.before, s.observed]),
      [
        ["Poster", "Play"],
        ["Play", "Poster"],
      ],
    );
    assert.deepEqual(result.journeys[1].steps, []);
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});
