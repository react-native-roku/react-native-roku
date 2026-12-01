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
