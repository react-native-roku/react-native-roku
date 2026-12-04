import type { RecordedSceneNode } from "./RecordingSceneGraph";

/** The address currently submitted for native decoding on either bitmap host. */
export function recordedBitmapUri(node?: RecordedSceneNode): string | undefined {
  const bitmap = node?.fields.rnrBitmap;
  if (bitmap && typeof bitmap === "object" && "uri" in bitmap && typeof bitmap.uri === "string")
    return bitmap.uri;
  return typeof node?.fields.uri === "string" ? node.fields.uri : undefined;
}
