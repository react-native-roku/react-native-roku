import { nativeDeviceServices } from "../react-native/environment";
import { decodeBase64, encodeBase64 } from "./base64";
import { encodeUtf8, decodeUtf8 } from "./utf8";
import {
  type FileDetails,
  type FileRequest,
  fileDownloadRequest,
  fileDownloadURL,
  filePath,
  tryFileRange,
} from "./deviceFiles";
import { UnavailabilityError } from "./expoModuleClasses";

function request(packet: FileRequest) {
  const files = nativeDeviceServices().files;
  if (!files) throw new UnavailabilityError("expo-file-system", packet.op);
  return files.request(packet);
}
type Encoding = { encoding?: string };
type Write = Encoding & { append?: boolean };

export interface FileDownloadOptions {
  readonly headers?: Readonly<Record<string, string>>;
  readonly idempotent?: boolean;
}

export async function downloadFile(
  uri: string,
  target: string,
  directory: boolean,
  options: FileDownloadOptions = {},
): Promise<string> {
  const url = fileDownloadURL(uri);
  const filename = url.pathname.split("/").at(-1);
  if (directory && !filename) throw new Error("The download URL has no filename");
  const packet = fileDownloadRequest(
    url,
    directory ? fileURI(target, filename) : target,
    nativeDeviceServices().randomUUID(),
    {
      headers: options.headers,
      overwrite: options.idempotent === true,
    },
  );
  await request(packet);
  return packet.uri;
}

export function fileURI(...parts: unknown[]) {
  return filePath(
    parts
      .map((value) =>
        typeof value === "string" ? value : String((value as { uri?: string })?.uri ?? value),
      )
      .join("/"),
  );
}
async function read(uri: string) {
  const result = await request({ op: "read", uri });
  if (typeof result !== "string") throw new Error("File service returned invalid bytes");
  return result;
}
export async function writeFile(
  uri: string,
  value: string | Uint8Array | ArrayBuffer,
  options: Write = {},
) {
  let bytes: Uint8Array;
  if (typeof value === "string")
    bytes = options.encoding === "base64" ? decodeBase64(value) : encodeUtf8(value);
  else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
  else if (value instanceof Uint8Array) bytes = value;
  else throw new TypeError("Expected file text or bytes");
  await request({ op: "write", uri, base64: encodeBase64(bytes), append: options.append });
}

export function noSynchronousFileInfo<T>(member: string, fallback: T): T {
  if (nativeDeviceServices().files) throw new UnavailabilityError("expo-file-system", member);
  return fallback;
}
export const asyncFileMethods = {
  text(this: { uri: string }) {
    return read(this.uri).then((base64) => decodeUtf8(decodeBase64(base64)));
  },
  base64(this: { uri: string }) {
    return read(this.uri);
  },
  bytes(this: { uri: string }) {
    return read(this.uri).then(decodeBase64);
  },
  write(this: { uri: string }, value: string | Uint8Array | ArrayBuffer, options?: Write) {
    return writeFile(this.uri, value, options);
  },
};

/** Expo's legacy methods are asynchronous and can wait for durable native acknowledgement. */
export const legacyFiles = {
  cacheDirectory: "cachefs:/",
  // Roku cache and temporary volumes can both be evicted.
  documentDirectory: null,
  bundleDirectory: "pkg:/",
  async getInfoAsync(uri: string) {
    const result = await request({ op: "info", uri });
    if (!result || typeof result !== "object" || Array.isArray(result))
      throw new Error("File service returned invalid file metadata");
    const info = result as FileDetails;
    if (
      typeof info.exists !== "boolean" ||
      (info.isDirectory !== undefined && typeof info.isDirectory !== "boolean") ||
      (info.size !== undefined && (!Number.isSafeInteger(info.size) || info.size < 0))
    )
      throw new Error("File service returned invalid file metadata");
    return { ...info, uri: filePath(uri) };
  },
  async readDirectoryAsync(uri: string) {
    const result = await request({ op: "list", uri });
    if (!Array.isArray(result))
      throw new Error("File service returned an invalid directory listing");
    for (const name of result) {
      if (typeof name !== "string")
        throw new Error("File service returned an invalid directory listing");
    }
    return result as string[];
  },
  async readAsStringAsync(
    uri: string,
    options: Encoding & { length?: number; position?: number } = {},
  ) {
    if (options.encoding === "base64" && options.length !== undefined) {
      const range = await tryFileRange(
        nativeDeviceServices().files,
        uri,
        options.position ?? 0,
        options.length,
      );
      if (range !== undefined) return range;
    }
    const encoded = await read(uri);
    if (
      options.encoding === "base64" &&
      (options.position !== undefined || options.length !== undefined)
    ) {
      const start = options.position ?? 0;
      return encodeBase64(
        decodeBase64(encoded).slice(
          start,
          options.length === undefined ? undefined : start + options.length,
        ),
      );
    }
    return options.encoding === "base64" ? encoded : decodeUtf8(decodeBase64(encoded));
  },
  async writeAsStringAsync(uri: string, value: string, options?: Encoding) {
    await writeFile(uri, value, options);
  },
  async deleteAsync(uri: string, options: { idempotent?: boolean } = {}) {
    if (options.idempotent && !(await this.getInfoAsync(uri)).exists) return;
    await request({ op: "delete", uri });
  },
  async makeDirectoryAsync(uri: string, options: { intermediates?: boolean } = {}) {
    const path = filePath(uri, true);
    if (options.intermediates) {
      const [volume, ...parts] = path.split("/");
      let prefix = volume;
      for (const part of parts) {
        prefix += "/" + part;
        const info = await this.getInfoAsync(prefix);
        if (info.exists && !info.isDirectory) throw new Error("A file occupies a parent directory");
        if (!info.exists) await request({ op: "mkdir", uri: prefix });
      }
    } else await request({ op: "mkdir", uri: path });
  },
  async moveAsync({ from, to }: { from: string; to: string }) {
    await request({ op: "move", uri: from, to });
  },
  async copyAsync({ from, to }: { from: string; to: string }) {
    await request({ op: "copy", uri: from, to });
  },
};
