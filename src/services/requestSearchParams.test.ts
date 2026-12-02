import { expect, it, vi } from "vitest";
import { createPortableFetch, PortableRequest, type WebRequest } from "./webRuntime";

it("encodes URLSearchParams in a Request and preserves their form header through cloning", async () => {
  const url = "https://fixture.invalid/forms";
  const body = new URLSearchParams([
    ["query", "space ✓"],
    ["query", "repeat"],
  ]);
  const request = new PortableRequest(url, { method: "POST", body });
  const expected = "query=space+%E2%9C%93&query=repeat";
  const defaultType = "application/x-www-form-urlencoded;charset=UTF-8";
  expect(request.headers.get("content-type")).toBe(defaultType);
  await expect(request.clone().text()).resolves.toBe(expected);

  const transport = vi.fn(async (_request: WebRequest) => ({
    status: 200,
    headers: {},
    body: "OK",
  }));
  const fetch = createPortableFetch(transport);
  await fetch(request as unknown as Request);
  await fetch(url, { method: "POST", body, headers: { "Content-Type": "application/custom" } });
  expect(transport.mock.calls.map(([item]) => [item.body, item.headers["content-type"]])).toEqual([
    [expected, defaultType],
    [expected, "application/custom"],
  ]);
  expect(() => new PortableRequest(url, { body })).toThrow(TypeError);
});
