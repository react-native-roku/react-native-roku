import { nativeDeviceServices } from "../../src/react-native/environment";
import type { DeviceServices } from "../../src/services/DeviceServices";
import { emitDeviceEventFromHost } from "../../src/react-native/nativeModules";
import {
  notifyTestPurchaseListener,
  receiptRows,
  storeProduct,
  testStore,
  transactionTime,
  type TestStoreItem,
} from "../../src/services/testChannelStore";

function createPurchasesModule() {
  const users = new WeakMap<object, string>();
  const user = (services: DeviceServices) => users.get(services) ?? "";

  function currentPurchaseOwner() {
    let services: DeviceServices | undefined;
    try {
      services = nativeDeviceServices();
    } catch {
      // testStore reports unavailable services for caller-owned operations.
    }
    return { services, appUserId: services ? user(services) : "" };
  }

  function product(row: TestStoreItem) {
    const item = storeProduct(row);
    return {
      identifier: item.id,
      description: item.description,
      title: item.title,
      price: item.price,
      priceString: item.displayPrice,
      currencyCode: item.currency,
      productCategory: item.type === "subs" ? "SUBSCRIPTION" : "NON_SUBSCRIPTION",
      productType: row.productType ?? "UNKNOWN",
      introPrice: null,
      discounts: null,
      subscriptionPeriod: null,
    };
  }
  function customer(rows: TestStoreItem[], appUserId: string) {
    const now = Date.now(),
      requestDate = new Date(now).toISOString();
    const all: Record<string, unknown> = {},
      active: Record<string, unknown> = {},
      allPurchaseDates: Record<string, string | null> = {},
      allExpirationDates: Record<string, string | null> = {};
    const activeSubscriptions = new Set<string>(),
      identifiers = new Set<string>();
    // An order may already appear in the restore result. Prefer the most complete receipt.
    const transactions = new Map<string, TestStoreItem>();
    for (const row of receiptRows(rows)) {
      const key = row.code + "/" + row.purchaseId;
      const existing = transactions.get(key);
      transactions.set(key, {
        ...existing,
        ...row,
        purchaseDate: row.purchaseDate ?? existing?.purchaseDate,
        expirationDate: row.expirationDate ?? existing?.expirationDate,
      });
    }
    const receipts = [...transactions.values()].sort(
      (a, b) => (transactionTime(a) ?? 0) - (transactionTime(b) ?? 0),
    );
    const latest = new Map<string, TestStoreItem>();
    for (const row of receipts) latest.set(row.code, row);
    for (const row of latest.values()) {
      identifiers.add(row.code);
      allPurchaseDates[row.code] = row.purchaseDate ?? null;
      allExpirationDates[row.code] = row.expirationDate ?? null;
      const isActive = row.expirationDate
        ? Date.parse(row.expirationDate) > now
        : row.fixture.type !== "subs";
      if (row.fixture.type === "subs") {
        if (isActive) activeSubscriptions.add(row.code);
        else activeSubscriptions.delete(row.code);
      }
      if (!row.fixture.entitlement) continue;
      const id = row.fixture.entitlement;
      const entry = {
        identifier: id,
        productIdentifier: row.code,
        isActive,
        store: "UNKNOWN_STORE",
        isSandbox: true,
        expirationDate: row.expirationDate ?? null,
        latestPurchaseDate: row.purchaseDate ?? null,
        originalPurchaseDate: row.purchaseDate ?? null,
        willRenew: false,
        ownershipType: "UNKNOWN",
        periodType: "NORMAL",
        verification: "NOT_REQUESTED",
      };
      if (isActive) {
        active[id] = entry;
        all[id] = entry;
      } else if (!active[id]) all[id] = entry;
    }
    return {
      entitlements: { active, all, verification: "NOT_REQUESTED" },
      activeSubscriptions: [...activeSubscriptions],
      allPurchasedProductIdentifiers: [...identifiers],
      allPurchaseDates,
      allExpirationDates,
      originalAppUserId: appUserId,
      requestDate,
      firstSeen: receipts[0]?.purchaseDate ?? requestDate,
      originalPurchaseDate: receipts[0]?.purchaseDate ?? null,
      nonSubscriptionTransactions: receipts
        .filter((r) => r.fixture.type !== "subs")
        .map((r) => ({
          productIdentifier: r.code,
          transactionIdentifier: r.purchaseId,
          purchaseDate: r.purchaseDate ?? null,
        })),
      latestExpirationDate:
        Object.values(allExpirationDates)
          .filter((v): v is string => !!v)
          .sort()
          .at(-1) ?? null,
      managementURL: null,
    };
  }
  async function info() {
    const { services, appUserId } = currentPurchaseOwner();
    return customer(await testStore("restore", undefined, services), appUserId);
  }
  const context = { offeringIdentifier: "roku-test" };
  async function packages() {
    const items = (await testStore("catalog")).map(product);
    return items.map((p) => ({
      identifier: p.identifier,
      product: p,
      packageType: "CUSTOM",
      offeringIdentifier: "roku-test",
      presentedOfferingContext: context,
    }));
  }
  async function buy(sku: string) {
    const { services, appUserId } = currentPurchaseOwner();
    const rows = await testStore("purchase", sku, services),
      row = receiptRows(rows).find((r) => r.code === sku)!;
    const customerInfo = customer(
      [...(await testStore("restore", undefined, services)), row],
      appUserId,
    );
    const current = currentPurchaseOwner();
    if (services && current.services === services && current.appUserId === appUserId)
      emitDeviceEventFromHost("Purchases-CustomerInfoUpdated", (listener) =>
        notifyTestPurchaseListener(() => listener(customerInfo)),
      );
    return {
      productIdentifier: sku,
      customerInfo,
      transaction: {
        productIdentifier: sku,
        transactionIdentifier: row.purchaseId,
        purchaseDate: row.purchaseDate ?? null,
      },
    };
  }
  return {
    setupPurchases(_ignoredKey: string, appUserID?: string | null) {
      users.set(nativeDeviceServices(), appUserID ?? "roku-test");
    },
    async isConfigured() {
      return users.has(nativeDeviceServices());
    },
    async getAppUserID() {
      return user(nativeDeviceServices());
    },
    async getProductInfo(ids: string[], type?: string) {
      return (await testStore("catalog"))
        .filter((r) => ids.includes(r.code))
        .map(product)
        .filter(
          (p) =>
            !type ||
            p.productCategory === type ||
            (type === "subs" && p.productCategory === "SUBSCRIPTION") ||
            (type === "inapp" && p.productCategory === "NON_SUBSCRIPTION"),
        );
    },
    async getOfferings() {
      const availablePackages = await packages();
      const current = {
        identifier: "roku-test",
        serverDescription: "Local ChannelStore fake-server catalog",
        metadata: {},
        availablePackages,
      };
      return { current, all: { "roku-test": current } };
    },
    getCustomerInfo: info,
    restorePurchases: info,
    purchaseProduct: buy,
    purchasePackage: buy,
    addListener() {},
    removeListeners() {},
    setLogLevel() {},
    setLogHandler() {},
  };
}

let purchasesModule: ReturnType<typeof createPurchasesModule> | undefined;
export function getPurchasesModule() {
  return (purchasesModule ??= createPurchasesModule());
}
