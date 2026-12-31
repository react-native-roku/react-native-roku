import { transactionManager } from "@roku-sdk/common/transaction";

// Only synchronous work shares the join. The SDK owns the actual lifetime
// of the transaction, including the microtask that commits it.
let insideBatch = false;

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
  if (insideBatch) return work();
  transactionManager.startTransaction();
  insideBatch = true;
  try {
    return work();
  } finally {
    insideBatch = false;
  }
}

/** Join (or open) this turn's SDK transaction before a single tree call. */
export function joinSdkTransaction(): void {
  if (!insideBatch) transactionManager.startTransaction();
}

// Do not keep the last focused screen alive after its transaction ends.
const focusRequests = new WeakMap<object, object>();

/**
 * Whether a `gainFocus` write repeats the request this SDK transaction already holds.
 * The SDK applies focus once, at commit, to the last node requested, and warns when
 * it was asked more than once: one long turn can ask for the same node twice (a
 * request sent before a large batch, sent again when the batch settles). Joins the
 * transaction; each transaction is a new object, so a request in a later turn is
 * always sent.
 */
export function repeatsFocusRequest(node: object, gain: boolean): boolean {
  const transaction: object | undefined = transactionManager.startTransaction();
  if (!transaction) return false;
  if (!gain) {
    if (focusRequests.get(transaction) === node) focusRequests.delete(transaction);
    return false;
  }
  if (focusRequests.get(transaction) === node) return true;
  focusRequests.set(transaction, node);
  return false;
}
