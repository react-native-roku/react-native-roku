import { describe, expect, it, vi } from "vitest";
import reactNativeFsFactory from "../../legacy/builtInModules/RNFSManager";
import { bindNativeEnvironment, NativeModules } from "../react-native/environment";
import { NativeEventEmitter } from "../react-native/nativeModules";
import { SdkFileTask } from "../scene/SdkFileTask";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { FileRequest } from "./deviceFiles";
import { registerNativeModule } from "./nativeModuleRegistry";
import type { reactNativeFsModule } from "../../legacy/services/reactNativeFs";

// The build registers this when react-native-fs is installed.
registerNativeModule("RNFSManager", reactNativeFsFactory);
const fs = (NativeModules as Record<string, unknown>).RNFSManager as typeof reactNativeFsModule;

function fixture() {
  const request = vi.fn(async (packet: FileRequest) => {
    if (packet.op === "info") return { exists: true, uri: packet.uri, size: 3 };
    if (packet.op === "list") return ["a b"];
    if (packet.op === "read") return "YWJj";
  });
  const unbind = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    services: {
      files: { request },
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "",
      randomBytes: (length) => new Uint8Array(length),
    },
  });
  return { request, unbind };
}

describe("react-native-fs on Roku", () => {
  it("reads package bytes, reports real directory entries and hashes exact bytes", async () => {
    const { request, unbind } = fixture();
    try {
      expect(fs.RNFSMainBundlePath).toBe("pkg:/");
      expect(fs.RNFSCachesDirectoryPath).toBe("cachefs:/");
      await expect(fs.readFileAssets("info.json")).resolves.toBe("YWJj");
      await expect(fs.read("pkg:/info.json", 2, 1)).resolves.toBe("YmM=");
      await expect(fs.readDir("pkg:/docs")).resolves.toEqual([
        { name: "a b", path: "pkg:/docs/a%20b", size: 3, type: fs.RNFSFileTypeRegular },
      ]);
      await expect(fs.hash("pkg:/info.json", "sha256")).resolves.toBe(
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      );
      expect(request).toHaveBeenCalledWith({ op: "info", uri: "pkg:/docs/a%20b" });
      expect(request).toHaveBeenCalledWith({ op: "read", uri: "pkg:/info.json" });
    } finally {
      unbind();
    }
  });

  it("sends cache and temporary operations but rejects invalid paths and security requests first", async () => {
    const { request, unbind } = fixture();
    try {
      await fs.writeFile("tmp:/copy", "YWJj");
      await fs.appendFile("tmp:/copy", "ZA==");
      await fs.copyFileAssets("info.json", "cachefs:/copy");
      await fs.moveFile("cachefs:/copy", "cachefs:/saved");
      await fs.unlink("tmp:/copy");
      expect(request.mock.calls.map(([packet]) => packet)).toEqual([
        { op: "write", uri: "tmp:/copy", base64: "YWJj" },
        { op: "write", uri: "tmp:/copy", base64: "ZA==", append: true },
        { op: "copy", uri: "pkg:/info.json", to: "cachefs:/copy" },
        { op: "move", uri: "cachefs:/copy", to: "cachefs:/saved" },
        { op: "delete", uri: "tmp:/copy" },
      ]);
      await expect(fs.writeFile("pkg:/unchanged", "YQ==")).rejects.toThrow("Unsupported");
      await expect(fs.copyFile("pkg:/%2e%2e/file", "tmp:/copy")).rejects.toThrow("Invalid");
      await expect(
        fs.writeFile("tmp:/copy", "YQ==", { NSFileProtectionKey: "secure" }),
      ).rejects.toThrow("iOS file protection");
      await expect(fs.write("tmp:/copy", "YQ==", 1)).rejects.toThrow("positional writes");
      expect(request).toHaveBeenCalledTimes(5);
    } finally {
      unbind();
    }
  });
});

it("reads a bounded RNFS range through the native file task with no whole-file reply", async () => {
  const scene = new RecordingSceneGraph();
  const files = new SdkFileTask(scene, "RNRFileTask");
  const unbind = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    services: {
      files,
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "",
      randomBytes: (length) => new Uint8Array(length),
    },
  });
  try {
    const range = fs.read("pkg:/big%20media.mp4", 2, 4_000_000);
    await Promise.resolve();
    const task = [...scene.nodes.values()].find((node) => node.type === "RNRFileTask")!;
    const packet = JSON.parse(String(task.fields.request));
    scene.emit(task, "reply", JSON.stringify({ ok: true, value: "AP8=" }));
    await expect(range).resolves.toBe("AP8=");
    expect(packet).toEqual({
      op: "readRange",
      uri: "pkg:/big media.mp4",
      position: 4_000_000,
      length: 2,
    });
    const empty = fs.read("pkg:/big%20media.mp4", 0, 4_000_000);
    await Promise.resolve();
    const next = [...scene.nodes.values()].find((node) => node.type === "RNRFileTask")!;
    expect(JSON.parse(String(next.fields.request))).toMatchObject({ op: "readRange", length: 0 });
    scene.emit(next, "reply", JSON.stringify({ ok: true, value: "" }));
    await expect(empty).resolves.toBe("");
  } finally {
    unbind();
    files.dispose();
  }
});

it("hashes RNFS files through the native task without transferring the file into JavaScript", async () => {
  const scene = new RecordingSceneGraph();
  const files = new SdkFileTask(scene, "RNRFileTask");
  const unbind = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    services: {
      files,
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "",
      randomBytes: (length) => new Uint8Array(length),
    },
  });
  async function reply(value: { ok: true; value: string } | { ok: false; error: string }) {
    await Promise.resolve();
    const node = [...scene.nodes.values()].find((entry) => entry.type === "RNRFileTask")!;
    const packet = JSON.parse(String(node.fields.request));
    scene.emit(node, "reply", JSON.stringify(value));
    return packet;
  }
  try {
    const result = fs.hash("pkg:/large%20file", "sha1");
    const sha1 = "a9993e364706816aba3e25717850c26c9cd0d89d";
    const first = await reply({ ok: true, value: sha1.toUpperCase() });
    expect(first).toEqual({ op: "hash", uri: "pkg:/large file", algorithm: "sha1" });
    await expect(result).resolves.toBe(sha1);

    const empty = fs.hash("tmp:/empty", "md5");
    const md5 = "d41d8cd98f00b204e9800998ecf8427e";
    const second = await reply({ ok: true, value: md5 });
    expect(second).toEqual({ op: "hash", uri: "tmp:/empty", algorithm: "md5" });
    await expect(empty).resolves.toBe(md5);

    const missing = fs.hash("tmp:/absent", "sha512");
    const missingCheck = expect(missing).rejects.toThrow("Cannot hash a missing file");
    await reply({ ok: false, error: "Cannot hash a missing file" });
    await missingCheck;

    const invalid = fs.hash("tmp:/empty", "sha256");
    const invalidCheck = expect(invalid).rejects.toThrow(
      "The file service returned an invalid digest",
    );
    await reply({ ok: true, value: "not hex" });
    await invalidCheck;
    await expect(fs.hash("tmp:/empty", "SHA-256")).rejects.toThrow("SHA-256 file hash");
    expect(scene.nodes.size).toBe(1);
  } finally {
    unbind();
    files.dispose();
  }
});

it("downloads RNFS files through the SDK transfer task and reports actual status and bytes", async () => {
  const scene = new RecordingSceneGraph();
  const files = new SdkFileTask(scene, "RNRFileTask");
  const release = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    services: {
      files,
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "test-rnfs",
      randomBytes: (length) => new Uint8Array(length),
    },
  });
  const packet = {
    jobId: 11,
    fromUrl: "https://fixture.invalid/clip.mp4",
    toFile: "cachefs:/a%20b.mp4",
    headers: { "If-Match": "fixture" },
    readTimeout: 15000,
    connectionTimeout: 5000,
  };
  async function reply(statusCode: number, bytesWritten: number) {
    await Promise.resolve();
    const task = [...scene.nodes.values()].find((node) => node.type === "RNRFileTask");
    expect(task).toBeDefined();
    const request = JSON.parse(String(task!.fields.request));
    scene.emit(task!, "reply", JSON.stringify({ ok: true, value: { statusCode, bytesWritten } }));
    return request;
  }
  try {
    const downloaded = fs.downloadFile(packet);
    void downloaded.catch(() => undefined);
    expect(await reply(201, 400)).toEqual({
      op: "download",
      uri: "cachefs:/a b.mp4",
      stagingUri: "cachefs:/.rnr-test-rnfs.part",
      url: "https://fixture.invalid/clip.mp4",
      headers: { "if-match": "fixture" },
      overwrite: true,
      reportResult: true,
    });
    await expect(downloaded).resolves.toEqual({ jobId: 11, statusCode: 201, bytesWritten: 400 });
    const absent = fs.downloadFile({ ...packet, jobId: 12 });
    await reply(404, 0);
    await expect(absent).resolves.toEqual({ jobId: 12, statusCode: 404, bytesWritten: 0 });
    await expect(fs.downloadFile({ ...packet, toFile: "pkg:/asset" })).rejects.toThrow(
      "Unsupported Roku file URI",
    );
    await expect(fs.downloadFile({ ...packet, hasBeginCallback: true })).rejects.toThrow(
      "download begin",
    );
    await expect(fs.downloadFile({ ...packet, readTimeout: 45000 })).rejects.toThrow(
      "download timeouts",
    );
    expect(scene.nodes.size).toBe(1);
  } finally {
    files.dispose();
    release();
  }
});

it("delivers download progress through the published RNFS emitter before resolving", async () => {
  const scene = new RecordingSceneGraph();
  const files = new SdkFileTask(scene, "RNRFileTask");
  const release = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    services: {
      files,
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "progress",
      randomBytes: (length) => new Uint8Array(length),
    },
  });
  const seen: unknown[] = [];
  const subscription = new NativeEventEmitter(fs).addListener("DownloadProgress", (event) => {
    seen.push(event);
  });
  try {
    const result = fs.downloadFile({
      jobId: 51,
      fromUrl: "https://fixture.invalid/video",
      toFile: "cachefs:/media.bin",
      hasProgressCallback: true,
    });
    void result.catch(() => undefined);
    await Promise.resolve();
    const task = [...scene.nodes.values()].find((node) => node.type === "RNRFileTask")!;
    expect(task).toBeDefined();
    expect(JSON.parse(String(task.fields.request)).reportProgress).toBe(true);
    scene.emit(task, "reply", JSON.stringify({ progress: 42 }));
    scene.emit(task, "reply", JSON.stringify({ progress: 22 }));
    expect(seen).toEqual([{ jobId: 51, bytesWritten: 42, contentLength: -1 }]);
    scene.emit(
      task,
      "reply",
      JSON.stringify({
        ok: true,
        value: { statusCode: 200, bytesWritten: 64 },
      }),
    );
    await expect(result).resolves.toEqual({ jobId: 51, statusCode: 200, bytesWritten: 64 });
    expect(seen).toEqual([
      { jobId: 51, bytesWritten: 42, contentLength: -1 },
      { jobId: 51, bytesWritten: 64, contentLength: 64 },
    ]);
    expect(scene.nodes.size).toBe(1);
  } finally {
    subscription.remove();
    files.dispose();
    release();
  }
});

it("returns the real size and type for cache maintenance and rejects on missing paths", async () => {
  const requests: FileRequest[] = [];
  const release = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "stat",
      randomBytes: (length) => new Uint8Array(length),
      files: {
        async request(packet) {
          requests.push(packet);
          if (packet.uri === "cachefs:/missing") return { exists: false };
          if (packet.uri === "cachefs:/dir") return { exists: true, isDirectory: true };
          return { exists: true, isDirectory: false, size: 42 };
        },
      },
    },
  });
  try {
    await expect(fs.stat("cachefs:/cached.mp4")).resolves.toEqual({
      type: fs.RNFSFileTypeRegular,
      size: 42,
      originalFilepath: "cachefs:/cached.mp4",
    });
    await expect(fs.stat("cachefs:/dir")).resolves.toMatchObject({
      type: fs.RNFSFileTypeDirectory,
    });
    await expect(fs.stat("cachefs:/missing")).rejects.toThrow("No such file");
    expect(requests).toHaveLength(3);
  } finally {
    release();
  }
});
