import type { RecordedSceneNode } from "./RecordingSceneGraph";

/** Compare the complete drawing resource without following the recording adapter's parent link. */
export function recordedFontField(key: string, field: unknown): unknown {
  if (
    key === "font" &&
    field &&
    typeof field === "object" &&
    "type" in field &&
    field.type === "font"
  ) {
    const font = field as RecordedSceneNode;
    return { type: font.type, fields: font.fields };
  }
  return field;
}
