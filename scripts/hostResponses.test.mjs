import assert from "node:assert/strict";
import test from "node:test";
import { hostResponses } from "./hostResponses.mjs";

test("only the fixture's declared GET paths can return JSON", async () => {
  assert.equal(hostResponses(), undefined);
  const origin = "http://tomo-fixture.invalid";
  const replies = hostResponses({ origin, routes: { "/Items": { Items: [{ Id: "first" }] } } });
  const url = origin + "/Items?ParentId=library";
  const response = await replies({ url, method: "GET" });
  assert.equal(response.url, url);
  assert.equal(response.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(response.body), { Items: [{ Id: "first" }] });
  for (const [method, target] of [
    ["POST", url],
    ["GET", origin + "/Other"],
    ["GET", "https://elsewhere.invalid/Items"],
  ])
    await assert.rejects(replies({ method, url: target }), /No recorded response/);
  await assert.rejects(replies({ url, method: "GET", signal: AbortSignal.abort() }), {
    name: "AbortError",
  });
  assert.throws(
    () => hostResponses({ origin, routes: { "//elsewhere.invalid/Items": {} } }),
    /absolute paths/,
  );
});

test("the cold catalog waits for both recorded origins and aborts a pending reply", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const origin = "https://catalog.invalid";
  const second = "https://reciters.invalid";
  const replies = hostResponses([
    { origin, routes: { "/catalog": ["first"] } },
    { origin: second, delayMs: 200, routes: { "/catalog": ["second"] } },
  ]);
  const get = (base, signal) => replies({ url: base + "/catalog", method: "GET", signal });
  assert.equal((await get(origin)).body, '["first"]');
  let arrived = false;
  const delayed = get(second).then((reply) => {
    arrived = true;
    return reply.body;
  });
  t.mock.timers.tick(199);
  await Promise.resolve();
  assert.equal(arrived, false);
  t.mock.timers.tick(1);
  assert.equal(await delayed, '["second"]');

  const controller = new AbortController();
  const aborted = get(second, controller.signal);
  controller.abort(new Error("request cancelled"));
  await assert.rejects(aborted, /request cancelled/);
  t.mock.timers.tick(200);
  assert.throws(() => hostResponses({ origin, delayMs: -1 }), /delayMs/);
  assert.throws(
    () =>
      hostResponses([
        { origin, routes: { "/catalog": [] } },
        { origin, routes: { "/catalog": [] } },
      ]),
    /Duplicate/,
  );
});
