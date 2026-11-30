import { describe, expect, it } from "vitest";
import { Linking } from "./linking";

describe("Linking", () => {
  it("cannot open URLs from a Roku channel, and opens no settings", async () => {
    await expect(Linking.openURL("https://example.com")).rejects.toThrow(/C09_EXTERNAL_URL/);
    await expect(Linking.openSettings()).resolves.toBeUndefined();
    await expect(Linking.canOpenURL("https://example.com")).resolves.toBe(false);
  });

  it("has no launch URL", async () => {
    await expect(Linking.getInitialURL()).resolves.toBeNull();
  });

  it("returns a removable url subscription, and one that never fires for unknown events", () => {
    const subscription = Linking.addEventListener("url", () => undefined);
    expect(typeof subscription.remove).toBe("function");
    subscription.remove();
    subscription.remove();
    expect(() =>
      Linking.addEventListener("change" as never, () => undefined).remove(),
    ).not.toThrow();
  });
});
