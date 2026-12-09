import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RoutedSceneGraph } from "tour/focus";
import { RokuKeySession } from "tour/keys";
import { NativeSystemState } from "react-native-roku/system";
import { runJourneys, planJourneys, validateJourneys } from "tour/journeys";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const read = (file) => readFileSync(file, "utf8");
const journey = JSON.parse(read("journeys.json"));
const store = JSON.parse(read("csfake/rnr-test-store.json"));
assert.equal(store.testMode, true);
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
function fixture(file) {
  const xml = read("csfake/" + file + ".xml");
  const item = Object.fromEntries(
    [
      ...xml.matchAll(
        /<(code|name|description|cost|amount|purchaseId|purchaseDate|expirationDate|productType)>([^<]*)<\/\1>/g,
      ),
    ].map((match) => [match[1], match[2]]),
  );
  assert.ok(store.products[item.code], `Unknown ${file} SKU ${item.code}`);
  return { ...item, fixture: store.products[item.code] };
}
const product = fixture("GetCatalog"),
  receipt = fixture("PlaceOrder"),
  restored = fixture("GetPurchases");
assert.equal(receipt.purchaseId, restored.purchaseId);
const fault = process.argv.find((x) => x.startsWith("--fault="))?.slice(8);
assert.ok([undefined, "no-progress", "no-receipt"].includes(fault));
const recording = { file: [], store: [], decoder: [], keys: [], errors: [] };
const appLogs = [];
for (const name of ["log", "info", "debug", "warn", "error"])
  console[name] = (...values) => {
    if (appLogs.length < 24)
      appLogs.push({ level: name, message: values.map(String).join(" ").slice(0, 200) });
  };
process.on("unhandledRejection", (reason) =>
  recording.errors.push(String(reason?.stack ?? reason)),
);
const contents = new Map();
let purchased = false,
  app;
const keys = new RokuKeySession();
const scene = new RoutedSceneGraph(() => {});
scene.publishFocusTable = undefined;
const services = {
  storage: {
    async read() {
      return null;
    },
    async write() {},
  },
  randomUUID: () => crypto.randomUUID(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  files: {
    async request(req) {
      recording.file.push({ op: req.op, uri: req.uri });
      assert.equal(req.uri, "cachefs:/rnr-qualification.txt");
      switch (req.op) {
        case "info":
          return { uri: req.uri, exists: contents.has(req.uri) };
        case "write":
          contents.set(req.uri, req.base64);
          return;
        case "read":
          assert.ok(contents.has(req.uri));
          return contents.get(req.uri);
        case "delete":
          assert.ok(contents.delete(req.uri));
          return;
        default:
          throw Error("Unexpected file operation " + req.op);
      }
    },
  },
  testChannelStore: {
    async request(req) {
      recording.store.push(req);
      if (req.op === "catalog") return [product];
      if (req.op === "purchase") {
        assert.equal(req.sku, product.code);
        purchased = true;
        return [receipt];
      }
      if (req.op === "restore") return purchased && fault !== "no-receipt" ? [restored] : [];
      throw Error("Unexpected test store operation " + req.op);
    },
  },
};
const seen = new Map();
const clock = setInterval(() => {
  for (const node of scene.nodes.values())
    if (node.type === "audio") {
      const fields = node.fields,
        previous = seen.get(node.id) || {};
      const url = fields.content?.fields?.url;
      if (url !== "pkg:/media/qualification.mp3") continue;
      if (!previous.loaded) {
        scene.emit(node, "duration", 6);
        previous.loaded = true;
      }
      if (fields.control !== previous.control) {
        const control = fields.control;
        previous.control = control;
        recording.decoder.push({ id: node.id, control, url });
        if (control === "play" || control === "resume") {
          scene.emit(node, "state", "playing");
          previous.position ??= 0;
          previous.clock = 0;
        }
        if (control === "pause") scene.emit(node, "state", "paused");
        if (control === "prebuffer") scene.emit(node, "state", "buffering");
      }
      if (typeof fields.seek === "number" && previous.seek !== fields.seek) {
        previous.seek = fields.seek;
        previous.position = fields.seek;
        recording.decoder.push({ id: node.id, seek: fields.seek });
        scene.emit(node, "position", fields.seek);
      }
      if (
        (fields.control === "play" || fields.control === "resume") &&
        fault !== "no-progress" &&
        Date.now() - (previous.clock ?? 0) >= 80
      ) {
        previous.clock = Date.now();
        previous.position = Math.min(5.9, (previous.position ?? 0) + 0.125);
        scene.emit(node, "position", previous.position);
      }
      seen.set(node.id, previous);
    }
}, 8);
const driver = {
  now: Date.now,
  sleep: delay,
  async focus() {
    scene.router.flush();
    const id = scene.router.physical?.fields.id ?? null;
    if (id === "tour-failed" && !fault)
      throw Error(
        "Application stopped: " +
          [...scene.nodes.values()]
            .map((n) => n.fields.text)
            .filter(Boolean)
            .join(" / "),
      );
    return id;
  },
  async key(key) {
    recording.keys.push(key);
    assert.ok(key === "Select" || key === "Back");
    for (const press of [true, false]) {
      keys.handle(key === "Select" ? "OK" : "back", press, (intent) => app.remote(intent));
      await delay(1);
    }
  },
};
let results,
  passed = false;
try {
  const application = pathToFileURL(resolve(".roku/development/src/generated/application.mjs"));
  const { mountApplication } = await import(application.href);
  app = mountApplication({
    scene,
    services,
    system: new NativeSystemState({ appState: "active" }),
    viewport: { width: 1280, height: 720 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 24, width: (s) => s.length * 10 }) },
    onError(error, phase) {
      if (phase === "uncaught") recording.errors.push(String(error?.stack ?? error));
    },
  });
  await app.whenCommitted();
  const deadline = Date.now() + 3000;
  while (!(await driver.focus()) && Date.now() < deadline) await delay(20);
  validateJourneys(journey);
  results = await runJourneys(journey, planJourneys(journey), driver);
  if (fault) {
    assert.equal(results.length, 1);
    assert.equal(results[0].status, "failed");
    const failed = results[0].steps.find((x) => x.status === "failed");
    assert.equal(failed?.label, fault === "no-progress" ? "audio" : "store");
    assert.equal(failed.observed, "tour-failed");
    const displayed = [...scene.nodes.values()]
      .map((n) => n.fields.text)
      .filter(Boolean)
      .join(" ");
    assert.match(
      displayed,
      fault === "no-progress" ? /No observed audio progress event/ : /Missing restored fake SKU/,
    );
  } else {
    assert.ok(
      results.length > 0 && results.every((x) => x.status === "passed"),
      "Tour did not complete",
    );
    assert.deepEqual(
      recording.file.map((x) => x.op),
      ["write", "read", "info", "delete"],
    );
    assert.equal(contents.size, 0);
    assert.ok(
      recording.store.some((x) => x.op === "purchase") &&
        recording.store.some((x) => x.op === "restore"),
    );
    assert.equal(new Set(recording.decoder.filter((x) => x.seek === 2).map((x) => x.id)).size, 3);
  }
  assert.deepEqual(recording.errors, []);
  passed = true;
} catch (error) {
  recording.errors.push(String(error?.stack ?? error));
} finally {
  clearInterval(clock);
  const labels = [...scene.nodes.values()].map((n) => n.fields.text).filter(Boolean);
  await app?.dispose();
  process.stdout.write(
    JSON.stringify(
      {
        passed,
        fault,
        scope:
          "Host foreground focus, mounted production frontend, fake filesystem/store/decoder observations and in-memory Sentry transport",
        results,
        labels,
        recording,
        appLogs,
      },
      null,
      2,
    ) + "\n",
    () => process.exit(passed ? 0 : 1),
  );
}
