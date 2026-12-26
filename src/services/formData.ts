import { RokuHostError } from "../scene/sceneGraph.types";

interface FilePart {
  readonly uri: string;
  readonly name?: string;
  readonly type?: string;
}
type PartValue = { string: string } | FilePart;
type Part = { fieldName: string; headers: Record<string, string> } & PartValue;

function quotedName(name: string): string {
  return name.replaceAll("\r", "%0D").replaceAll("\n", "%0A").replaceAll('"', "%22");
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
        const name = value.name.replaceAll("/", "_").replace(/[\ud800-\udfff]/gu, "\ufffd");
        const filename = encodeURIComponent(name);
        headers["content-disposition"] += `; filename="${filename}"`;
      }
      if (typeof value.type === "string") headers["content-type"] = value.type;
      return { fieldName, headers, uri: value.uri, name: value.name, type: value.type };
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

export function multipartBody(form: PortableFormData, contentType: string | null) {
  const parts = form.getParts().map((part) => {
    if ("uri" in part)
      throw new RokuHostError(
        "C22_FETCH_BODY",
        "FormData file uploads are unavailable on Roku. This transport sends text fields only.",
      );
    const disposition = part.headers["content-disposition"];
    const text = part.string.replace(/\r\n?|\n/g, "\r\n");
    return `Content-Disposition: ${disposition}\r\n\r\n${text}\r\n`;
  });
  // Respect a boundary supplied with a caller's content type, including a quoted one.
  const supplied = /;\s*boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "");
  const base = supplied ? (supplied[1] ?? supplied[2]) : randomBoundary();
  let boundary = base;
  for (let suffix = 1; parts.some((part) => part.includes("--" + boundary)); suffix++) {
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
