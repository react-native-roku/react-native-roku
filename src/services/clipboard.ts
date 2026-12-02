import { useSyncExternalStore } from "react";
import { degraded } from "../host/degrade";

let strings: readonly string[] = [];
const listeners = new Set<() => void>();
const views = new Set<() => void>();
const read = () => strings[0] ?? "";

function subscribe(set: Set<() => void>, callback: () => void): () => void {
  const listener = () => callback();
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

function write(next: readonly string[]): void {
  if (!Array.isArray(next) || !next.every((value) => typeof value === "string"))
    throw new TypeError("The Roku clipboard accepts text strings");
  strings = [...next];
  for (const set of [views, listeners])
    for (const listener of [...set]) if (set.has(listener)) listener();
}

function setString(content: string): void {
  write([content]);
}

function imageUnavailable() {
  degraded(
    "C32_PLATFORM_API",
    "The Roku clipboard keeps text within the app and has no image clipboard.",
    "clipboard.image",
  );
}
async function getImage(): Promise<string> {
  imageUnavailable();
  return "";
}

const Clipboard = Object.freeze({
  async getString() {
    return read();
  },
  async getStrings() {
    return [...strings];
  },
  setString,
  setStrings: write,
  async hasString() {
    return strings.some((content) => content.length > 0);
  },
  getImage,
  getImagePNG: getImage,
  getImageJPG: getImage,
  setImage(_content: string) {
    imageUnavailable();
  },
  async hasImage() {
    return false;
  },
  hasURL() {
    return undefined;
  },
  hasNumber() {
    return undefined;
  },
  hasWebURL() {
    return undefined;
  },
  addListener(callback: () => void) {
    return { remove: subscribe(listeners, callback) };
  },
  removeAllListeners() {
    listeners.clear();
  },
});

const subscribeView = (callback: () => void) => subscribe(views, callback);
export function useClipboard(): [string, (content: string) => void] {
  return [useSyncExternalStore(subscribeView, read, read), setString];
}

export default Clipboard;
