import type { NativeViewHandle } from "react-native-roku/react-native";

/** Controls that can be given focus by id, so a screen can return focus to the card that opened another. */
const handles = new Map<string, NativeViewHandle>();

export function registerFocusable(id: string, handle: NativeViewHandle | null) {
  if (handle) handles.set(id, handle);
  else handles.delete(id);
}

export function focusById(id: string | undefined): boolean {
  const handle = id ? handles.get(id) : undefined;
  handle?.focus();
  return Boolean(handle);
}
