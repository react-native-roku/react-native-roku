import type { DomNode } from "@roku-sdk/interfaces";
import { joinSdkTransaction } from "./SdkTransaction";
import { tmTransaction } from "@roku-sdk/solid";
import type { DecodedTextKey } from "../graphics/acquireRaster";

const maxBytes = 1024 * 1024;
const maxPosters = 8;
export interface BitmapImage {
  uri: string;
  width: number;
  height: number;
  x: number;
  y: number;
}

interface IdlePoster {
  readonly placement: BitmapImage;
  readonly owner: DomNode;
  readonly key: DecodedTextKey;
}

// Keep only decoded, invisible text images under their original label.
// Reusing one requires a new lease for the same immutable cache entry.
// Neither a retired slot nor its source lease is retained here.
export class DecodedPosters {
  private idle = new Map<DomNode, IdlePoster>();
  private bytes = 0;

  get size() {
    return this.idle.size;
  }

  park(owner: DomNode, poster: DomNode, key: DecodedTextKey, placement: BitmapImage) {
    if (key.bytes > maxBytes) return false;
    while (this.idle.size >= maxPosters || this.bytes + key.bytes > maxBytes)
      this.evict(this.idle.keys().next().value!);
    tmTransaction.setProperty(poster, "visible", false);
    this.idle.set(poster, { owner, key, placement });
    this.bytes += key.bytes;
    return true;
  }
  take(owner: DomNode, key: DecodedTextKey) {
    for (const [poster, entry] of this.idle) {
      if (entry.owner === owner && entry.key === key) {
        this.forget(poster);
        return { poster, placement: entry.placement };
      }
    }
  }
  forget(poster: DomNode) {
    const entry = this.idle.get(poster);
    if (entry) {
      this.bytes -= entry.key.bytes;
      this.idle.delete(poster);
    }
  }
  evict(poster: DomNode) {
    const entry = this.idle.get(poster);
    if (!entry) return;
    joinSdkTransaction();
    tmTransaction.removeNode(entry.owner, poster);
    this.forget(poster);
  }
  clear() {
    for (const poster of this.idle.keys()) this.evict(poster);
  }
}
