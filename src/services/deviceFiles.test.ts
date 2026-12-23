import { expect, it } from "vitest";

import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { SdkFileTask } from "../scene/SdkFileTask";
import { filePath } from "./deviceFiles";

it("admits reads on app volumes and writes only under temporary or cache storage", () => {
  expect(filePath("pkg:/music///a%20b.mp3", false, true)).toBe("pkg:/music/a b.mp3");
  expect(filePath("cachefs:/some%25file", true, true)).toBe("cachefs:/some%file");
  for (const uri of [
    "pkg:/file",
    "tmp:/",
    "tmp:/a/%2E%2e/x",
    "file:///etc/foo",
    "tmp:/a%2fb",
    "tmp:/a%00b",
  ])
    expect(() => filePath(uri, true)).toThrow();
});
it("serializes task operations, rejects a native failure and retires in-flight and queued operations", async () => {
  const scene = new RecordingSceneGraph(),
    files = new SdkFileTask(scene, "RNRFileTask");
  const read = files.request({ op: "read", uri: "pkg:/foo" }),
    write = files.request({ op: "write", uri: "tmp:/saved", base64: "YQ==" });
  await Promise.resolve();
  const first = [...scene.nodes.values()].find((n) => n.type === "RNRFileTask")!;
  expect(first.fields.control).toBe("RUN");
  expect(JSON.parse(String(first.fields.request))).toMatchObject({ op: "read", uri: "pkg:/foo" });
  scene.emit(first, "reply", JSON.stringify({ ok: true, value: "aGVsbG8=" }));
  await expect(read).resolves.toBe("aGVsbG8=");
  const second = [...scene.nodes.values()].find((n) => n.type === "RNRFileTask")!;
  expect(second.id).not.toBe(first.id);
  scene.emit(second, "reply", JSON.stringify({ ok: false, error: "No space" }));
  await expect(write).rejects.toThrow("No space");
  expect(scene.nodes.size).toBe(1);
  const active = files.request({ op: "list", uri: "tmp:/" }),
    waiting = files.request({ op: "info", uri: "tmp:/x" });
  await Promise.resolve();
  files.dispose();
  await expect(active).rejects.toThrow(/interrupted/);
  await expect(waiting).rejects.toThrow(/retired/);
  expect(scene.listenerCount).toBe(0);
});
