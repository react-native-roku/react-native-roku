import type { TextEntryRequest } from "./DeviceServices";
import { RokuHostError } from "../scene/sceneGraph.types";

export const MAX_TEXT_ENTRY_LENGTH = 4096;

export function validateTextEntryText(text: string): void {
  if (typeof text !== "string" || text.length > MAX_TEXT_ENTRY_LENGTH)
    throw new RokuHostError("C07_TEXT_ENTRY", "Text entry update exceeds the supported contract");
}

export function validateTextEntryRequest(request: TextEntryRequest): void {
  if (
    typeof request.title !== "string" ||
    request.title.length > 256 ||
    typeof request.text !== "string" ||
    request.text.length > MAX_TEXT_ENTRY_LENGTH ||
    typeof request.secure !== "boolean" ||
    !["generic", "numeric", "email", "password"].includes(request.domain) ||
    !Number.isInteger(request.maxLength) ||
    request.maxLength < 1 ||
    request.maxLength > MAX_TEXT_ENTRY_LENGTH
  )
    throw new RokuHostError("C07_TEXT_ENTRY", "Text entry request exceeds the supported contract");
}
