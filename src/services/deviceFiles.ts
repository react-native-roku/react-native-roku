export interface FileDetails {
  exists: boolean;
  uri: string;
  isDirectory?: boolean;
  size?: number;
}
export type FileRequest =
  | { op: "info" | "list" | "read" | "mkdir" | "delete"; uri: string }
  | { op: "readRange"; uri: string; position: number; length: number }
  | { op: "write"; uri: string; base64: string; append?: boolean }
  | { op: "copy" | "move"; uri: string; to: string }
  | {
      op: "download";
      uri: string;
      stagingUri: string;
      url: string;
      headers: Readonly<Record<string, string>>;
      overwrite: boolean;
    };
export interface DeviceFiles {
  request(request: FileRequest): Promise<unknown>;
  /** A host that can avoid reading the entire file for a byte range. */
  readRange?(uri: string, position: number, length: number): Promise<unknown>;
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
