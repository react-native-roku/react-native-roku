import { describe, expect, it } from "vitest";
import { Linking } from "./linking";

describe("Linking", () => {
  it("cannot open URLs or settings from a Roku channel", async () => {
    await expect(Linking.openURL("https://example.com")).rejects.toThrow(/C09_EXTERNAL_URL/);
    await expect(Linking.openSettings()).rejects.toThrow(/C09_EXTERNAL_URL.*settings/);
    await expect(Linking.canOpenURL("https://example.com")).resolves.toBe(false);
  });

  it("has no launch URL", async () => {
    await expect(Linking.getInitialURL()).resolves.toBeNull();
  });

  it("returns a removable url subscription and rejects unknown events", () => {
    const subscription = Linking.addEventListener("url", () => undefined);
    expect(typeof subscription.remove).toBe("function");
    subscription.remove();
    subscription.remove();
    expect(() => Linking.addEventListener("change" as never, () => undefined)).toThrow(
      /C09_LINKING_EVENT/,
    );
  });
});
