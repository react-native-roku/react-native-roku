const utf8Labels = new Set([
  "utf-8",
  "utf8",
  "unicode-1-1-utf-8",
  "unicode11utf8",
  "unicode20utf8",
  "x-unicode20utf8",
]);

/** UTF-8 decoding for application bytes. Credential decoding stays strict and separate. */
export class PortableTextDecoder {
  readonly encoding = "utf-8";
  readonly fatal: boolean;
  readonly ignoreBOM: boolean;
  private remaining = 0;
  private point = 0;
  private minimum = 0x80;
  private maximum = 0xbf;
  private started = false;

  constructor(label = "utf-8", options?: TextDecoderOptions) {
    if (!utf8Labels.has(String(label).trim().toLowerCase()))
      throw new RangeError("Roku TextDecoder supports UTF-8 only");
    this.fatal = Boolean(options?.fatal);
    this.ignoreBOM = Boolean(options?.ignoreBOM);
  }

  decode(input?: AllowSharedBufferSource, options?: TextDecodeOptions): string {
    let bytes: Uint8Array;
    if (input === undefined) bytes = new Uint8Array();
    else if (ArrayBuffer.isView(input))
      bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    else if (
      input instanceof ArrayBuffer ||
      (typeof SharedArrayBuffer !== "undefined" && input instanceof SharedArrayBuffer)
    )
      bytes = new Uint8Array(input);
    else throw new TypeError("TextDecoder input must be an ArrayBuffer or view");
    let text = "";
    const emit = (point: number) => {
      if (this.started || this.ignoreBOM || point !== 0xfeff) text += String.fromCodePoint(point);
      this.started = true;
    };
    const invalid = () => {
      this.remaining = 0;
      this.minimum = 0x80;
      this.maximum = 0xbf;
      if (this.fatal) {
        this.started = false;
        throw new TypeError("TextDecoder received malformed UTF-8");
      }
      emit(0xfffd);
    };
    for (let index = 0; index < bytes.length; index++) {
      const byte = bytes[index];
      if (this.remaining) {
        if (byte < this.minimum || byte > this.maximum) {
          invalid();
          index--; // Only the valid prefix was consumed. Read this byte again as a lead byte.
          continue;
        }
        this.minimum = 0x80;
        this.maximum = 0xbf;
        this.point = (this.point << 6) | (byte & 0x3f);
        if (--this.remaining === 0) emit(this.point);
      } else if (byte < 0x80) emit(byte);
      else if (byte >= 0xc2 && byte <= 0xdf) {
        this.point = byte & 0x1f;
        this.remaining = 1;
      } else if (byte >= 0xe0 && byte <= 0xef) {
        this.point = byte & 0x0f;
        this.remaining = 2;
        if (byte === 0xe0) this.minimum = 0xa0;
        if (byte === 0xed) this.maximum = 0x9f;
      } else if (byte >= 0xf0 && byte <= 0xf4) {
        this.point = byte & 0x07;
        this.remaining = 3;
        if (byte === 0xf0) this.minimum = 0x90;
        if (byte === 0xf4) this.maximum = 0x8f;
      } else invalid();
    }
    if (!options?.stream) {
      if (this.remaining) invalid();
      this.started = false;
    }
    return text;
  }
}
