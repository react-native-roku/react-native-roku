import "./hostResponses.test.mjs";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { hostResponses } from "./hostResponses.mjs";
import { planJourneys, runJourneys, validateJourneys } from "./lab/journeys.mjs";
import { dataDirectory, installCommand, loadApps, paths } from "./north-star.mjs";

test("every north-star app is pinned, permissively licensed and has a config", () => {
  const apps = loadApps();
  assert.ok(apps.length >= 3);
  const ids = new Set();
  for (const app of apps) {
    assert.ok(!ids.has(app.id), `${app.id} is listed twice`);
    ids.add(app.id);
    assert.match(app.commit, /^[0-9a-f]{40}$/);
    assert.ok(
      ["MIT", "MIT-0", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC"].includes(app.license),
    );
    assert.ok(app.why && app.stack, `${app.id} needs a reason and a stack`);
    assert.ok(
      existsSync(join(dataDirectory, app.id, "roku.config.json")),
      `${app.id} has no roku.config.json`,
    );
    validateJourneys(
      JSON.parse(readFileSync(join(dataDirectory, app.id, "journeys.json"), "utf8")),
    );
  }
});

test("installs never run an app's lifecycle scripts", () => {
  for (const app of loadApps()) {
    const plan = installCommand(app);
    if (plan.command === "npm") assert.ok(plan.args.includes("--ignore-scripts"));
    else if (plan.args[0].startsWith("yarn@1.")) {
      assert.ok(plan.args.includes("--ignore-scripts"));
      assert.ok(plan.args.includes("--frozen-lockfile"));
      assert.equal(plan.env.YARN_IGNORE_SCRIPTS, "true");
    } else {
      assert.equal(plan.env.YARN_ENABLE_SCRIPTS, "false");
      assert.ok(plan.args.includes("--mode=skip-build"));
    }
  }
  assert.throws(
    () => installCommand({ id: "x", install: { tool: "make", args: [] } }),
    /unknown install tool/,
  );
});

test("Marquee waits for the first poster on a cold launch before pressing Select", async () => {
  const { journeys, schema } = JSON.parse(
    readFileSync(join(dataDirectory, "marquee/journeys.json"), "utf8"),
  );
  const cold = "cold-poster-open-back";
  assert.deepEqual(journeys[cold].steps, journeys["poster-open-back"].steps);
  assert.equal(journeys[cold].startTimeoutMs, 6000);
  let ms = 0;
  let firstFocusMs = 1592;
  let focus = "poster.harbor-lights";
  const keys = [];
  const driver = {
    now: () => ms,
    sleep: async (delay) => {
      ms += delay;
    },
    focus: async () => (ms < firstFocusMs ? null : focus),
    key: async (key) => {
      keys.push([key, focus]);
      focus = key === "Select" ? "detail.watch" : "poster.harbor-lights";
    },
  };
  const run = async (name) => (await runJourneys({ schema, journeys }, [name], driver))[0];
  assert.equal((await run("poster-open-back")).status, "failed");
  assert.deepEqual(keys, []);
  assert.equal((await run(cold)).status, "passed");
  assert.deepEqual(keys, [
    ["Select", "poster.harbor-lights"],
    ["Back", "detail.watch"],
  ]);
  ms = 0;
  firstFocusMs = Infinity;
  keys.length = 0;
  assert.equal((await run(cold)).status, "failed");
  assert.equal(ms, 6000);
  assert.deepEqual(keys, []);
});

test("an app's directory sits inside its own checkout", () => {
  const app = { id: "a", appDir: "apps/tv" };
  assert.deepEqual(paths(app, "/work"), { checkout: "/work/a", appDirectory: "/work/a/apps/tv" });
});

test("the lab treats an app outside examples as external and finds its journeys here", async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { isExternalApp, resolveApp } = await import("./lab/app.mjs");
  const root = mkdtempSync(join(tmpdir(), "north-star-lab-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, content) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  put("examples/inside/roku.config.json", JSON.stringify({ name: "Inside" }));
  put(
    "compatibility/north-star/apps.json",
    JSON.stringify({ apps: [{ id: "tv", appDir: "apps/ui" }] }),
  );
  put("compatibility/north-star/tv/journeys.json", "{}");
  const appsRoot = mkdtempSync(join(tmpdir(), "north-star-lab-apps-"));
  const outside = join(appsRoot, "tv", "apps", "ui");
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, "roku.config.json"), JSON.stringify({ name: "Tv" }));
  t.after(() => rmSync(appsRoot, { recursive: true, force: true }));
  assert.equal(isExternalApp(join(root, "examples/inside"), root), false);
  assert.equal(resolveApp("examples/inside", root).external, false);
  const external = resolveApp(outside, root);
  assert.equal(external.external, true);
  assert.equal(external.journeys, join(root, "compatibility/north-star/tv/journeys.json"));
});

test("immutable Yarn installs keep the tracked app install state and manifests pristine", () => {
  const root = "/tmp/north-star-checkouts";
  for (const app of loadApps().filter(
    (entry) => entry.install.tool === "yarn" && !/^1\./.test(entry.install.version),
  )) {
    const plan = installCommand(app, root);
    assert.equal(plan.env.COREPACK_ENABLE_AUTO_PIN, "0");
    assert.equal(
      plan.env.YARN_INSTALL_STATE_PATH,
      join(root, "_yarn-install-state", app.id + ".gz"),
    );
    assert.equal(plan.env.YARN_ENABLE_IMMUTABLE_INSTALLS, "true");
    assert.ok(plan.args.includes("--immutable"));
    assert.ok(plan.args.includes("--mode=skip-build"));
  }
});

test("TomoTV's restored live catalog rejects a library card in place of the Live TV tab", async () => {
  const fixture = JSON.parse(
    readFileSync(join(dataDirectory, "tomotv/host-fixtures/live-library-tabs.json"), "utf8"),
  );
  const origin = fixture.entries.find(({ key }) => key === "jellyfin_server_url").value;
  const views = await hostResponses(fixture.http)({ method: "GET", url: origin + "/UserViews" });
  assert.ok(JSON.parse(views.body).Items.some(({ CollectionType }) => CollectionType === "livetv"));

  const plan = { schema: "react-native-roku-journeys/v1", journeys: fixture.journeys };
  validateJourneys(plan);
  for (const destination of [":rp9:", ":rp5:"]) {
    let ms = 0,
      focus = ":rp4:";
    const keys = [];
    const [journey] = await runJourneys(plan, ["four-tab-round-trip"], {
      now: () => ms,
      sleep: async (delay) => {
        ms += delay;
      },
      focus: async () => focus,
      key: async (key) => {
        keys.push(key);
        focus = key === "Right" ? destination : ":rp4:";
      },
    });
    const matched = destination === ":rp5:";
    assert.equal(journey.status, matched ? "passed" : "failed", journey.failure);
    assert.deepEqual(keys, matched ? ["Right", "Left"] : ["Right"]);
  }
});

test("TomoTV runs the signed-out checks before Demo sign-in", () => {
  const plan = validateJourneys(
    JSON.parse(readFileSync(join(dataDirectory, "tomotv/journeys.json"), "utf8")),
  );
  assert.deepEqual(planJourneys(plan), [
    "welcome-add-account",
    "entry-focus-round-trip",
    "enter-demo-library",
    "home-focus-right",
    "home-open-back",
    "explore",
  ]);
});

test("TomoTV enters Demo from the account picker and preserves an existing library start", async () => {
  const plan = validateJourneys(
    JSON.parse(readFileSync(join(dataDirectory, "tomotv/journeys.json"), "utf8")),
  );
  for (const [initial, transitions] of [
    [":rp4:", { Select: ":rp9:", Right: ":rp10:", Left: ":rp9:" }],
    [":rp8:", { Right: ":rp9:", Left: ":rp8:" }],
    [":rp5:", {}],
  ]) {
    let ms = 0;
    let focus = initial;
    const keys = [];
    const results = await runJourneys(plan, ["home-focus-right"], {
      now: () => ms,
      sleep: async (delay) => {
        ms += delay;
      },
      focus: async () => focus,
      key: async (key) => {
        keys.push(key);
        focus = transitions[key];
      },
    });
    const journey = results.at(-1);
    assert.equal(journey.status, initial === ":rp5:" ? "failed" : "passed", journey.failure);
    assert.deepEqual(keys, Object.keys(transitions));
  }
});

test("TomoTV's Add Account journey waits for Demo before sending any key", async () => {
  const plan = validateJourneys(
    JSON.parse(readFileSync(join(dataDirectory, "tomotv/journeys.json"), "utf8")),
  );
  const path = [
    ["Right", ":rp4:", ":rp5:"],
    ["Select", ":rp5:", ":rp6:"],
    ["Back", ":rp6:", ":rp5:"],
    ["Left", ":rp5:", ":rp4:"],
  ];
  for (const readyAt of [10_000, Infinity]) {
    let now = 0;
    let focus = "reactRoot";
    const keys = [];
    const [result] = await runJourneys(plan, ["welcome-add-account"], {
      now: () => now,
      sleep: async (delay) => {
        now += delay;
        if (focus === "reactRoot" && now >= readyAt) focus = ":rp4:";
      },
      focus: async () => focus,
      key: async (key) => {
        const [expectedKey, before, after] = path[keys.length];
        assert.deepEqual([key, focus], [expectedKey, before]);
        keys.push(key);
        focus = after;
      },
    });
    if (readyAt === Infinity) {
      assert.equal(result.status, "failed");
      assert.equal(now, 30_000);
      assert.deepEqual(keys, []);
    } else {
      assert.equal(result.status, "passed", result.failure);
      assert.deepEqual(
        keys,
        path.map(([key]) => key),
      );
    }
  }
});

test("Open Tarteel's journeys wait for catalog cards and restore the first card", async () => {
  const plan = validateJourneys(
    JSON.parse(readFileSync(join(dataDirectory, "open-tarteel-tv/journeys.json"), "utf8")),
  );
  const cards = ["Reciter First, Moshaf Hafs", "Reciter Second, Moshaf Hafs"];
  for (const name of ["top-navigation", "cold-catalog-navigation"]) {
    let ms = 0;
    let position = 0;
    const keys = [];
    const driver = {
      now: () => ms,
      sleep: async (delay) => {
        ms += delay;
      },
      focus: async () => (ms < 40000 ? "Retry" : cards[position]),
      key: async (key) => {
        assert.ok(ms >= 40000, "a loading or Retry control received a key");
        keys.push(key);
        position = key === "Right" ? 1 : 0;
      },
    };
    const [catalog] = await runJourneys(plan, [name], driver);
    assert.equal(catalog.status, "passed", catalog.failure);
    assert.deepEqual(keys, ["Right", "Left"]);
    assert.deepEqual(
      catalog.steps.map(({ before, observed }) => [before, observed]),
      [
        [cards[0], cards[1]],
        [cards[1], cards[0]],
      ],
    );

    ms = 0;
    keys.length = 0;
    const [missing] = await runJourneys(plan, [name], {
      ...driver,
      focus: async () => "Retry",
    });
    assert.equal(missing.status, "failed");
    assert.deepEqual(keys, []);
    assert.equal(ms, 120000);
  }
});
