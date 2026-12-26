import { warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";

interface FilePart {
  readonly uri: string;
  readonly name?: string;
  readonly type?: string;
}
type PartValue = { string: string } | FilePart;
type Part = { fieldName: string; headers: Record<string, string> } & PartValue;

// Match the UTF-8 encoder for clipped strings while retaining paired surrogates.
function scalarText(value: string): string {
  return value.replace(/[\ud800-\udfff]/gu, "\ufffd");
}

function quotedName(name: string): string {
  return scalarText(name).replaceAll("\r", "%0D").replaceAll("\n", "%0A").replaceAll('"', "%22");
}

/** React Native keeps repeated fields in insertion order, including file descriptors. */
export class PortableFormData {
  private readonly fields: [string, string | FilePart][] = [];

  append(name: string, value: string | number | boolean | FilePart): void {
    const file = value != null && typeof value === "object" && !Array.isArray(value);
    this.fields.push([String(name), file ? value : String(value)]);
  }

  getAll(name: string): (string | FilePart)[] {
    return this.fields.filter(([key]) => key === name).map(([, value]) => value);
  }

  getParts(): Part[] {
    return this.fields.map(([fieldName, value]) => {
      const headers: Record<string, string> = {
        "content-disposition": `form-data; name="${quotedName(fieldName)}"`,
      };
      if (typeof value === "string") return { fieldName, headers, string: value };
      if (typeof value.name === "string") {
        // encodeURIComponent rejects lone surrogates. Keep the file descriptor
        // readable so fetch can report its normal unsupported-upload error.
        const name = scalarText(value.name.replaceAll("/", "_"));
        const filename = encodeURIComponent(name);
        headers["content-disposition"] += `; filename="${filename}"`;
      }
      if (typeof value.type === "string") headers["content-type"] = value.type;
      return { ...value, fieldName, headers, uri: value.uri };
    });
  }
}

function randomBoundary() {
  let value = "----RokuForm";
  for (let i = 0; i < 3; i++) {
    const word = Math.floor(Math.random() * 0x100000000);
    value += word.toString(16).padStart(8, "0");
  }
  return value;
}

function suppliedBoundary(contentType: string | null): string | undefined {
  if (!contentType) return;
  // Consume quoted parameters whole. A semicolon inside another parameter
  // does not start a boundary, even when the following text looks like one.
  const parameters = /;\s*([^;=\s]+)\s*=\s*("(?:\\.|[^"\\])*"\s*(?=;|$)|[^;]*)/g;
  let result: string | undefined;
  for (let match = parameters.exec(contentType); match; match = parameters.exec(contentType)) {
    if (match[1].toLowerCase() !== "boundary") continue;
    const raw = match[2].trim();
    const value =
      raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1).replace(/\\(.)/g, "$1") : raw;
    if (result != null || !value.trim() || /["\r\n]/.test(value))
      throw new RokuHostError("C22_FETCH_BODY", "Supply one nonempty multipart boundary.");
    result = value;
  }
  return result;
}

export function multipartBody(form: PortableFormData, contentType: string | null) {
  const parts = form.getParts().map((part) => {
    if ("uri" in part)
      throw new RokuHostError(
        "C22_FETCH_BODY",
        "FormData file uploads are unavailable on Roku. This transport sends text fields only.",
      );
    const disposition = part.headers["content-disposition"];
    const text = scalarText(part.string).replace(/\r\n?|\n/g, "\r\n");
    return `Content-Disposition: ${disposition}\r\n\r\n${text}\r\n`;
  });
  const supplied = suppliedBoundary(contentType);
  if (contentType != null && !supplied)
    warnOnce(
      "form-data-content-type",
      "C22_FETCH_BODY",
      "The supplied Content-Type has no multipart boundary. Leave it unset so Roku can include the boundary for this FormData body.",
    );
  const base = supplied ?? randomBoundary();
  let boundary = base;
  for (let suffix = 1; parts.some((part) => part.includes("\r\n--" + boundary)); suffix++) {
    if (supplied) {
      const message = "The supplied multipart boundary occurs in a field.";
      throw new RokuHostError("C22_FETCH_BODY", message);
    }
    boundary = base + "-" + suffix;
  }
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: parts.map((part) => `--${boundary}\r\n${part}`).join("") + `--${boundary}--\r\n`,
  };
}
