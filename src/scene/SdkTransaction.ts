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

/**
 * Run `work`, and if it opened this turn's SDK transaction, commit that
 * transaction when it returns instead of waiting for the queued microtask.
 *
 * On a Roku the microtask does not run when a task ends: timers that are
 * already due run first. A write made by an event handler then stays in the
 * open transaction until the render that a zero-delay timer starts has also
 * finished, which was measured at 30 ms. The SDK's only synchronous commit is
 * `commitEarly`, which runs the same pre-commit hooks and ends the transaction
 * as the microtask would; the microtask then finds nothing to commit and only
 * logs at warn level. A transaction that was already open belongs to earlier
 * writes of the turn (a removal there may still become a move), so it is left
 * alone. Call this only around work that makes property writes and
 * subscriptions, never tree changes.
 */
export function commitSdkTransactionOpenedBy<T>(work: () => T): T {
  const owned = !transactionManager.inTransaction();
  try {
    return work();
  } finally {
    if (owned && transactionManager.inTransaction()) transactionManager.commitEarly();
  }
}

/** Join (or open) this turn's SDK transaction before a single tree call. */
export function joinSdkTransaction(): void {
  transactionManager.startTransaction();
}
