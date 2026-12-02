import { describe, expect, it, vi } from "vitest";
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
    const observed = vi.fn();
    const subscription = Linking.addEventListener("url", observed);
    const event = { url: "player://sample" };
    try {
      expect(typeof subscription.remove).toBe("function");
      Linking.emit("url", event);
      expect(observed).toHaveBeenCalledExactlyOnceWith(event);
    } finally {
      subscription.remove();
      subscription.remove();
    }
    Linking.emit("url", { url: "player://later" });
    expect(observed).toHaveBeenCalledOnce();
    expect(() =>
      Linking.addEventListener("change" as never, () => undefined).remove(),
    ).not.toThrow();
  });
});
