import { degraded } from "../host/degrade";
import { nativeDeviceServices } from "../react-native/environment";
import { decodeBase64, encodeBase64 } from "./base64";
import {
  fileDownloadRequest,
  fileDownloadURL,
  filePath,
  tryFileRange,
  type FileDetails,
  type FileRequest,
} from "./deviceFiles";
import { UnavailabilityError } from "./expoModuleClasses";
import { legacyFiles } from "./expoFileAccess";
import { sha1 } from "./sha1";
import { sha256 } from "./sha256";
import { toHex } from "./utf8";

const unavailable = (operation: string) => new UnavailabilityError("react-native-fs", operation);
const digestLengths = new Map([
  ["md5", 32],
  ["sha1", 40],
  ["sha224", 56],
  ["sha256", 64],
  ["sha384", 96],
  ["sha512", 128],
]);

async function request(packet: FileRequest) {
  const files = nativeDeviceServices().files;
  if (!files) throw unavailable(packet.op);
  return files.request(packet);
}

async function info(uri: string): Promise<FileDetails> {
  return (await request({ op: "info", uri: filePath(uri) })) as FileDetails;
}

async function readFile(uri: string): Promise<string> {
  const bytes = await request({ op: "read", uri: filePath(uri) });
  if (typeof bytes !== "string") throw new Error("The file service returned invalid bytes");
  return bytes;
}

const packageFile = (path: string) => (path.startsWith("pkg:/") ? path : `pkg:/${path}`);

type WriteOptions = { NSFileProtectionKey?: string };
type DownloadOptions = {
  readonly jobId: number;
  readonly fromUrl: string;
  readonly toFile: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly background?: boolean;
  readonly hasBeginCallback?: boolean;
  readonly hasProgressCallback?: boolean;
  readonly hasResumableCallback?: boolean;
  readonly readTimeout?: number;
  readonly connectionTimeout?: number;
};
function checkProtection(options?: WriteOptions): void {
  if (options?.NSFileProtectionKey != null) throw unavailable("iOS file protection");
}

function warn(operation: string) {
  degraded(
    "C32_PLATFORM_API",
    `react-native-fs cannot ${operation} on Roku.`,
    `react-native-fs:${operation}`,
  );
}

const fileType = 0;
const directoryType = 1;
async function readDir(uri: string) {
  const parent = filePath(uri);
  const listing = await request({ op: "list", uri: parent });
  if (!Array.isArray(listing) || !listing.every((name) => typeof name === "string"))
    throw new Error("The file service returned an invalid directory listing");
  const entries = [];
  for (const name of listing) {
    const path = filePath(`${parent.replace(/\/$/, "")}/${encodeURIComponent(name)}`);
    const details = await info(path);
    if (details.exists) {
      entries.push({
        name,
        path,
        size: details.size,
        type: details.isDirectory ? directoryType : fileType,
      });
    }
  }
  return entries;
}

export const reactNativeFsModule = Object.freeze({
  RNFSFileTypeRegular: fileType,
  RNFSFileTypeDirectory: directoryType,
  RNFSMainBundlePath: "pkg:/",
  RNFSCachesDirectoryPath: "cachefs:/",
  RNFSTemporaryDirectoryPath: "tmp:/",
  RNFSFileProtectionKeys: Object.freeze({}),
  readFile,
  readDir,
  readFileAssets: (uri: string) => readFile(packageFile(uri)),
  readDirAssets: (uri: string) => readDir(packageFile(uri)),
  async read(uri: string, length: number, position: number) {
    if (
      !Number.isSafeInteger(length) ||
      length < 0 ||
      !Number.isSafeInteger(position) ||
      position < 0
    )
      throw new TypeError("File offsets and lengths must be nonnegative integers");
    const range = await tryFileRange(nativeDeviceServices().files, uri, position, length);
    return (
      range ?? encodeBase64(decodeBase64(await readFile(uri)).subarray(position, position + length))
    );
  },
  async exists(uri: string) {
    return (await info(uri)).exists;
  },
  async existsAssets(uri: string) {
    return (await info(packageFile(uri))).exists;
  },
  async writeFile(uri: string, base64: string, options?: WriteOptions) {
    checkProtection(options);
    await request({ op: "write", uri: filePath(uri, true), base64 });
  },
  async appendFile(uri: string, base64: string) {
    await request({ op: "write", uri: filePath(uri, true), base64, append: true });
  },
  async write(uri: string, base64: string, position: number) {
    if (position !== -1) throw unavailable("positional writes");
    await request({ op: "write", uri: filePath(uri, true), base64, append: true });
  },
  async mkdir(uri: string, options?: WriteOptions) {
    checkProtection(options);
    await legacyFiles.makeDirectoryAsync(uri, { intermediates: true });
  },
  async unlink(uri: string) {
    await request({ op: "delete", uri: filePath(uri, true) });
  },
  async copyFile(from: string, to: string, options?: WriteOptions) {
    checkProtection(options);
    await request({ op: "copy", uri: filePath(from), to: filePath(to, true) });
  },
  async copyFileAssets(from: string, to: string) {
    await request({ op: "copy", uri: filePath(packageFile(from)), to: filePath(to, true) });
  },
  async moveFile(from: string, to: string, options?: WriteOptions) {
    checkProtection(options);
    await request({ op: "move", uri: filePath(from, true), to: filePath(to, true) });
  },
  async hash(uri: string, algorithm: string) {
    const expectedLength = digestLengths.get(algorithm);
    if (expectedLength === undefined) throw unavailable(`a ${algorithm} file hash`);
    const files = nativeDeviceServices().files;
    if (files?.hash) {
      const result = await files.hash(filePath(uri), algorithm);
      if (
        typeof result !== "string" ||
        result.length !== expectedLength ||
        !/^[0-9a-f]+$/i.test(result)
      )
        throw new Error("The file service returned an invalid digest");
      return result.toLowerCase();
    }
    if (algorithm !== "sha1" && algorithm !== "sha256")
      throw unavailable(`a ${algorithm} file hash`);
    const bytes = decodeBase64(await readFile(uri));
    return toHex(algorithm === "sha1" ? sha1(bytes) : sha256(bytes));
  },
  async getAllExternalFilesDirs() {
    return [];
  },
  async isResumable() {
    return false;
  },
  async setReadable() {
    warn("change Android file permissions");
    return false;
  },
  stopDownload() {
    warn("stop a native download");
  },
  stopUpload() {
    warn("stop a native upload");
  },
  resumeDownload() {
    warn("resume a native download");
  },
  completeHandlerIOS() {
    warn("complete an iOS background transfer");
  },
  async stat() {
    throw unavailable("file timestamps and Unix mode");
  },
  async getFSInfo() {
    throw unavailable("device free space");
  },
  async pathForBundle() {
    throw unavailable("iOS named bundles");
  },
  async pathForGroup() {
    throw unavailable("iOS shared app groups");
  },
  async downloadFile(options: DownloadOptions) {
    if (options.background || options.hasResumableCallback)
      throw unavailable("background or resumable downloads");
    if (options.hasBeginCallback || options.hasProgressCallback)
      throw unavailable("download progress or begin callbacks");
    if ((options.readTimeout ?? 15000) !== 15000 || (options.connectionTimeout ?? 5000) !== 5000)
      throw unavailable("custom download timeouts");
    const { jobId } = options;
    if (!Number.isInteger(jobId) || jobId < 0)
      throw new TypeError("Expected an RNFS download job ID");
    const packet = fileDownloadRequest(
      fileDownloadURL(options.fromUrl),
      options.toFile,
      nativeDeviceServices().randomUUID(),
      { headers: options.headers, overwrite: true, reportResult: true },
    );
    const result = (await request(packet)) as {
      statusCode?: unknown;
      bytesWritten?: unknown;
    } | null;
    const { statusCode, bytesWritten } = result ?? {};
    if (
      typeof statusCode !== "number" ||
      !Number.isInteger(statusCode) ||
      statusCode < 100 ||
      statusCode > 599 ||
      typeof bytesWritten !== "number" ||
      !Number.isSafeInteger(bytesWritten) ||
      bytesWritten < 0 ||
      ((statusCode < 200 || statusCode >= 300) && bytesWritten !== 0)
    )
      throw new Error("The file service returned an invalid download result");
    return { jobId, statusCode, bytesWritten };
  },
  async uploadFiles() {
    throw unavailable("native file uploads");
  },
  async copyAssetsFileIOS() {
    throw unavailable("the iOS photo library");
  },
  async copyAssetsVideoIOS() {
    throw unavailable("the iOS video library");
  },
  async touch() {
    throw unavailable("changing file timestamps");
  },
  async scanFile() {
    throw unavailable("the Android media scanner");
  },
});
