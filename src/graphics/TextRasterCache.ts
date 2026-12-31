declare const __RNR_PERF_TRACE__: boolean;
import {
  acquireMaskForCommit,
  type MaskAcquisition,
  acquireForCommit,
  joinRasterBatch,
  decodedTextKey,
} from "./acquireRaster";
import { warnOnce } from "../host/degrade";
import { rasterRequestOwner } from "../scene/performanceTrace";
import { RokuHostError } from "../scene/sceneGraph.types";
import type {
  TextRasterProvider,
  TextRasterSpec,
  TextRasterRequest,
  TextRasterImage,
  TextRasterLease,
  InlineRasterRequest,
  RasterPriority,
} from "./textRaster.types";
import { inlineRasterSpecs, overlayRgba } from "./inlineRaster";
import { textRasterSpec } from "./textRasterGeometry";
import { paintTextMask } from "./rasterPixels";
import { rgbaPng, whiteAlphaMaskPng } from "./png";
import {
  maximumRasterEdge,
  textureScale,
  warnTextureReduction,
  type TextureBounds,
} from "./textureBounds";
type PixelRequest = Parameters<MaskAcquisition>[0] & {
  /** Indexed white-alpha scanlines from the frontend rounded-clip producer. */
  roundedMaskScanlines?: () => Uint8Array;
};
export interface TextRasterTransport {
  /** Alpha coverage or straight RGBA pixels with the authored opacity still unapplied. */
  mask(spec: TextRasterSpec): Promise<Uint8Array>;
  /** Draws runs that share one bitmap size (a text, or the styled runs of one
   * line) in their colours, over their shadows, and writes the PNG natively,
   * returning its URI. Optional: without it, text is drawn from masks and
   * painted and encoded here. */
  draw?(runs: readonly TextRasterSpec[], name: string): Promise<string>;
  write(name: string, bytes: Uint8Array): Promise<string>;
  delete(uri: string): Promise<void>;
  dispose(): void;
}
interface QueuedOwner {
  readonly priority: RasterPriority;
  readonly resolve: (image: TextRasterImage) => void;
  readonly reject: (error: unknown) => void;
}
interface Entry {
  readonly key: string;
  readonly size: number;
  readonly pending: Promise<TextRasterImage>;
  references: number;
  image?: TextRasterImage;
  /** A caller without a visibility check needs the draw even if all views leave. */
  required?: boolean;
  owners?: Set<QueuedOwner>;
  rechecking?: boolean;
}
interface QueuedRaster {
  readonly entry: Entry;
  readonly mask: boolean;
  readonly run: () => Promise<void>;
  readonly reject: (error: unknown) => void;
}
function validRasterEdge(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= maximumRasterEdge;
}
function textBytes({ width, height }: TextRasterSpec) {
  // Match newTextBitmap before a rejected draw can displace a cached image.
  if (!validRasterEdge(width) || !validRasterEdge(height))
    throw new RokuHostError("C04_RASTER_GEOMETRY", "Invalid text bitmap dimensions");
  return width * height * 4;
}
/** Bounded whole-text rasters. Visible/committing text retains its own lease. */
export class TextRasterCache implements TextRasterProvider {
  private readonly entries = new Map<string, Entry>();
  private disposed = false;
  private transportDisposed = false;
  private disposing = false;
  private sequence = 0;
  private bytes = 0;
  private readonly queue?: VisibleRasterQueue;
  readonly resumeQueued?: () => void;
  constructor(
    private readonly transport: TextRasterTransport,
    private readonly maximumBytes = 8 * 1024 * 1024,
    private readonly bounds?: TextureBounds,
    prioritizeVisible = false,
  ) {
    if (prioritizeVisible) {
      const native = joinRasterBatch in transport;
      const join = native && transport[joinRasterBatch];
      this.queue = new VisibleRasterQueue(
        (entry) => {
          this.entries.delete(entry.key);
          this.bytes -= entry.size;
        },
        typeof join === "function" ? (submit) => join(submit) : undefined,
      );
      // Share this queue's weak index with the separately bundled frontend.
      const resume = native ? this.queue.finishBatch : this.queue.resume;
      if (native) {
        const acquire: MaskAcquisition = (request) => this.pixelImage(request, true);
        Object.assign(resume, { [acquireMaskForCommit]: acquire });
      }
      this.resumeQueued = Object.assign(resume, {
        [Symbol.for("react-native-roku.pendingBitmapSlots")]: this.queue.slots,
      });
    }
  }

  async acquire(request: TextRasterRequest): Promise<TextRasterLease> {
    return this.textImage(request, false);
  }
  async acquireInline(request: InlineRasterRequest): Promise<TextRasterLease> {
    return this.inlineImage(request, false);
  }
  [acquireForCommit](request: TextRasterRequest | InlineRasterRequest) {
    return "runs" in request ? this.inlineImage(request, true) : this.textImage(request, true);
  }
  private textImage(request: TextRasterRequest, immediate: boolean) {
    const spec = textRasterSpec(request, true, this.bounds),
      key = JSON.stringify(spec);
    return this.acquireImage(
      key,
      textBytes(spec),
      (name) => this.render(spec, name),
      request,
      immediate ? "commit" : undefined,
    );
  }
  private inlineImage(request: InlineRasterRequest, immediate: boolean) {
    const specs = inlineRasterSpecs(request, true, this.bounds),
      spec = specs[0];
    return this.acquireImage(
      `inline:${JSON.stringify(specs)}`,
      textBytes(spec),
      async (name) => {
        // Mixed text never has a shadow (inlineRasterSpecs refuses one).
        if (this.transport.draw) return this.drawn(spec, await this.transport.draw(specs, name));
        const pixels = new Uint8Array(spec.width * spec.height * 4);
        for (const run of specs) {
          const mask = await this.transport.mask(run);
          if (this.disposed)
            throw new RokuHostError("C04_RASTER_DISPOSED", "Mixed text retired during drawing");
          overlayRgba(
            pixels,
            paintTextMask(
              mask,
              run.width,
              run.height,
              run.color,
              run.shadowColor,
              run.shadowRadius,
              run.shadowX,
              run.shadowY,
            ),
          );
        }
        const uri = await this.transport.write(name, rgbaPng(spec.width, spec.height, pixels));
        return {
          uri,
          width: spec.width / spec.scale,
          height: spec.height / spec.scale,
          inset: spec.inset,
          ...(spec.offsetX && { offsetX: spec.offsetX }),
        };
      },
      request,
      immediate ? "commit" : undefined,
    );
  }
  acquirePixels(request: PixelRequest): Promise<TextRasterLease> {
    // Return the pending lease directly so a ready mask can join the next
    // raster request in the same SDK transaction. Validation still rejects.
    try {
      return Promise.resolve(this.pixelImage(request, false));
    } catch (error) {
      return Promise.reject(error);
    }
  }
  private pixelImage(request: PixelRequest, immediate: boolean) {
    const { key, width, height, pixels, roundedMaskScanlines, kind } = request;
    if (
      !validRasterEdge(width) ||
      !validRasterEdge(height) ||
      (typeof pixels !== "function" && pixels.length !== width * height * 4)
    )
      throw new RokuHostError("C09_RASTER_SIZE", "Invalid vector bitmap dimensions or byte count");
    const scale = Math.min(1, textureScale(width, height, this.bounds));
    const targetWidth = Math.max(1, Math.floor(width * scale));
    const targetHeight = Math.max(1, Math.floor(height * scale));
    if (scale < 1 && this.bounds) warnTextureReduction(this.bounds);
    return this.acquireImage(
      `bitmap:${width}:${height}:${key}`,
      targetWidth * targetHeight * 4,
      async (name) => {
        const scanlines = scale === 1 && roundedMaskScanlines;
        let png: Uint8Array;
        if (scanlines) {
          png = whiteAlphaMaskPng(width, height, scanlines());
        } else {
          const values = typeof pixels === "function" ? pixels() : pixels;
          if (values.length !== width * height * 4)
            throw new RokuHostError("C09_RASTER_SIZE", "Invalid vector bitmap byte count");
          png = rgbaPng(
            targetWidth,
            targetHeight,
            scale === 1
              ? values
              : downsamplePixels(values, width, height, targetWidth, targetHeight),
          );
        }
        if (this.disposed)
          throw new RokuHostError("C04_RASTER_DISPOSED", "Bitmap resources retired during drawing");
        return {
          uri: await this.transport.write(name, png),
          width: targetWidth,
          height: targetHeight,
          inset: 0,
        };
      },
      request,
      kind,
      immediate,
    );
  }
  private acquireImage(
    key: string,
    size: number,
    render: (name: string) => Promise<TextRasterImage>,
    request: { readonly priority?: RasterPriority },
    mode?: "commit" | "mask",
    immediate = mode === "commit",
  ): TextRasterLease | Promise<TextRasterLease> {
    // Read scheduling inputs before reserving space. A request getter may
    // dispose the cache, and a closed queue cannot accept another draw.
    let priority: RasterPriority | undefined;
    if (this.queue && !this.disposed) {
      priority = request.priority;
      // A busy transport cannot drain obsolete requests before the renderer
      // retries a refused draw. Recheck them before looking up this key,
      // since a visibility callback can itself acquire it or close the cache.
      const needed = this.bytes + size - this.maximumBytes;
      if (needed > 0 && size <= this.maximumBytes && !this.entries.has(key))
        this.queue.reclaim(needed);
    }
    if (this.disposed)
      throw new RokuHostError("C04_RASTER_DISPOSED", "Text raster resources have retired");
    let entry = this.entries.get(key);
    if (!entry) {
      // Plan eviction without invoking transport/user code. Publish the new
      // reservation before any delete or draw callback can reenter this key.
      const retired = this.trim(size);
      this.bytes += size;
      const name = `text-${++this.sequence}.png`;
      let resolveImage!: (image: TextRasterImage) => void, rejectImage!: (error: unknown) => void;
      const pending = new Promise<TextRasterImage>((resolve, reject) => {
        resolveImage = resolve;
        rejectImage = reject;
      });
      entry = { key, size, pending, references: 1 };
      this.entries.set(key, entry);
      const owned = entry;
      let started!: number;
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__) {
        started = Date.now();
        console.log(
          `RNR_T raster-reserved id=${name} owner=${rasterRequestOwner(request)} ${started}`,
        );
      }
      void pending.then(
        (image) => {
          RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__) {
            const ended = Date.now();
            console.log("RNR_COST raster " + started + " " + ended);
            console.log(`RNR_T raster-ended id=${name} status=ready ${ended}`);
          }
          if (mode === "commit" && joinRasterBatch in this.transport)
            Object.defineProperty(image, decodedTextKey, { value: { bytes: size } });
          owned.image = image;
          if (owned.owners) {
            const owners = owned.owners;
            owned.owners = undefined;
            for (const owner of owners) owner.resolve(image);
            owners.clear();
          }
        },
        (error) => {
          RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
            console.log(`RNR_T raster-ended id=${name} status=failed ${Date.now()}`);
          if (this.entries.get(key) === owned) {
            this.entries.delete(key);
            this.bytes -= size;
          }
          if (owned.owners) {
            const owners = owned.owners;
            owned.owners = undefined;
            for (const owner of owners) owner.reject(error);
            owners.clear();
          }
        },
      );
      try {
        let failedDelete: { error: unknown } | undefined;
        for (const uri of retired) {
          if (this.disposed) break;
          try {
            void this.transport.delete(uri).catch(warnFileRemoval);
          } catch (error) {
            // All these files have already left the cache. A synchronous
            // failure on one should not skip cleanup of the remaining files.
            failedDelete ??= { error };
          }
        }
        if (failedDelete) throw failedDelete.error;
        if (this.disposed)
          throw new RokuHostError(
            "C04_RASTER_DISPOSED",
            "Text raster resources retired before drawing",
          );
        // The SDK queue can submit one visible title at batch close.
        // Without a queue, defer Direct draws until the transaction ends.
        // Unqueued public requests still start synchronously.
        if (this.queue) {
          this.queue.enqueue({
            entry,
            mask: mode === "mask",
            run: () => {
              RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
                console.log(`RNR_T raster-issued id=${name} ${Date.now()}`);
              return render(name).then(resolveImage, rejectImage);
            },
            reject: rejectImage,
          });
        } else if (mode === "commit") {
          void Promise.resolve()
            .then(() => {
              if (this.disposed)
                throw new RokuHostError(
                  "C04_RASTER_DISPOSED",
                  "Text raster resources retired before drawing",
                );
              return render(name);
            })
            .then(resolveImage, rejectImage);
        } else void render(name).then(resolveImage, rejectImage);
      } catch (error) {
        rejectImage(error);
      }
    } else {
      this.entries.delete(key);
      this.entries.set(key, entry);
      entry.references++;
      if (immediate && entry.image) return imageLease(entry, entry.image);
      if (entry.owners) this.queue!.joined(entry);
    }
    return this.waitForLease(entry, priority);
  }
  private async waitForLease(entry: Entry, priority: RasterPriority | undefined) {
    let pending = entry.pending;
    let slot: { recheck?: () => void } | undefined;
    if (this.queue && !entry.image) {
      if (!priority) entry.required = true;
      else {
        slot = this.queue.slots.get(priority);
        // Keep views independently cancellable even when another caller
        // has already committed the queue to drawing this image.
        if (!entry.required || slot)
          pending = waitForImage((entry.owners ??= new Set<QueuedOwner>()), priority);
        if (slot) slot.recheck = this.queue.recheck.bind(this.queue, entry);
      }
    }
    let image: TextRasterImage;
    try {
      image = await pending;
    } catch (error) {
      entry.references--;
      throw error;
    } finally {
      if (slot) slot.recheck = undefined;
    }
    if (this.disposed) {
      entry.references--;
      throw new RokuHostError(
        "C04_RASTER_DISPOSED",
        "Text raster resources retired during preparation",
      );
    }
    return imageLease(entry, image);
  }
  private async render(spec: TextRasterSpec, name: string): Promise<TextRasterImage> {
    // Text is drawn, shadowed and encoded natively where the transport can:
    // copying pixels here, blurring and painting them and encoding a PNG in
    // JavaScript took up to 24 s per text on a Roku.
    if (this.transport.draw) return this.drawn(spec, await this.transport.draw([spec], name));
    const mask = await this.transport.mask(spec);
    if (this.disposed)
      throw new RokuHostError(
        "C04_RASTER_DISPOSED",
        "Text raster resources retired during drawing",
      );
    const pixels = paintTextMask(
      mask,
      spec.width,
      spec.height,
      spec.color,
      spec.shadowColor,
      spec.shadowRadius,
      spec.shadowX,
      spec.shadowY,
    );
    const uri = await this.transport.write(name, rgbaPng(spec.width, spec.height, pixels));
    return {
      uri,
      width: spec.width / spec.scale,
      height: spec.height / spec.scale,
      inset: spec.inset,
      ...(spec.offsetX && { offsetX: spec.offsetX }),
    };
  }
  private drawn(spec: TextRasterSpec, uri: string): TextRasterImage {
    if (this.disposed)
      throw new RokuHostError(
        "C04_RASTER_DISPOSED",
        "Text raster resources retired during drawing",
      );
    return {
      uri,
      width: spec.width / spec.scale,
      height: spec.height / spec.scale,
      inset: spec.inset,
      ...(spec.offsetX && { offsetX: spec.offsetX }),
    };
  }
  private trim(additional: number): string[] {
    // Adding and then subtracting NaN would permanently disable eviction.
    if (!Number.isSafeInteger(additional) || additional <= 0)
      throw new RokuHostError("C04_RASTER_GEOMETRY", "Invalid raster allocation size");
    if (!Number.isFinite(this.maximumBytes))
      throw new RokuHostError("C04_RASTER_BUDGET", "The bitmap byte budget must be finite");
    const retired: Entry[] = [];
    let retainedBytes = this.bytes;
    for (const entry of this.entries.values()) {
      if (retainedBytes + additional <= this.maximumBytes) break;
      if (entry.references || !entry.image) continue;
      retired.push(entry);
      retainedBytes -= entry.size;
    }
    if (retainedBytes + additional > this.maximumBytes)
      throw new RokuHostError("C04_RASTER_BUDGET", "Visible text exceeds the beta raster budget");
    for (const entry of retired) this.entries.delete(entry.key);
    this.bytes = retainedBytes;
    return retired.map((entry) => entry.image!.uri);
  }
  diagnostics() {
    const entries = [...this.entries.values()];
    return {
      entries: entries.length,
      bytes: this.bytes,
      pending: entries.filter((entry) => !entry.image).length,
      leased: entries.filter((entry) => entry.references > 0).length,
    };
  }
  dispose(): void {
    if (this.transportDisposed || this.disposing) return;
    this.disposed = true;
    this.disposing = true;
    try {
      this.queue?.close();
      this.entries.clear();
      this.bytes = 0;
      this.transport.dispose();
      this.transportDisposed = true;
    } finally {
      this.disposing = false;
    }
  }
}

// A file can outlive its cache entry. Avoid retaining the cache or an
// address while a delete waits behind other transport operations.
function warnFileRemoval(error: unknown) {
  try {
    // Closing the native task cancels outstanding deletes and sweeps the directory.
    if (error instanceof RokuHostError && error.code === "C04_RASTER_DISPOSED") return;
  } catch {
    // A custom transport can reject with an object that refuses inspection.
  }
  warnOnce(
    "raster-file-removal",
    "C04_RASTER_FILE_CLEANUP",
    "A temporary bitmap could not be deleted. Its file may remain after eviction.",
  );
}

// A closure created beside the queued draw can keep its source pixels alive
// for as long as a caller holds the lease, even after release.
function imageLease(entry: Entry, image: TextRasterImage): TextRasterLease {
  let held: Entry | undefined = entry;
  return {
    image,
    release() {
      if (!held) return;
      held.references--;
      held = undefined;
    },
  };
}

function waitForImage(owners: Set<QueuedOwner>, priority: RasterPriority) {
  return new Promise<TextRasterImage>((resolve, reject) => {
    owners.add({ priority, resolve, reject });
  });
}

// Give another foreground data wave a chance to arrive before using idle
// transport time for a covered screen. Visible work always skips this delay.
const coveredRasterDelay = 500;

/** Work waits here until it can claim the serialized native raster transport. */
class VisibleRasterQueue {
  readonly slots = new WeakMap<RasterPriority, { kind: "text" | "mask"; recheck?: () => void }>();
  private readonly jobs: QueuedRaster[] = [];
  private queuedMasks = 0;
  private consecutiveMasks = 0;
  private active?: Pick<QueuedRaster, "entry" | "reject">;
  private checking = false;
  private scheduled = false;
  private closed = false;
  private coveredTimer?: ReturnType<typeof setTimeout>;
  private coveredReady = false;

  constructor(
    private readonly removeEntry: (entry: Entry) => void,
    private readonly joinRestoredTitle?: (submit: () => void) => void,
  ) {}

  enqueue(job: QueuedRaster) {
    this.jobs.push(job);
    if (job.mask) this.queuedMasks++;
    this.resume();
  }

  readonly resume = () => {
    if (this.closed || this.active || this.scheduled || !this.jobs.length) return;
    this.scheduled = true;
    queueMicrotask(this.drain);
  };

  // Direct has published its placements and finished the dirty walk.
  readonly finishBatch = () => {
    if (this.coveredTimer !== undefined && this.joinRestoredTitle && !this.queuedMasks) {
      // The earlier screen might be back. The usual drain remains scheduled
      // for a still-covered title or a newer request with higher priority.
      this.resume();
      if (this.scheduled) this.joinRestoredTitle(this.tryRestoredTitle);
    } else if (this.scheduled && this.jobs.length === 1 && !this.queuedMasks) this.drain();
    else this.resume();
  };

  private readonly tryRestoredTitle = () => {
    if (!this.scheduled || this.closed || this.active || this.checking || this.queuedMasks) return;
    const entry = this.jobs[0]?.entry;
    // Never scan the queue, encode pixels, or invoke a caller's priority
    // function inside the SDK commit. Only Direct registers its own slots.
    if (entry?.owners?.size !== 1 || entry.required) return;
    const owner = entry.owners.values().next().value;
    if (!owner || this.slots.get(owner.priority)?.kind !== "text") return;
    if (this.inspect(0) !== "visible") return;
    this.consecutiveMasks = 0;
    this.start(0);
    this.resetCoveredDelay();
  };

  joined(entry: Entry) {
    if (!this.active) return this.resume();
    if (!this.checking) this.recheck(entry);
  }

  recheck(entry: Entry) {
    // A scheduled drain can stop at any earlier visible image. Keep the
    // removed slot's own check even if no write has started yet.
    if (this.closed || entry.rechecking) return;
    entry.rechecking = true;
    queueMicrotask(() => {
      entry.rechecking = false;
      if (this.closed || !entry.owners) return;
      if (entry === this.active?.entry) {
        // A write already issued still owns its reservation, even when
        // every caller leaves. A new caller can join until it completes.
        this.inspectOwners(entry);
        return;
      }
      const index = this.jobs.findIndex((job) => job.entry === entry);
      if (index >= 0 && this.inspect(index) === "removed" && !this.jobs.length)
        this.resetCoveredDelay();
    });
  }

  reclaim(bytes: number) {
    // Evicting a finished image alone should not restart the covered delay.
    if (!this.jobs.length) return;
    // A nested acquisition cannot rescan or splice the job being checked.
    if (this.checking || this.closed) return;
    let index = 0;
    for (let left = this.jobs.length; left && bytes > 0; left--) {
      const job = this.jobs[index];
      const state = this.inspect(index);
      if (state === "closed") return;
      if (state === "removed") bytes -= job.entry.size;
      else index++;
    }
    if (!this.jobs.length) this.resetCoveredDelay();
  }

  private inspect(index: number) {
    const job = this.jobs[index];
    const state = this.inspectOwners(job.entry);
    if (typeof state === "string") return state;
    this.jobs.splice(index, 1);
    if (job.mask) this.queuedMasks--;
    this.removeEntry(job.entry);
    job.reject(state.reason);
    return "removed";
  }

  private inspectOwners(entry: Entry) {
    const owners = entry.owners;
    if (!owners) return "visible";
    const required = entry.required;
    let visible = false;
    let failure: unknown;
    let obsolete: RokuHostError | undefined;
    for (const owner of owners) {
      let priority: ReturnType<RasterPriority>;
      const check = owner.priority;
      // Once the draw is required, only renderer slots still need a check
      // so a removed view can stop waiting for a stalled write.
      if (required && !this.slots.has(check)) continue;
      this.checking = true;
      try {
        priority = check();
      } catch (error) {
        if (this.closed) return "closed";
        failure = error;
        owners.delete(owner);
        owner.reject(error);
        if (entry.required !== required) return "visible";
        continue;
      } finally {
        this.checking = false;
      }
      // The callback can close the queue or add an owner that needs
      // the image immediately, even if every earlier owner has gone.
      if (this.closed) return "closed";
      if (entry.required !== required) return "visible";
      if (priority === "obsolete") {
        owners.delete(owner);
        // A whole screen can drop the same mask at once. Capture one
        // error stack for this draw instead of one for every card.
        obsolete ??= new RokuHostError(
          "C04_RASTER_OBSOLETE",
          "Bitmap request no longer has an owner",
        );
        owner.reject(obsolete);
      }
      if (priority === "visible") visible = true;
    }
    if (required || visible) return "visible";
    if (owners.size) return "covered";
    return { reason: obsolete ?? failure };
  }

  private drain = () => {
    if (!this.scheduled) return;
    this.scheduled = false;
    if (this.closed || this.active) return;
    // One mask can reveal a row. Give a waiting title a turn after two.
    const preferMask = this.consecutiveMasks < 2;
    let covered = -1;
    let firstVisible = -1;
    for (let index = 0; index < this.jobs.length;) {
      const job = this.jobs[index];
      if (firstVisible >= 0 && job.mask !== preferMask) {
        index++;
        continue;
      }
      const state = this.inspect(index);
      if (state === "closed") return;
      if (state === "removed") continue;
      if (state === "visible") {
        firstVisible = index;
        // Avoid scanning a queue of only text or only masks on every draw.
        if (job.mask === preferMask || !this.queuedMasks || this.queuedMasks === this.jobs.length)
          break;
      } else if (covered < 0) covered = index;
      index++;
    }
    if (firstVisible >= 0) {
      this.consecutiveMasks = this.jobs[firstVisible].mask ? this.consecutiveMasks + 1 : 0;
      this.start(firstVisible);
      this.resetCoveredDelay();
      return;
    }
    this.consecutiveMasks = 0;
    if (covered < 0) this.resetCoveredDelay();
    else if (this.coveredReady) this.start(covered);
    else if (this.coveredTimer === undefined) {
      try {
        const timer = setTimeout(() => {
          if (this.coveredTimer !== timer) return;
          this.coveredTimer = undefined;
          this.coveredReady = true;
          this.resume();
        }, coveredRasterDelay);
        this.coveredTimer = timer;
      } catch {
        // The delay is optional. Recheck visibility next turn instead of
        // leaving every covered owner waiting for a timer that never armed.
        this.coveredReady = true;
        this.resume();
      }
    }
  };

  private start(index: number) {
    const [job] = this.jobs.splice(index, 1);
    if (job.mask) this.queuedMasks--;
    // Keep a way to release callers on close without keeping the pixel producer.
    this.active = { entry: job.entry, reject: job.reject };
    try {
      void job.run().then(this.finish, this.finish);
    } catch (error) {
      job.reject(error);
      this.finish();
    }
  }

  private resetCoveredDelay() {
    this.coveredReady = false;
    const timer = this.coveredTimer;
    if (timer === undefined) return;
    // A late callback must not wake a newer screen's delay.
    this.coveredTimer = undefined;
    try {
      clearTimeout(timer);
    } catch {
      warnOnce(
        "covered-raster-timer-cleanup",
        "C04_RASTER_TIMER_CLEANUP",
        "Roku could not cancel a covered bitmap delay. Its callback will be ignored.",
      );
    }
  }

  private finish = () => {
    this.active = undefined;
    if (!this.jobs.length) this.consecutiveMasks = 0;
    this.resume();
  };

  close() {
    this.closed = true;
    this.queuedMasks = 0;
    this.resetCoveredDelay();
    if (!this.active && !this.jobs.length) return;
    const error = new RokuHostError("C04_RASTER_DISPOSED", "Text raster resources have retired");
    this.active?.reject(error);
    this.active = undefined;
    for (const job of this.jobs.splice(0)) job.reject(error);
  }
}

/** RGBA graphics keep their logical SceneGraph frame when the texture is smaller. */
function downsamplePixels(
  source: Uint8Array,
  width: number,
  height: number,
  targetWidth: number,
  targetHeight: number,
) {
  const pixels = new Uint8Array(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y++) {
    const row = Math.floor(((y + 0.5) * height) / targetHeight) * width;
    for (let x = 0; x < targetWidth; x++) {
      const src = (row + Math.floor(((x + 0.5) * width) / targetWidth)) * 4;
      const dst = (y * targetWidth + x) * 4;
      pixels[dst] = source[src];
      pixels[dst + 1] = source[src + 1];
      pixels[dst + 2] = source[src + 2];
      pixels[dst + 3] = source[src + 3];
    }
  }
  return pixels;
}
