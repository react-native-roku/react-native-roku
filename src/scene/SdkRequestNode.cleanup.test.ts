import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { SdkRequestNode } from "./SdkRequestNode";

const warnings = developmentWarnings();

it("stops Tasks and preserves native outcomes when observer cleanup fails", async () => {
  const scene = new RecordingSceneGraph();
  const subscribe = scene.subscribe.bind(scene);
  vi.spyOn(scene, "subscribe").mockImplementation((node, field, listener) => {
    const unsubscribe = subscribe(node, field, listener);
    return () => {
      unsubscribe();
      throw Error("observer cleanup failed");
    };
  });
  const bridge = new SdkRequestNode(scene, "RNRFileTask", true);
  const first = bridge.request({ op: "write", uri: "tmp:/sample", base64: "AA==" });
  const second = bridge.request({ op: "read", uri: "tmp:/missing" });
  try {
    await Promise.resolve();
    const writer = scene.root.children[0];
    scene.emit(writer, "reply", JSON.stringify({ ok: true, value: "committed" }));
    await expect(first).resolves.toBe("committed");
    expect(writer.fields.control).toBe("STOP");
    await Promise.resolve();
    const reader = scene.root.children[0];
    expect(reader).not.toBe(writer);
    scene.emit(reader, "reply", JSON.stringify({ ok: false, error: "file missing" }));
    await expect(second).rejects.toThrow("file missing");
    expect(reader.fields.control).toBe("STOP");
    expect(scene.root.children).toHaveLength(0);
    expect(scene.listenerCount).toBe(0);
    expect(warnings.count("C21_NATIVE_REQUEST_CLEANUP")).toBe(1);
  } finally {
    bridge.dispose();
    await Promise.allSettled([first, second]);
  }
});
