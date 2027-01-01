import { warnOnce } from "../host/degrade";
import { nativeJsonRecord } from "./nativeJsonRecord";
import type { DomNode, TmValue } from "@roku-sdk/interfaces";
import { registerPreCommitHook, transactionManager } from "@roku-sdk/common/transaction";
import { tmTransaction } from "@roku-sdk/solid";
import { joinRasterBatch } from "../graphics/acquireRaster";
import type { TextRasterTransport } from "../graphics/TextRasterCache";
import type { TextRasterSpec } from "../graphics/textRaster.types";
import { decodeBase64, encodeBase64 } from "../services/base64";
import { RokuHostError } from "./sceneGraph.types";
import { inSdkTransaction } from "./SdkTransaction";
/**
 * Wire protocol shared with native/components/RNRTextRasterTask.brs; change
 * both together. Version 2 added the version field and one-byte alpha masks,
 * and replaced `lineHeight` with the Label's `layoutSize` and
 * `layoutLineHeight`, which native code checks against the same face.
 * Requests put `id` last so native code can answer even a request it cannot
 * parse.
 */
const textRasterProtocol = 3;
interface Reply {
  readonly id: number;
  readonly version?: number;
  readonly error?: string;
  /** "alpha8": one alpha byte per pixel. "rgba8": four bytes per pixel, alpha last. */
  readonly format?: string;
  readonly pixels?: string;
  readonly uri?: string;
}
// Register once, after the SDK tree hook. A restored title can then follow
// removals and focus in the same transaction. Never start one just to draw.
// The queue still has its normal microtask if this opportunity is missed.
let restoredTitles: WeakMap<object, () => void> | undefined;
function joinRestoredTitle(submit: () => void) {
  if (!transactionManager.inTransaction()) return;
  if (!restoredTitles) {
    const pending = (restoredTitles = new WeakMap<object, () => void>());
    registerPreCommitHook(() => {
      const transaction = transactionManager.startTransaction();
      if (!transaction) return;
      const draw = pending.get(transaction);
      if (!draw) return;
      pending.delete(transaction);
      draw();
    });
  }
  const transaction = transactionManager.startTransaction();
  if (transaction && !restoredTitles.has(transaction)) restoredTitles.set(transaction, submit);
}

/** Two-phase native font mask / portable JS paint pipeline. All payloads are mechanical graphics. */
export class SdkTextRasterTransport implements TextRasterTransport {
  private sequence = 0;
  private disposed = false;
  private disposing = false;
  private disposalSubmitted = false;
  private listenerDetached = false;
  readonly [joinRasterBatch] = joinRestoredTitle;
  private tail?: Promise<void>;
  private current?: {
    id: number;
    resolve(reply: Reply): void;
    reject(error: unknown): void;
    timer: ReturnType<typeof setTimeout>;
  };
  private readonly listener = (value: unknown) => {
    const reply = nativeJsonRecord<Reply>(value, () =>
      warnOnce(
        "native-raster-invalid-reply",
        "C04_RASTER_PROTOCOL",
        "Ignored a malformed native text raster reply.",
      ),
    );
    if (!reply) return;
    const pending = this.current;
    if (!pending || reply.id !== pending.id) return;
    this.current = undefined;
    clearRequestDeadline(pending.timer);
    // Native error replies reject at once instead of waiting for the timeout.
    if (reply.version !== textRasterProtocol)
      pending.reject(
        new RokuHostError(
          "C04_RASTER_PROTOCOL",
          `Native text raster uses protocol ${reply.version ?? 1}, expected ${textRasterProtocol}; rebuild the channel so its native components match this package`,
        ),
      );
    else if (reply.error) pending.reject(new RokuHostError("C04_NATIVE_RASTER", reply.error));
    else pending.resolve(reply);
  };
  constructor(
    private readonly node: DomNode,
    private readonly fonts: Readonly<Record<string, string>>,
    namespace: string,
  ) {
    this.fonts = Object.freeze({ ...fonts });
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(namespace))
      throw new RokuHostError("C04_RASTER_NAMESPACE", "Invalid temporary raster namespace");
    this.batch(() => {
      tmTransaction.setProperty(node, "namespace", namespace);
      tmTransaction.setProperty(node, "onReply", this.listener as TmValue);
    });
  }
  private batch(work: () => void): void {
    inSdkTransaction(work);
  }
  private request(payload: Record<string, unknown>): Promise<Reply> {
    if (this.disposed)
      return Promise.reject(
        new RokuHostError("C04_RASTER_DISPOSED", "Native text raster transport retired"),
      );
    // Install the barrier before touching the SDK. An idle transport can
    // join this transaction, but even a reentrant request must wait its turn.
    const previous = this.tail;
    let release!: () => void;
    const barrier = (this.tail = new Promise<void>((resolve) => {
      release = resolve;
    }));
    const done = () => {
      if (this.tail === barrier) this.tail = undefined;
      release();
    };
    const send = () =>
      new Promise<Reply>((resolve, reject) => {
        if (this.disposed) {
          reject(new RokuHostError("C04_RASTER_DISPOSED", "Native text raster transport retired"));
          return;
        }
        const id = ++this.sequence;
        const timer = setTimeout(() => {
          if (this.current?.id !== id) return;
          this.current = undefined;
          reject(new RokuHostError("C04_RASTER_TIMEOUT", "Native text raster operation timed out"));
        }, 20_000);
        this.current = { id, resolve, reject, timer };
        try {
          this.batch(() =>
            tmTransaction.setProperty(
              this.node,
              "request",
              JSON.stringify({ ...payload, version: textRasterProtocol, id }),
            ),
          );
        } catch (error) {
          if (this.current?.id === id) this.current = undefined;
          clearRequestDeadline(timer);
          reject(error);
        }
      });
    const result = previous ? previous.then(send) : send();
    void result.then(done, done);
    return result;
  }
  async mask(spec: TextRasterSpec): Promise<Uint8Array> {
    const font = this.fonts[spec.fontFamily];
    if (!font)
      throw new RokuHostError("C04_FONT_ASSET", "No packaged font exists for the raster request");
    const reply = await this.request({
      type: "mask",
      width: spec.width,
      height: spec.height,
      font,
      size: spec.fontSize,
      layoutSize: spec.layoutSize,
      layoutLineHeight: spec.layoutLineHeight,
      commands: spec.commands,
    });
    if (reply.format !== "alpha8" && reply.format !== "rgba8")
      throw new RokuHostError(
        "C04_RASTER_PIXELS",
        `Unknown native font mask format ${JSON.stringify(reply.format)}`,
      );
    const pixels = decodeBase64(reply.pixels ?? ""),
      count = spec.width * spec.height;
    if (pixels.length !== (reply.format === "alpha8" ? count : count * 4))
      throw new RokuHostError("C04_RASTER_PIXELS", "Native font mask has the wrong byte length");
    if (reply.format === "alpha8") return pixels;
    // Native falls back to RGBA when it cannot extract the alpha channel.
    const alpha = new Uint8Array(count);
    for (let index = 0; index < count; index++) alpha[index] = pixels[index * 4 + 3];
    return alpha;
  }
  /** Draws runs in their colours into one bitmap and writes the PNG on the
   * device; no pixels return. */
  async draw(specs: readonly TextRasterSpec[], name: string): Promise<string> {
    assertRasterName(name);
    const first = specs[0];
    if (!first || specs.length > 64)
      throw new RokuHostError("C04_INLINE_RUNS", "A native text draw takes 1–64 runs");
    const runs = specs.map((spec) => {
      const font = this.fonts[spec.fontFamily];
      if (!font)
        throw new RokuHostError("C04_FONT_ASSET", "No packaged font exists for the raster request");
      if (spec.width !== first.width || spec.height !== first.height)
        throw new RokuHostError("C04_RASTER_PIXELS", "Text runs must share one bitmap size");
      return {
        font,
        size: spec.fontSize,
        layoutSize: spec.layoutSize,
        layoutLineHeight: spec.layoutLineHeight,
        commands: spec.commands,
        // BrightScript draws with a 32-bit RGBA integer; JSON carries it signed.
        color: Number(spec.color) | 0,
        // A shadow with no alpha draws nothing, so it is left out.
        ...((Number(spec.shadowColor) & 255) !== 0 && {
          shadow: {
            color: Number(spec.shadowColor) | 0,
            x: spec.shadowX,
            y: spec.shadowY,
            radius: spec.shadowRadius,
          },
        }),
      };
    });
    const reply = await this.request({
      type: "draw",
      width: first.width,
      height: first.height,
      name,
      runs,
    });
    return temporaryUri(reply.uri);
  }
  async write(name: string, bytes: Uint8Array): Promise<string> {
    assertRasterName(name);
    const reply = await this.request({
      type: "write",
      name,
      data: encodeBase64(bytes),
    });
    return temporaryUri(reply.uri);
  }
  async delete(uri: string): Promise<void> {
    await this.request({ type: "delete", uri });
  }
  dispose(): void {
    if (this.disposing || (this.disposalSubmitted && this.listenerDetached)) return;
    this.disposed = true;
    this.disposing = true;
    const failures: unknown[] = [];
    try {
      if (this.current) {
        const pending = this.current;
        this.current = undefined;
        try {
          clearTimeout(pending.timer);
        } catch (error) {
          failures.push(error);
        }
        pending.reject(
          new RokuHostError("C04_RASTER_DISPOSED", "Native text raster transport retired"),
        );
      }
      try {
        this.batch(() => {
          if (!this.disposalSubmitted)
            try {
              tmTransaction.setProperty(
                this.node,
                "request",
                JSON.stringify({ type: "dispose", id: ++this.sequence }),
              );
              this.disposalSubmitted = true;
            } catch (error) {
              failures.push(error);
            }
          if (!this.listenerDetached)
            try {
              tmTransaction.setProperty(
                this.node,
                "onReply",
                null as unknown as TmValue,
                this.listener as TmValue,
              );
              this.listenerDetached = true;
            } catch (error) {
              failures.push(error);
            }
        });
      } catch (error) {
        failures.push(error);
      }
    } finally {
      this.disposing = false;
    }
    // Submission and observer detachment are separate owned mechanics. Retry
    // only a failed step; neither a failed step nor a late reply reopens input.
    if (failures.length) throw failures[0];
  }
}

function clearRequestDeadline(timer: ReturnType<typeof setTimeout>): void {
  try {
    clearTimeout(timer);
  } catch {
    warnOnce(
      "native-raster-timer-cleanup",
      "C04_RASTER_TIMER_CLEANUP",
      "Roku could not clear a retired raster deadline. The operation's result is still available.",
    );
  }
}

function assertRasterName(name: string): void {
  if (!/^(text|icon)-\d+\.png$/.test(name))
    throw new RokuHostError("C04_RASTER_PATH", "Invalid temporary raster name");
}
function temporaryUri(uri: string | undefined): string {
  if (!uri?.startsWith("tmp:/react-native-roku-text-"))
    throw new RokuHostError(
      "C04_RASTER_PATH",
      "Native text raster returned an invalid temporary URI",
    );
  return uri;
}
