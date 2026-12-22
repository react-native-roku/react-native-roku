import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import purchasesFactory from "../../legacy/builtInModules/RNPurchases";
import { bindNativeEnvironment, NativeModules } from "../react-native/environment";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { resetDevWarnings } from "../host/degrade";
import { DeviceEventEmitter } from "../react-native/nativeModules";
import { NativeSystemState } from "../react-native/NativeSystemState";
import type { DeviceServices } from "./DeviceServices";
import { registerNativeModule } from "./nativeModuleRegistry";
import * as iap from "./rokuIap";
import { getPurchasesModule } from "../../legacy/services/purchasesModule";
import { nativeCrash } from "./sentryCrash";

// The build registers this when react-native-purchases is installed.
registerNativeModule("RNPurchases", purchasesFactory);
const rc = getPurchasesModule();
const product = {
  code: "pro",
  name: "Pro",
  cost: "$2.99",
  fixture: { type: "in-app", currency: "USD", price: 2.99, entitlement: "premium" },
};
const receipt = { ...product, purchaseId: "fake-001", purchaseDate: "2025-01-01T00:00:00Z" };
let clear: (() => void) | undefined;
function mount(store?: DeviceServices["testChannelStore"]) {
  clear = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    system: new NativeSystemState(),
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomBytes: (n) => new Uint8Array(n),
      randomUUID: () => "fixture",
      testChannelStore: store,
    },
  });
}
afterEach(() => {
  clear?.();
  clear = undefined;
  resetDevWarnings();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("forwards catalog, real returned test receipt and restored entitlements to both package contracts", async () => {
  const handler = vi.fn(async (req: { op: string }) =>
    req.op === "catalog" ? [product] : [receipt],
  );
  mount({ request: handler });
  await expect(iap.initConnection()).resolves.toBe(true);
  await expect(iap.fetchProducts({ skus: ["pro"] })).resolves.toMatchObject([
    { id: "pro", price: 2.99 },
  ]);
  const event = vi.fn(),
    sub = iap.purchaseUpdatedListener(event);
  try {
    const order = await iap.requestPurchase({ request: { roku: { sku: "pro" } } });
    expect(order.transactionId).toBe("fake-001");
    expect(event).toHaveBeenCalledWith(order);
    await expect(iap.getAvailablePurchases()).resolves.toMatchObject([
      { productId: "pro", transactionId: "fake-001" },
    ]);
    expect((NativeModules as Record<string, unknown>).RNPurchases).toBe(rc);
    expect((NativeModules as Record<string, unknown>).RorkSandbox).toBeNull();
    rc.setupPurchases("test-only", "fixture-user");
    await expect(rc.isConfigured()).resolves.toBe(true);
    await expect(rc.getOfferings()).resolves.toMatchObject({
      current: { availablePackages: [{ identifier: "pro", product: { currencyCode: "USD" } }] },
    });
    await expect(rc.purchaseProduct("pro")).resolves.toMatchObject({
      customerInfo: {
        entitlements: { active: { premium: { isSandbox: true, productIdentifier: "pro" } } },
      },
      transaction: { transactionIdentifier: "fake-001" },
    });
  } finally {
    sub.remove();
  }
});
it("rejects attempts outside test mode and calls the native crash warning once", async () => {
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  mount();
  await expect(iap.requestPurchase({ request: { apple: { sku: "pro" } } })).rejects.toThrow(
    /test mode/,
  );
  await expect(rc.purchaseProduct("pro")).rejects.toThrow(/test mode/);
  expect((NativeModules as Record<string, unknown>).RNSentry).toBeNull();
  nativeCrash();
  nativeCrash();
  expect(warn.mock.calls.map((args) => args[0])).toEqual([
    "RNR_TEST_STORE",
    "RNR_SENTRY_NATIVE_CRASH",
  ]);
});
it("does not grant a mismatched receipt or expired entitlement", async () => {
  mount({
    request: async ({ op }) =>
      op === "purchase"
        ? [{ ...receipt, code: "unrequested" }]
        : [{ ...receipt, expirationDate: "2025-02-01T00:00:00Z" }],
  });
  await expect(rc.purchaseProduct("pro")).rejects.toThrow(/no test receipt/);
  await expect(rc.restorePurchases()).resolves.toMatchObject({
    entitlements: { active: {}, all: { premium: { isActive: false } } },
  });
});

it("keeps a shared entitlement active when another SKU expires and deduplicates the new order against restore", async () => {
  const expired = {
    ...receipt,
    code: "old",
    purchaseId: "old-1",
    purchaseDate: "2025-02-01",
    expirationDate: "2025-03-01",
  };
  mount({
    request: async ({ op }) =>
      op === "purchase" ? [{ ...receipt, purchaseDate: undefined }] : [receipt, expired],
  });
  const result = await rc.purchaseProduct("pro");
  expect(result.customerInfo.entitlements.active.premium).toMatchObject({
    productIdentifier: "pro",
    isActive: true,
  });
  expect(result.customerInfo.nonSubscriptionTransactions).toHaveLength(2);
  expect(result.customerInfo.allPurchaseDates.pro).toBe(receipt.purchaseDate);
});

it("restores only observed nonexpired test subscriptions, including SKU filtering and renewals", async () => {
  const subs = { ...receipt, fixture: { ...product.fixture, type: "subs" } };
  mount({
    request: async () => [
      { ...subs, expirationDate: "2050-01-01" },
      { ...subs, purchaseId: "renewed", expirationDate: "2051-01-01" },
      { ...subs, code: "expired", expirationDate: "1999-01-01" },
      { ...subs, code: "bad", expirationDate: "bad" },
    ],
  });
  await expect(iap.getActiveSubscriptions()).resolves.toMatchObject([
    { productId: "pro", transactionId: "renewed", isActive: true },
  ]);
  await expect(iap.hasActiveSubscriptions(["expired"])).resolves.toBe(false);
});

it("reports an automatic IAP connection failure and remains available for retry", async () => {
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error("store unavailable"))
    .mockResolvedValue([]);
  const root = createNativeRoot(new RecordingSceneGraph(), {
    viewport: { width: 640, height: 360 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (text: string) => text.length * 8 }),
    },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomBytes: (n) => new Uint8Array(n),
      randomUUID: () => "fixture",
      testChannelStore: { request },
    },
  });
  let state!: ReturnType<typeof iap.useIAP>;
  function App() {
    state = iap.useIAP();
    return null;
  }
  try {
    root.render(createElement(App));
    await root.whenCommitted();
    await vi.waitFor(() => expect(request).toHaveBeenCalledExactlyOnceWith({ op: "catalog" }));
    expect(state.connected).toBe(false);
    await vi.waitFor(() =>
      expect(warn.mock.calls.filter(([code]) => code === "RNR_TEST_STORE_CONNECTION")).toHaveLength(
        1,
      ),
    );
    await expect(state.reconnect()).resolves.toBe(true);
    await vi.waitFor(() => expect(state.connected).toBe(true));
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    root.unmount();
  }
});

it("keeps completed purchases and original failures when purchase listeners throw or reject", async () => {
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  mount({
    request: async ({ sku, op }) => {
      if (sku === "missing") throw Error("store unavailable");
      return op === "catalog" ? [product] : [receipt];
    },
  });
  const fail = () => {
    throw Error("listener threw");
  };
  const reject = async () => {
    throw Error("listener rejected");
  };
  const successes = vi.fn();
  const errors = vi.fn();
  const updates = vi.fn();
  const name = "Purchases-CustomerInfoUpdated";
  const subscriptions = [
    iap.purchaseUpdatedListener(fail),
    iap.purchaseUpdatedListener(reject),
    iap.purchaseUpdatedListener(successes),
    iap.purchaseErrorListener(fail),
    iap.purchaseErrorListener(reject),
    iap.purchaseErrorListener(errors),
    DeviceEventEmitter.addListener(name, fail),
    DeviceEventEmitter.addListener(name, reject),
    DeviceEventEmitter.addListener(name, updates),
  ];
  try {
    await expect(iap.requestPurchase({ request: { roku: { sku: "pro" } } })).resolves.toMatchObject(
      { transactionId: "fake-001" },
    );
    expect(successes).toHaveBeenCalledTimes(1);
    await expect(iap.requestPurchase({ request: { roku: { sku: "missing" } } })).rejects.toThrow(
      "store unavailable",
    );
    expect(errors).toHaveBeenCalledWith({ code: "purchase-error", message: "store unavailable" });
    await expect(rc.purchaseProduct("pro")).resolves.toMatchObject({
      transaction: { transactionIdentifier: "fake-001" },
    });
    expect(updates).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.filter((args) => args[0] === "RNR_TEST_STORE_LISTENER")).toHaveLength(1);
  } finally {
    for (const subscription of subscriptions) subscription.remove();
  }
});

it.each(["account", "root"] as const)(
  "keeps pending test-store results owned by the original %s",
  async (changed) => {
    let complete!: (rows: (typeof receipt)[]) => void;
    const order = new Promise<(typeof receipt)[]>((resolve) => {
      complete = resolve;
    });
    const firstStore = vi.fn(async ({ op }: { op: string }) =>
      op === "purchase" ? order : [receipt],
    );
    const nextStore = vi.fn(async () => []);
    mount({ request: firstStore });
    const closeOriginal = clear;
    rc.setupPurchases("test-only", "original");
    const pending = rc.purchaseProduct("pro");
    const pendingInfo = rc.getCustomerInfo();
    const delivered = vi.fn();
    const subscription = DeviceEventEmitter.addListener("Purchases-CustomerInfoUpdated", delivered);
    try {
      if (changed === "root") {
        closeOriginal?.();
        mount({ request: nextStore });
      }
      rc.setupPurchases("test-only", "replacement");
      complete([receipt]);
      await expect(pending).resolves.toMatchObject({
        customerInfo: { originalAppUserId: "original" },
        transaction: { transactionIdentifier: receipt.purchaseId },
      });
      await expect(pendingInfo).resolves.toMatchObject({ originalAppUserId: "original" });
      expect(firstStore.mock.calls.map(([request]) => request.op)).toEqual([
        "purchase",
        "restore",
        "restore",
      ]);
      expect(nextStore).not.toHaveBeenCalled();
      expect(delivered).not.toHaveBeenCalled();
      await expect(rc.getAppUserID()).resolves.toBe("replacement");
    } finally {
      subscription.remove();
    }
  },
);
