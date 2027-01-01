import { expect, it, vi } from "vitest";
import type { TmNodeRef, TreeManipulationApi } from "@roku-sdk/interfaces";

// Runs SdkSceneGraph on the real SDK 2.19.1 transaction manager and focus bookkeeping,
// with the SDK's own in-memory reference adapter as the native tree (as in
// SdkSceneGraph.teardown.fixture.ts), and the SDK logger at WARN so its focus warning is seen.
const logged = vi.hoisted(() => {
  const lines: string[] = [];
  const runtime = globalThis as unknown as Record<string, unknown>;
  runtime.__BASE_LOG_LEVEL__ = "WARN";
  runtime.__CURRENT_LOG_LEVEL__ = "WARN";
  runtime.__DEV__ = false;
  runtime.roku = {
    getRuntimeSingletonSync: () => ({
      getLoggerRef: () => "test-logger",
      logDevConsole: (_ref: unknown, _level: unknown, message: string) => lines.push(message),
      logServer() {},
      logConsole() {},
      logScribe() {},
    }),
    LogLevel: { TRACE: 0, DEBUG: 1, INFO: 2, WARN: 3, ERROR: 4, FATAL: 5 },
  };
  return lines;
});
import { registerTransactionApi, transactionManager } from "@roku-sdk/common/transaction";
import { registerInternStringApi } from "@roku-sdk/common/string-interner";
import { makeReferenceAdapter } from "@roku-sdk/interfaces/tm/v1/conformance";
import { makeSolidRenderer, tmTransaction } from "@roku-sdk/solid";
import { SdkSceneGraph } from "./SdkSceneGraph";

const adapter = makeReferenceAdapter();
const focused: TmNodeRef[] = [];
const tree: TreeManipulationApi = {
  ...adapter.tm,
  setFocus(anchor, node, focus) {
    if (focus) focused.push(node);
    adapter.tm.setFocus(anchor, node, focus);
  },
};
registerInternStringApi(adapter.intern);
roku.InternStringApi = adapter.intern;
roku.TreeManipulationApi = tree;
roku.StructuredDataApi = adapter.structuredData;
registerTransactionApi({ start() {}, end() {} });
makeSolidRenderer(tree, adapter.structuredData, adapter.structuredData);

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const warnings = () => logged.filter((line) => line.includes("requested focus"));

async function sceneWithTwoControls() {
  transactionManager.startTransaction();
  const scene = new SdkSceneGraph(tmTransaction.createElement("group"));
  const first = scene.create("group"),
    second = scene.create("group");
  scene.insert(scene.root, first);
  scene.insert(scene.root, second);
  await settle();
  focused.length = 0;
  logged.length = 0;
  return { scene, first, second };
}

it("asks the SDK once when one turn requests focus for the same control twice", async () => {
  const { scene, first } = await sceneWithTwoControls();
  scene.batch(() => scene.set(first, "gainFocus", true));
  scene.batch(() => scene.set(first, "gainFocus", true));
  await settle();
  expect(focused).toEqual([scene.native(first).r]);
  expect(warnings()).toEqual([]);
  // The next turn is a new transaction: the same request is sent again.
  scene.set(first, "gainFocus", true);
  await settle();
  expect(focused).toEqual([scene.native(first).r, scene.native(first).r]);
});

it("still sends every change of target, so the last request in a turn wins", async () => {
  const { scene, first, second } = await sceneWithTwoControls();
  scene.set(first, "gainFocus", true);
  scene.set(second, "gainFocus", true);
  scene.set(first, "gainFocus", true);
  await settle();
  expect(focused).toEqual([scene.native(first).r]);
  expect(warnings()).toHaveLength(1);
});

it("sends a request again after the control released focus in the same turn", async () => {
  const { scene, first } = await sceneWithTwoControls();
  scene.set(first, "gainFocus", true);
  scene.set(first, "gainFocus", false);
  scene.set(first, "gainFocus", true);
  await settle();
  expect(focused).toEqual([scene.native(first).r]);
  expect(warnings()).toEqual([]);
});
