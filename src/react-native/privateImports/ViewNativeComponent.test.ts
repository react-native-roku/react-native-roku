import { expect, it, vi } from "vitest";
import { Commands } from "./ViewNativeComponent";

it("routes the legacy codegen request through the current TV focus ref", () => {
  const view = { requestTVFocus: vi.fn() };
  Commands.requestTVFocus(view);
  expect(view.requestTVFocus).toHaveBeenCalledOnce();
  expect(view.requestTVFocus.mock.contexts).toEqual([view]);
  expect(() => Commands.requestTVFocus(null)).not.toThrow();
});
