import { vi } from "vitest";
import type { DomNode, TmNodeRef, TmStringRef, TreeManipulationApi } from "@roku-sdk/interfaces";

// Shared by the SdkSceneGraph.teardown.*.test.ts probes. These tests run SdkSceneGraph on the real SDK 2.19.1 transaction manager and
// Solid tree bookkeeping. Only two things are stand-ins, both unavoidable off
// device: the `roku` runtime globals the SDK logger reads at import time (the
// same stub the SDK's own Jest setup installs), and the native tree API, for
// which the SDK's own in-memory reference adapter is used and recorded.
vi.hoisted(() => {
  const runtime = globalThis as unknown as Record<string, unknown>;
  runtime.__BASE_LOG_LEVEL__ = "ERROR";
  runtime.__CURRENT_LOG_LEVEL__ = "ERROR";
  runtime.__DEV__ = false;
  runtime.roku = {
    getRuntimeSingletonSync: () => ({
      getLoggerRef: () => "test-logger",
      logDevConsole() {},
      logServer() {},
      logConsole() {},
      logScribe() {},
    }),
    LogLevel: { TRACE: 0, DEBUG: 1, INFO: 2, WARN: 3, ERROR: 4, FATAL: 5 },
  };
});
import { registerTransactionApi, transactionManager } from "@roku-sdk/common/transaction";
import { registerInternStringApi } from "@roku-sdk/common/string-interner";
import { makeReferenceAdapter } from "@roku-sdk/interfaces/tm/v1/conformance";
import { makeSolidRenderer, tmTransaction } from "@roku-sdk/solid";
import { SdkSceneGraph } from "./SdkSceneGraph";

export const adapter = makeReferenceAdapter();
const name = (ref: TmStringRef) => adapter.probe.resolveString(ref);
/** Native calls in order, plus the latest value written to each native field. */
export const native = {
  calls: [] as string[],
  fields: new WeakMap<TmNodeRef, Record<string, unknown>>(),
  removed: [] as TmNodeRef[],
  /** Transaction boundaries and field writes in order, for ordering tests. */
  order: [] as string[],
};
const recordField = (node: TmNodeRef, field: TmStringRef, value: unknown) => {
  const fields = native.fields.get(node) ?? {};
  fields[name(field)] = value;
  native.order.push(`${name(field)}=${String(value)}`);
  native.fields.set(node, fields);
};
export const tree: TreeManipulationApi = {
  ...adapter.tm,
  removeNode(anchor, parent, child) {
    native.removed.push(child);
    adapter.tm.removeNode(anchor, parent, child);
  },
  setNodePropNull: (_anchor, node, field) => recordField(node, field, null),
  setNodePropBool: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropInt: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropFloat: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropString: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropNodeRef: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropObject: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropArray: (_anchor, node, field, value) => recordField(node, field, value),
  registerFieldChangeHandler(anchor, node, field) {
    native.calls.push(`observe ${name(field)}`);
    adapter.tm.registerFieldChangeHandler(anchor, node, field);
  },
  unregisterFieldHandler(anchor, node, field) {
    native.calls.push(`unobserve ${name(field)}`);
    adapter.tm.unregisterFieldHandler(anchor, node, field);
  },
};
registerInternStringApi(adapter.intern);
roku.InternStringApi = adapter.intern;
roku.TreeManipulationApi = tree;
roku.StructuredDataApi = adapter.structuredData;
registerTransactionApi({
  start: () => (native.calls.push("start"), native.order.push("start")),
  end: () => (native.calls.push("end"), native.order.push("end")),
});
export const { tmFieldChangeHandlerApi } = makeSolidRenderer(
  tree,
  adapter.structuredData,
  adapter.structuredData,
);
export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
export const fieldsOf = (node: DomNode) => native.fields.get(node.r) ?? {};
export const transactions = () => native.calls.filter((call) => call === "start" || call === "end");
export const createScene = () => {
  transactionManager.startTransaction();
  return new SdkSceneGraph(tmTransaction.createElement("group"));
};

export const drain = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
export const FULL = process.env.RNR_TEARDOWN_FULL === "1";
/** Clear the call log between tests, after the SDK has settled. */
export const resetNative = async () => {
  await settle();
  native.calls.length = 0;
  native.removed.length = 0;
};

// Inspect the registry without exposing mutable SDK state in the host API.
export const registeredNodes = (scene: SdkSceneGraph) => scene["nativeNodes"];
