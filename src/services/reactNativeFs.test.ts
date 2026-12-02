import { describe, expect, it, vi } from "vitest";
import { bindNativeEnvironment, NativeModules } from "../react-native/environment";
import { SdkFileTask } from "../scene/SdkFileTask";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { FileRequest } from "./deviceFiles";
import type { reactNativeFsModule } from "./reactNativeFs";

const fs = NativeModules.RNFSManager as typeof reactNativeFsModule;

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
