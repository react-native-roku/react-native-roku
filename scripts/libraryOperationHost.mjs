// Runs only in the restricted scan child. These observations describe the host, never hardware.
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

export async function runLibraryOperation(probe, scene, mounted, services, sections) {
  const mark = (stage) => {
    probe.stage = stage;
    probe.steps.push(stage);
  };
  if (probe.name === "zustand") {
    mark("subscribe");
    const seen = [];
    const unsubscribe = probe.store.subscribe((state) => seen.push(state.value));
    try {
      mark("update");
      probe.store.setState({ value: 1 });
      assert.deepEqual(seen, [1]);
    } finally {
      unsubscribe();
    }
    mark("unsubscribe");
    probe.store.setState({ value: 2 });
    assert.equal(probe.store.getState().value, 2);
    assert.deepEqual(seen, [1]);
    return;
  }
  if (probe.name === "@react-native-async-storage/async-storage") {
    const key = "scan-key";
    const storage = probe.storage;
    mark("write");
    await storage.setItem(key, "saved");
    assert.equal(sections.get("preferences")?.get(key), "saved");
    mark("read");
    assert.equal(await storage.getItem(key), "saved");
    mark("remove");
    await storage.removeItem(key);
    assert.equal(sections.get("preferences")?.has(key), false);
    mark("missing read");
    assert.equal(await storage.getItem(key), null);
    mark("rejected write");
    const write = services.storage.write;
    let attempted = false;
    try {
      services.storage.write = async () => {
        attempted = true;
        throw Error("scan storage full");
      };
      await assert.rejects(storage.setItem(key, "lost"), /scan storage full/);
      assert.ok(attempted);
    } finally {
      services.storage.write = write;
    }
    assert.equal(await storage.getItem(key), null);
    return;
  }
  assert.equal(probe.name, "react-native-video");
  mark("native view");
  const nodes = () => [...scene.nodes.values()].filter((node) => node.type === "video");
  async function video(url) {
    for (let i = 0; i < 100 && nodes()[0]?.fields.content?.fields.url !== url; i++) await wait(10);
    assert.ok(nodes().length, "Missing RCTVideo surface");
    assert.equal(nodes().length, 1, "Duplicate RCTVideo surface");
    assert.equal(nodes()[0].fields.content?.fields.url, url);
    await mounted.whenCommitted();
    return nodes()[0];
  }
  const first = await video("https://fixture.invalid/first.mp4");
  mark("ref and seek");
  await probe.ref.current.resume();
  assert.equal(first.fields.control, "play");
  await probe.ref.current.pause();
  assert.equal(first.fields.control, "pause");
  await probe.ref.current.seek(12);
  assert.equal(first.fields.seek, 12);
  mark("finish before first frame");
  scene.emit(first, "duration", 30);
  scene.emit(first, "state", "finished");
  assert.deepEqual(probe.errors, ["ROKU_VIDEO"]);
  assert.equal(probe.ends, 0);
  mark("replace source");
  const uri = "https://fixture.invalid/second.mp4";
  await probe.ref.current.setSource({ uri, type: "video/mp4" });
  const next = await video(uri);
  assert.notEqual(next, first);
  await probe.ref.current.seek(3);
  assert.equal(next.fields.seek, 3);
  assert.equal(first.fields.seek, 12);
  mark("end event");
  assert.equal(probe.ends, 0);
  scene.emit(next, "duration", 30);
  scene.emit(next, "state", "playing");
  scene.emit(next, "positionInfo", { epoch: 0, video: 3 });
  scene.emit(next, "state", "finished");
  assert.deepEqual(probe.errors, ["ROKU_VIDEO"]);
  assert.equal(probe.ends, 1);
}
