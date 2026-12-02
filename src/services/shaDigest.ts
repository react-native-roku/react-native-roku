/** Incremental padding and block input shared by the 64-byte SHA-1 and SHA-256 digests. */
type Compress = (state: Uint32Array, words: Uint32Array) => void;

export class ShaDigest {
  private readonly state: Uint32Array;
  private readonly words: Uint32Array;
  private readonly block = new Uint8Array(64);
  private readonly blockView = new DataView(this.block.buffer);
  private length = 0;

  constructor(
    initial: number[] | Uint32Array,
    rounds: number,
    private readonly compress: Compress,
  ) {
    this.state = new Uint32Array(initial);
    this.words = new Uint32Array(rounds);
  }

  private consume(view: DataView, offset = 0): void {
    for (let index = 0; index < 16; index++) {
      this.words[index] = view.getUint32(offset + index * 4);
    }
    this.compress(this.state, this.words);
  }

  update(bytes: Uint8Array): void {
    const buffered = this.length % 64;
    this.length += bytes.length;
    let offset = 0;
    if (buffered) {
      const needed = 64 - buffered;
      this.block.set(bytes.subarray(0, needed), buffered);
      if (bytes.length < needed) return;
      this.consume(this.blockView);
      offset = needed;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (; offset + 64 <= bytes.length; offset += 64) this.consume(view, offset);
    this.block.set(bytes.subarray(offset));
  }

  copy(): ShaDigest {
    const copy = new ShaDigest(this.state, this.words.length, this.compress);
    copy.block.set(this.block);
    copy.length = this.length;
    return copy;
  }

  /** Finalize this instance. Call copy first if more input is needed. */
  finish(): ArrayBuffer {
    const buffered = this.length % 64;
    this.block.fill(0, buffered);
    this.block[buffered] = 0x80;
    if (buffered >= 56) {
      this.consume(this.blockView);
      this.block.fill(0);
    }
    this.blockView.setUint32(56, Math.floor(this.length / 0x20000000));
    this.blockView.setUint32(60, this.length << 3);
    this.consume(this.blockView);

    const output = new ArrayBuffer(this.state.byteLength);
    const view = new DataView(output);
    for (let index = 0; index < this.state.length; index++) {
      view.setUint32(index * 4, this.state[index]);
    }
    return output;
  }
}
