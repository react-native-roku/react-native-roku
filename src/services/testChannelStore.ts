import { nativeDeviceServices } from "../react-native/environment";
import type { DeviceServices } from "./DeviceServices";
import { warnOnce } from "../host/degrade";

export interface TestStoreItem {
  code: string;
  name?: string;
  description?: string;
  cost?: string;
  purchaseId?: string;
  purchaseDate?: string;
  expirationDate?: string;
  productType?: string;
  fixture: { entitlement?: string; price?: number; currency?: string; type?: "subs" | "in-app" };
}

export async function testStore(
  op: "catalog" | "purchase" | "restore",
  sku?: string,
  owner?: DeviceServices,
): Promise<TestStoreItem[]> {
  try {
    const transport = (owner ?? nativeDeviceServices()).testChannelStore;
    if (!transport) throw Error("Roku ChannelStore test mode is unavailable");
    const rows = await transport.request({ op, ...(sku !== undefined && { sku }) });
    if (
      !Array.isArray(rows) ||
      !rows.every(
        (row) =>
          row && typeof row.code === "string" && row.fixture && typeof row.fixture === "object",
      )
    )
      throw Error("Invalid Roku ChannelStore fake-server response");
    if (
      op === "purchase" &&
      !rows.some(
        (row) => row.code === sku && typeof row.purchaseId === "string" && row.purchaseId.length,
      )
    )
      throw Error("Roku ChannelStore returned no test receipt for the requested SKU");
    return rows;
  } catch (error) {
    if (op === "purchase")
      warnOnce(
        "channel-store.purchase",
        "RNR_TEST_STORE",
        "Roku did not complete this test purchase. A packaged ChannelStore fake server and a matching receipt are required.",
      );
    throw error;
  }
}
export function storeProduct(row: TestStoreItem) {
  if (!Number.isFinite(row.fixture.price) || !/^[A-Z]{3}$/.test(row.fixture.currency ?? ""))
    throw Error("Test SKU needs an explicit numeric price and ISO currency: " + row.code);
  return {
    id: row.code,
    title: row.name ?? row.code,
    description: row.description ?? "",
    displayPrice: row.cost ?? "",
    price: row.fixture.price!,
    currency: row.fixture.currency!,
    type: row.fixture.type ?? "in-app",
  };
}
export function receiptRows(rows: TestStoreItem[]) {
  return rows.filter((row) => typeof row.purchaseId === "string" && row.purchaseId.length > 0);
}
export function transactionTime(row: TestStoreItem) {
  if (!row.purchaseDate) return null;
  const time = Date.parse(row.purchaseDate);
  return Number.isFinite(time) ? time : null;
}

export function notifyTestPurchaseListener(callback: () => void): void {
  const warn = () =>
    warnOnce(
      "channel-store.listener",
      "RNR_TEST_STORE_LISTENER",
      "A ChannelStore test purchase listener failed. The store result is unchanged.",
    );
  try {
    void Promise.resolve(callback()).catch(warn);
  } catch {
    warn();
  }
}
