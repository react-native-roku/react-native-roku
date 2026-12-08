import { expect, it } from "vitest";
import { launchURL } from "./launchURL";

it("delivers a launch URL or route-shaped content ID without assigning a route to an opaque media ID", () => {
  expect(launchURL({ url: "shelf://item/4?q=four", contentId: "/other" })).toBe(
    "shelf://item/4?q=four",
  );
  expect(launchURL({ contentId: "/detail/12" })).toBe("/detail/12");
  expect(launchURL({ contentid: "https://example.test/detail/2" })).toBe(
    "https://example.test/detail/2",
  );
  expect(launchURL({ contentID: "shelf:///detail/12" })).toBe("shelf:///detail/12");
  for (const contentId of [3, "opaque", "//example.test/path", "", undefined])
    expect(launchURL({ contentId, source: "homescreen" })).toBeUndefined();
});
