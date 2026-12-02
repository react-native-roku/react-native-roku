import { PortableHeaders } from "./webRuntime";

export interface FileDetails {
  exists: boolean;
  uri: string;
  isDirectory?: boolean;
  size?: number;
}
export type FileRequest =
  | { op: "info" | "list" | "read" | "mkdir" | "delete"; uri: string }
  | { op: "readRange"; uri: string; position: number; length: number }
  | { op: "hash"; uri: string; algorithm: string }
  | { op: "write"; uri: string; base64: string; append?: boolean }
  | { op: "copy" | "move"; uri: string; to: string }
  | {
      op: "download";
      uri: string;
      stagingUri: string;
      url: string;
      headers: Readonly<Record<string, string>>;
      overwrite: boolean;
      reportResult?: true;
    };
export type FileProgress = (bytesWritten: number) => void;
export interface DeviceFiles {
  request(request: FileRequest, progress?: FileProgress): Promise<unknown>;
  /** A host that can avoid reading the entire file for a byte range. */
  readRange?(uri: string, position: number, length: number): Promise<unknown>;
  /** A host that can digest a file without copying its contents into JavaScript. */
  hash?(uri: string, algorithm: string): Promise<unknown>;
}

/** Return undefined for hosts or coordinates that need the caller's legacy read. */
export async function tryFileRange(
  files: DeviceFiles | undefined,
  uri: string,
  position: number,
  length: number,
): Promise<string | undefined> {
  const isInt = (value: number) => Number.isInteger(value) && value >= 0 && value <= 0x7fffffff;
  if (!files?.readRange || !isInt(position) || !isInt(length)) return undefined;
  const result = await files.readRange(filePath(uri), position, length);
  if (typeof result !== "string") throw new Error("The file service returned invalid bytes");
  return result;
}

export function fileDownloadURL(uri: string): URL {
  const url = new URL(uri);
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new TypeError("A file download requires an HTTP or HTTPS URL");
  return url;
}

export function fileDownloadRequest(
  url: URL,
  target: string,
  transferId: string,
  options: {
    readonly headers?: Readonly<Record<string, string>>;
    readonly overwrite: boolean;
    readonly reportResult?: true;
  },
): Extract<FileRequest, { op: "download" }> {
  const uri = filePath(target, true);
  const directory = uri.slice(0, uri.lastIndexOf("/") + 1);
  return {
    op: "download",
    uri,
    stagingUri: directory + ".rnr-" + transferId + ".part",
    url: url.href,
    headers: Object.fromEntries(new PortableHeaders(options.headers)),
    overwrite: options.overwrite,
    ...(options.reportResult && { reportResult: true }),
  };
}

/** Keep file operations in channel storage, and keep application assets read only. */
export function filePath(input: string, writing = false, native = false): string {
  if (typeof input !== "string") throw new Error("Expected a Roku file URI");
  const parsed = /^(pkg|cachefs|tmp):\/(.*)$/.exec(input);
  if (!parsed || (writing && parsed[1] === "pkg")) throw new Error("Unsupported Roku file URI");
  const parts = parsed[2]
    .split("/")
    .filter(Boolean)
    .map((part) => {
      const decoded = decodeURIComponent(part);
      if (decoded === "." || decoded === ".." || /[\\/:\x00-\x1f]/.test(decoded))
        throw new Error("Invalid Roku file path");
      return native ? decoded : part;
    });
  if (writing && !parts.length) throw new Error("A volume root cannot be modified");
  return parsed[1] + ":/" + parts.join("/");
}
