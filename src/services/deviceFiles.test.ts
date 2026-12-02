import { expect, it } from "vitest";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { bindNativeEnvironment } from "../react-native/environment";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { SdkFileTask } from "../scene/SdkFileTask";
import { filePath, type FileRequest } from "./deviceFiles";
import { requireModule, requireOptionalModule } from "./expoNativeModules";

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
it("round-trips text and binary data in Expo's async and legacy APIs without claiming synchronous disk state", async () => {
  const data = new Map<string, string>();
  const received: FileRequest[] = [];
  const release = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    system: new NativeSystemState(),
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (n) => new Uint8Array(n),
      files: {
        async request(req) {
          received.push(req);
          switch (req.op) {
            case "write":
              data.set(req.uri, req.base64);
              return;
            case "read":
              if (!data.has(req.uri)) throw Error("Missing");
              return data.get(req.uri);
            case "delete":
              data.delete(req.uri);
              return;
            case "info":
              return { exists: data.has(req.uri), uri: req.uri };
            default:
              throw Error("Unexpected operation");
          }
        },
      },
    },
  });
  try {
    const mod = requireModule("FileSystem") as any,
      legacy = requireOptionalModule("ExponentFileSystem") as any;
    const file = new mod.FileSystemFile("cachefs:/", "notes.txt");
    await file.write("snow ☃");
    await expect(file.text()).resolves.toBe("snow ☃");
    expect(() => file.exists).toThrow(/not available/);
    await expect(legacy.getInfoAsync(file.uri)).resolves.toEqual({ exists: true, uri: file.uri });
    await legacy.writeAsStringAsync("tmp:/b", "AAEA/w==", { encoding: "base64" });
    await expect(
      legacy.readAsStringAsync("tmp:/b", { encoding: "base64", position: 1, length: 2 }),
    ).resolves.toBe("AQA=");
    await legacy.deleteAsync(file.uri);
    await expect(file.bytes()).rejects.toThrow("Missing");
    expect(received.some((req) => req.op === "delete")).toBe(true);
  } finally {
    release();
  }
});

it("streams Expo downloads through the file task and returns only an acknowledged destination", async () => {
  const scene = new RecordingSceneGraph();
  const files = new SdkFileTask(scene, "RNRFileTask");
  const release = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    system: new NativeSystemState(),
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture-download",
      randomBytes: (n) => new Uint8Array(n),
      files,
    },
  });
  try {
    const mod = requireModule("FileSystem") as any;
    const target = new mod.FileSystemFile("cachefs:/", "a%20b.mp4");
    const download = mod.downloadFileAsync("https://fixture.invalid/clip.mp4", target, {
      headers: { "If-Match": "fixture" },
      idempotent: true,
    });
    await Promise.resolve();
    const task = [...scene.nodes.values()].find((node) => node.type === "RNRFileTask")!;
    expect(JSON.parse(String(task.fields.request))).toEqual({
      op: "download",
      uri: "cachefs:/a b.mp4",
      stagingUri: "cachefs:/.rnr-fixture-download.part",
      url: "https://fixture.invalid/clip.mp4",
      headers: { "if-match": "fixture" },
      overwrite: true,
    });
    const read = files.request({ op: "read", uri: "pkg:/independent" });
    await Promise.resolve();
    const reader = [...scene.nodes.values()].find(
      (node) => node.type === "RNRFileTask" && node !== task,
    )!;
    expect(JSON.parse(String(reader.fields.request))).toEqual({
      op: "read",
      uri: "pkg:/independent",
    });
    scene.emit(reader, "reply", JSON.stringify({ ok: true, value: "eA==" }));
    await expect(read).resolves.toBe("eA==");
    scene.emit(task, "reply", JSON.stringify({ ok: true }));
    await expect(download).resolves.toBe("cachefs:/a%20b.mp4");
    expect(scene.nodes.size).toBe(1);

    const directory = new mod.FileSystemDirectory("tmp:/");
    const directoryDownload = mod.downloadFileAsync(
      "https://fixture.invalid/resource%20name.png?variant=2",
      directory,
    );
    await Promise.resolve();
    const directoryTask = [...scene.nodes.values()].find((node) => node.type === "RNRFileTask")!;
    expect(JSON.parse(String(directoryTask.fields.request))).toMatchObject({
      uri: "tmp:/resource name.png",
      overwrite: false,
    });
    scene.emit(directoryTask, "reply", JSON.stringify({ ok: false, error: "HTTP 404" }));
    await expect(directoryDownload).rejects.toThrow("HTTP 404");
    await expect(mod.downloadFileAsync("ftp://fixture.invalid/file", target)).rejects.toThrow(
      /HTTP/,
    );
    await expect(
      mod.downloadFileAsync("https://fixture.invalid/file", new mod.FileSystemFile("pkg:/file")),
    ).rejects.toThrow(/file URI/i);
    expect(scene.listenerCount).toBe(0);
  } finally {
    files.dispose();
    release();
  }
});

it("reads an Expo legacy base64 slice directly on hosts with native range support", async () => {
  const ranges: unknown[][] = [];
  const unbind = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (n) => new Uint8Array(n),
      files: {
        async request() {
          throw Error("Requested the full file");
        },
        async readRange(...args) {
          ranges.push(args);
          return "AP8=";
        },
      },
    },
  });
  try {
    const legacy = requireModule("ExponentFileSystem") as {
      readAsStringAsync(
        uri: string,
        options: { encoding: string; position: number; length: number },
      ): Promise<string>;
    };
    await expect(
      legacy.readAsStringAsync("pkg:/a%20b.mp4", {
        encoding: "base64",
        position: 4_000_000,
        length: 2,
      }),
    ).resolves.toBe("AP8=");
    expect(ranges).toEqual([["pkg:/a%20b.mp4", 4_000_000, 2]]);
  } finally {
    unbind();
  }
});
