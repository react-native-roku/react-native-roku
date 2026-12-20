import assert from "node:assert/strict";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { packageRoot } from "../build/index.mjs";
import {
  compatibility,
  discoverAdapterSurface,
  stableSymbolNames,
} from "../build/compatibility.mjs";
import { deviceRecordProblems } from "../build/deviceRecords.mjs";
const discovered = discoverAdapterSurface(packageRoot);
const write = process.argv.includes("--write");
for (const [name, module] of Object.entries(compatibility.modules)) {
  const old = module.exports;
  if (write)
    module.exports = Object.fromEntries(
      Object.entries(discovered[name]).map(([name, surface]) => [
        name,
        {
          ...surface,
          status: old[name]?.status ?? "review-required",
          ...(old[name]?.limitations ? { limitations: old[name].limitations } : {}),
          ...(old[name]?.deviceJourneys ? { deviceJourneys: old[name].deviceJourneys } : {}),
        },
      ]),
    );
  else {
    assert.deepEqual(
      Object.keys(old),
      Object.keys(discovered[name]),
      `Review the ${name} exported API inventory`,
    );
    for (const [apiName, surface] of Object.entries(discovered[name])) {
      assert.deepEqual(
        {
          // Symbol ids in an older registry (`__@iterator@213`) are not part of the API.
          members: stableSymbolNames(old[apiName].members),
          props: stableSymbolNames(old[apiName].props),
          openProps: old[apiName].openProps,
        },
        surface,
        `Review changed ${module.adapter}.${apiName} properties/members`,
      );
      const api = old[apiName];
      assert.ok(
        ["partial", "supported", "no-op", "unsupported"].includes(api.status),
        `${apiName} needs review`,
      );
      if (api.status === "no-op")
        assert.ok(api.limitations?.trim(), `${apiName} needs a description of its no-op behavior`);
    }
  }
  // A module is "pending" until a module device record shows every check that
  // covers it passing on a device with a released archive.
  const problems = deviceRecordProblems(packageRoot, compatibility, name);
  assert.deepEqual(problems, [], problems.join("\n"));
  // An API names the device journeys that exercised it. That is evidence of
  // use on a device; only a module device record changes the module's status.
  for (const [apiName, api] of Object.entries(module.exports))
    for (const id of api.deviceJourneys ?? []) {
      assert.ok(compatibility.deviceJourneys?.[id], `${apiName} names unknown journey ${id}`);
      assert.notEqual(api.status, "unsupported", `${apiName} is unsupported but ran on a device`);
    }
  assert.ok(module.limitations && module.contracts.length);
  for (const id of module.contracts) {
    assert.ok(compatibility.contracts[id], `Missing contract ${id}`);
    for (const path of compatibility.contracts[id].tests)
      assert.ok(existsSync(resolve(packageRoot, path)), path);
  }
}
// Each recorded device journey names the device and links reports that exist.
for (const [id, journey] of Object.entries(compatibility.deviceJourneys ?? {})) {
  assert.ok(journey.summary && journey.device?.model && journey.device?.firmware, id);
  assert.ok(journey.evidence?.length, `${id} needs evidence`);
  for (const path of journey.evidence) assert.ok(existsSync(resolve(packageRoot, path)), path);
  // A journey with checks maps each result on its screen to the modules it covers.
  if (journey.checks !== undefined) {
    assert.ok(typeof journey.screen === "string", `${id} with checks names its screen`);
    for (const [check, covered] of Object.entries(journey.checks))
      for (const name of [covered].flat())
        assert.ok(compatibility.modules[name], `${id} maps ${check} to unknown module ${name}`);
  }
}
// The focus presentation prop is stable and its old spelling is a documented
// deprecated alias: the registry, the source declaration and the stability
// policy must all say so.
{
  const modules = Object.values(compatibility.modules);
  const props = modules.flatMap((module) => module.exports?.Pressable?.props ?? []);
  for (const name of ["tvFocusPresentation", "unstable_tvFocusPresentation"])
    assert.ok(props.includes(name), `Pressable props in the registry must list ${name}`);
  const source = readFileSync(resolve(packageRoot, "src/react-native/primitives.ts"), "utf8");
  assert.match(
    source,
    /@deprecated[^\n]*tvFocusPresentation[^\n]*\n\s*readonly unstable_tvFocusPresentation\?:/,
    "unstable_tvFocusPresentation must be declared @deprecated with its replacement",
  );
  const policy = readFileSync(resolve(packageRoot, "docs/api-stability.md"), "utf8");
  assert.match(
    policy,
    /`tvFocusPresentation`[^\n]*stable/i,
    "api-stability.md lists the stable prop",
  );
  assert.match(
    policy,
    /`unstable_tvFocusPresentation`[^\n]*deprecated/i,
    "api-stability.md lists the alias",
  );
  assert.ok(existsSync(resolve(packageRoot, "docs/tv-focus-performance.md")));
}
if (write)
  writeFileSync(
    resolve(packageRoot, "compatibility/registry.json"),
    JSON.stringify(compatibility, null, 2) + "\n",
  );
else
  console.log(
    JSON.stringify({
      status: "passed",
      modules: Object.keys(discovered).length,
      apis: Object.values(discovered).reduce((sum, value) => sum + Object.keys(value).length, 0),
      deviceQualified: false,
      deviceRecords: Object.values(compatibility.modules).filter(
        (module) => module.device !== "pending",
      ).length,
    }),
  );
