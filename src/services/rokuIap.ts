import { useEffect, useRef, useState } from "react";
import { warnOnce } from "../host/degrade";
import {
  notifyTestPurchaseListener,
  receiptRows,
  storeProduct,
  testStore,
  transactionTime,
  type TestStoreItem,
} from "./testChannelStore";

type Product = ReturnType<typeof storeProduct> & { platform: "roku" };
function purchase(row: TestStoreItem) {
  return {
    id: row.purchaseId!,
    transactionId: row.purchaseId!,
    productId: row.code,
    ids: [row.code],
    platform: "roku",
    store: "unknown",
    storeId: "roku-test",
    purchaseState: "purchased",
    isAutoRenewing: false,
    quantity: 1,
    transactionDate: transactionTime(row),
    isTest: true,
  };
}
type Purchase = ReturnType<typeof purchase>;
type Failure = { code: string; message: string };
const purchases = new Set<(item: Purchase) => void>();
const errors = new Set<(error: Failure) => void>();
function listen<T>(listeners: Set<(value: T) => void>, callback: (value: T) => void) {
  listeners.add(callback);
  return {
    remove: () => {
      listeners.delete(callback);
    },
  };
}
export const purchaseUpdatedListener = (callback: (item: Purchase) => void) =>
  listen(purchases, callback);
export const purchaseErrorListener = (callback: (item: Failure) => void) =>
  listen(errors, callback);
export async function initConnection() {
  await testStore("catalog");
  return true;
}
export async function endConnection() {
  return true;
}
export async function fetchProducts({
  skus,
  type = "in-app",
}: {
  skus: string[];
  type?: string;
}): Promise<Product[]> {
  return (await testStore("catalog"))
    .filter((row) => skus.includes(row.code))
    .map((row) => ({ ...storeProduct(row), platform: "roku" as const }))
    .filter((p) => type === "all" || p.type === type || (p.type === "in-app" && type === "inapp"));
}
export async function getAvailablePurchases() {
  return receiptRows(await testStore("restore")).map(purchase);
}
export async function getActiveSubscriptions(ids?: string[] | null) {
  const items = receiptRows(await testStore("restore"));
  const now = Date.now();
  const valid = new Map<string, TestStoreItem>();
  for (const row of items) {
    if (
      row.fixture.type !== "subs" ||
      !row.expirationDate ||
      Date.parse(row.expirationDate) <= now ||
      !Number.isFinite(Date.parse(row.expirationDate)) ||
      (ids?.length && !ids.includes(row.code))
    )
      continue;
    const previous = valid.get(row.code);
    if (!previous || Date.parse(row.expirationDate) > Date.parse(previous.expirationDate!))
      valid.set(row.code, row);
  }
  return [...valid.values()].map((row) => ({
    isActive: true,
    productId: row.code,
    transactionId: row.purchaseId,
    transactionDate: transactionTime(row),
    purchaseToken: null,
    storeId: "roku-test",
    expirationDate: row.expirationDate,
  }));
}
export async function hasActiveSubscriptions(ids?: string[] | null) {
  return (await getActiveSubscriptions(ids)).length > 0;
}
export async function restorePurchases() {
  await getAvailablePurchases();
}
type Order = {
  request: { roku?: { sku: string }; apple?: { sku: string }; google?: { skus: string[] } };
};
export async function requestPurchase({ request }: Order) {
  try {
    const candidates = new Set(
      [request.roku?.sku, request.apple?.sku, ...(request.google?.skus ?? [])].filter(
        (sku): sku is string => !!sku,
      ),
    );
    const sku = request.roku?.sku ?? (candidates.size === 1 ? [...candidates][0] : undefined);
    if (!sku) throw Error("Choose one Roku test SKU in request.roku.sku");
    const row = receiptRows(await testStore("purchase", sku)).find((r) => r.code === sku)!;
    const result = purchase(row);
    for (const listener of purchases) notifyTestPurchaseListener(() => listener(result));
    return result;
  } catch (error) {
    const failure = {
      code: "purchase-error",
      message: error instanceof Error ? error.message : String(error),
    };
    for (const listener of errors) notifyTestPurchaseListener(() => listener(failure));
    throw Object.assign(new Error(failure.message), failure);
  }
}
export async function finishTransaction({ purchase: completed }: { purchase: Purchase }) {
  if (completed?.isTest !== true || !completed.transactionId)
    throw Error("Expected a ChannelStore test receipt");
  // The fake server returns a completed order. It has no separate acknowledgement command.
}
interface Options {
  onPurchaseSuccess?: (p: Purchase) => void;
  onPurchaseError?: (e: Failure) => void;
  onError?: (e: Error) => void;
}
export function useIAP(options: Options = {}) {
  const [connected, setConnected] = useState(false),
    [products, setProducts] = useState<Product[]>([]),
    [subscriptions, setSubscriptions] = useState<Product[]>([]),
    [availablePurchases, setPurchases] = useState<Purchase[]>([]);
  const [activeSubscriptions, setActive] = useState<
    Awaited<ReturnType<typeof getActiveSubscriptions>>
  >([]);
  const callbacks = useRef(options);
  callbacks.current = options;
  useEffect(() => {
    let live = true;
    const update = purchaseUpdatedListener((p) => callbacks.current.onPurchaseSuccess?.(p));
    const error = purchaseErrorListener((e) => callbacks.current.onPurchaseError?.(e));
    initConnection().then(
      () => {
        if (live) setConnected(true);
      },
      (e) => {
        if (!live) return;
        warnOnce(
          "channel-store.connection",
          "RNR_TEST_STORE_CONNECTION",
          "The automatic Roku test store connection failed. The store stays disconnected and can be retried.",
        );
        notifyTestPurchaseListener(() => callbacks.current.onError?.(e));
      },
    );
    return () => {
      live = false;
      update.remove();
      error.remove();
    };
  }, []);
  return {
    connected,
    activeSubscriptions,
    getActiveSubscriptions: async (ids?: string[] | null) => {
      const rows = await getActiveSubscriptions(ids);
      setActive(rows);
      return rows;
    },
    hasActiveSubscriptions,
    reconnect: async () => {
      const ok = await initConnection();
      setConnected(ok);
      return ok;
    },
    products,
    subscriptions,
    availablePurchases,
    requestPurchase,
    finishTransaction,
    fetchProducts: async (q: Parameters<typeof fetchProducts>[0]) => {
      const rows = await fetchProducts(q);
      if (q.type !== "subs") setProducts(rows.filter((p) => p.type === "in-app"));
      if (q.type === "all" || q.type === "subs")
        setSubscriptions(rows.filter((p) => p.type === "subs"));
    },
    getAvailablePurchases: async () => {
      setPurchases(await getAvailablePurchases());
    },
    restorePurchases: async () => {
      setPurchases(await getAvailablePurchases());
    },
  };
}
