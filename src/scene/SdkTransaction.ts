import { transactionManager } from "@roku-sdk/common/transaction";

/**
 * Run SDK tree work inside the SDK's current transaction.
 *
 * SDK 2.19.1 has no public "end transaction" call. The first
 * `startTransaction()` in a turn opens a transaction and queues its commit as
 * a microtask; later calls in the same turn join it. Because the commit is
 * queued before `work` runs, it happens whether or not `work` throws. The SDK
 * has no rollback, so changes made before an error are still committed.
 *
 * Committing synchronously here would be wrong: the SDK defers node removal to
 * the commit so that a removal followed by an insertion in the same turn moves
 * the node instead of destroying it.
 */
export function inSdkTransaction<T>(work: () => T): T {
  transactionManager.startTransaction();
  return work();
}

/** Join (or open) this turn's SDK transaction before a single tree call. */
export function joinSdkTransaction(): void {
  transactionManager.startTransaction();
}
