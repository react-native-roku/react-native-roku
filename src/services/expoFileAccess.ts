import { nativeDeviceServices } from "../react-native/environment";
import { decodeBase64, encodeBase64 } from "./base64";
import { encodeUtf8, decodeUtf8 } from "./utf8";
import { type FileDetails, type FileRequest, filePath, tryFileRange } from "./deviceFiles";
import { UnavailabilityError } from "./expoModuleClasses";
import { PortableHeaders } from "./webRuntime";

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
  const url = new URL(uri);
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new TypeError("A file download requires an HTTP or HTTPS URL");
  const filename = url.pathname.split("/").at(-1);
  if (directory && !filename) throw new Error("The download URL has no filename");
  const destination = filePath(directory ? fileURI(target, filename) : target, true);
  const directoryPath = destination.slice(0, destination.lastIndexOf("/") + 1);
  await request({
    op: "download",
    uri: destination,
    stagingUri: directoryPath + ".rnr-" + nativeDeviceServices().randomUUID() + ".part",
    url: url.href,
    headers: Object.fromEntries(new PortableHeaders(options.headers)),
    overwrite: options.idempotent === true,
  });
  return destination;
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
function read(uri: string) {
  return request({ op: "read", uri }).then((result) => {
    if (typeof result !== "string") throw new Error("File service returned invalid bytes");
    return result;
  });
}
export function writeFile(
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
  return request({ op: "write", uri, base64: encodeBase64(bytes), append: options.append }).then(
    () => undefined,
  );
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
    const info = (await request({ op: "info", uri })) as FileDetails;
    return { ...info, uri: filePath(uri) };
  },
  async readDirectoryAsync(uri: string) {
    return (await request({ op: "list", uri })) as string[];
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
